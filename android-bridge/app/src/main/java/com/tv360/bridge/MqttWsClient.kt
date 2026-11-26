package com.tv360.bridge

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import java.io.ByteArrayOutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.min
import kotlin.math.pow

/**
 * Client MQTT 3.1.1 over WebSocket (wss://) dùng OkHttp — siêu nhẹ, tương thích Android 8–15.
 * Hỗ trợ: CONNECT, CONNACK, PUBLISH (QoS 0/1, Retain), PUBACK, SUBSCRIBE,
 * PINGREQ/PINGRESP, Last Will & Testament (LWT), Auth Username/Password & Tự động kết nối lại.
 */
class MqttWsClient(
    private val url: String,
    private val clientId: String,
    private val username: String = "",
    private val password: String = "",
    private val keepAliveSec: Int = 25,
    private val willTopic: String? = null,
    private val willPayload: String? = null,
    private val willRetain: Boolean = true,
    private val onStatusChange: (connected: Boolean, statusText: String) -> Unit,
    private val onConnected: () -> Unit,
    private val onMessage: (topic: String, payload: String) -> Unit
) {
    private val okHttp = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS) // Bắt buộc 0 cho WebSocket chạy dài hạn
        .retryOnConnectionFailure(true)
        .build()

    private val scheduler = Executors.newSingleThreadScheduledExecutor()
    private val subscriptions = ConcurrentHashMap<String, Int>()
    private val packetIdCounter = AtomicInteger(1)
    private val manuallyClosed = AtomicBoolean(false)
    private val isConnected = AtomicBoolean(false)

    private var webSocket: WebSocket? = null
    private var rxBuffer = ByteArray(0)
    private var pingFuture: ScheduledFuture<*>? = null
    private var pongTimeoutFuture: ScheduledFuture<*>? = null
    private var reconnectFuture: ScheduledFuture<*>? = null
    private var reconnectAttempt = 0

    fun connect() {
        manuallyClosed.set(false)
        scheduler.execute {
            cancelTimers()
            openSocketInternal()
        }
    }

    fun triggerReconnectNow() {
        if (manuallyClosed.get()) return
        scheduler.execute {
            if (isConnected.get()) return@execute
            reconnectFuture?.cancel(false)
            reconnectFuture = null
            reconnectAttempt = 0
            openSocketInternal()
        }
    }

    fun subscribe(topic: String, qos: Int = 0) {
        subscriptions[topic] = qos
        scheduler.execute {
            if (isConnected.get()) {
                sendSubscribeInternal(topic, qos)
            }
        }
    }

    fun publish(topic: String, payload: String, qos: Int = 0, retain: Boolean = false): Boolean {
        if (!isConnected.get()) return false
        val header = 0x30 or ((if (qos > 0) 1 else 0) shl 1) or (if (retain) 1 else 0)
        val varHeader = ByteArrayOutputStream()
        varHeader.write(encodeMqttString(topic))
        if (qos > 0) {
            val pid = nextPacketId()
            varHeader.write((pid shr 8) and 0xff)
            varHeader.write(pid and 0xff)
        }
        val packet = buildPacket(header, varHeader.toByteArray(), payload.toByteArray(Charsets.UTF_8))
        return sendRaw(packet)
    }

    fun disconnect() {
        manuallyClosed.set(true)
        isConnected.set(false)
        scheduler.execute {
            cancelTimers()
            try {
                webSocket?.send(byteArrayOf(0xe0.toByte(), 0x00).toByteString())
                webSocket?.close(1000, "Client closed")
            } catch (_: Throwable) {
            }
            webSocket = null
            onStatusChange(false, "Đã ngắt kết nối MQTT")
        }
    }

    fun shutdown() {
        disconnect()
        scheduler.shutdownNow()
        okHttp.dispatcher.executorService.shutdown()
        okHttp.connectionPool.evictAll()
    }

    private fun nextPacketId(): Int {
        val next = packetIdCounter.updateAndGet { if (it >= 65535) 1 else it + 1 }
        return next
    }

    private fun openSocketInternal() {
        if (manuallyClosed.get()) return
        rxBuffer = ByteArray(0)
        isConnected.set(false)
        onStatusChange(false, "Đang kết nối MQTT Cloud...")

        try {
            webSocket?.cancel()
        } catch (_: Throwable) {
        }

        val request = try {
            Request.Builder()
                .url(url)
                .header("Sec-WebSocket-Protocol", "mqtt")
                .build()
        } catch (e: Throwable) {
            onStatusChange(false, "URL MQTT không hợp lệ: ${e.message}")
            return
        }

        webSocket = okHttp.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                scheduler.execute {
                    if (webSocket !== ws) return@execute
                    sendConnectInternal()
                }
            }

            override fun onMessage(ws: WebSocket, bytes: ByteString) {
                val arr = bytes.toByteArray()
                scheduler.execute {
                    if (webSocket !== ws) return@execute
                    onBytesInternal(arr)
                }
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                scheduler.execute {
                    if (webSocket !== ws) return@execute
                    handleDisconnectInternal("Lỗi mạng MQTT: ${t.message ?: "mất kết nối"}")
                }
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                scheduler.execute {
                    if (webSocket !== ws) return@execute
                    handleDisconnectInternal("MQTT đóng kết nối ($code)")
                }
            }
        })
    }

    private fun handleDisconnectInternal(reason: String) {
        isConnected.set(false)
        cancelPingTimers()
        if (manuallyClosed.get()) {
            onStatusChange(false, "Đã tạm dừng")
            return
        }
        onStatusChange(false, "$reason — đang kết nối lại...")
        scheduleReconnectInternal()
    }

    private fun scheduleReconnectInternal() {
        if (manuallyClosed.get() || reconnectFuture != null) return
        val delayMs = min(2000.0 * 1.6.pow(reconnectAttempt.toDouble()), 20_000.0).toLong()
        reconnectAttempt += 1
        reconnectFuture = scheduler.schedule({
            reconnectFuture = null
            openSocketInternal()
        }, delayMs, TimeUnit.MILLISECONDS)
    }

    private fun cancelPingTimers() {
        pingFuture?.cancel(false)
        pingFuture = null
        pongTimeoutFuture?.cancel(false)
        pongTimeoutFuture = null
    }

    private fun cancelTimers() {
        cancelPingTimers()
        reconnectFuture?.cancel(false)
        reconnectFuture = null
    }

    private fun sendRaw(bytes: ByteArray): Boolean {
        val ws = webSocket ?: return false
        return try {
            ws.send(bytes.toByteString())
        } catch (_: Throwable) {
            false
        }
    }

    private fun sendConnectInternal() {
        var flags = 0x02 // Clean Session
        val payload = ByteArrayOutputStream()
        payload.write(encodeMqttString(clientId))

        if (!willTopic.isNullOrBlank() && willPayload != null) {
            flags = flags or 0x04 // Will Flag
            flags = flags or (1 shl 3) // Will QoS 1
            if (willRetain) flags = flags or 0x20
            payload.write(encodeMqttString(willTopic))
            payload.write(encodeMqttString(willPayload))
        }

        if (username.isNotBlank()) {
            flags = flags or 0x80
            payload.write(encodeMqttString(username))
            if (password.isNotEmpty()) {
                flags = flags or 0x40
                payload.write(encodeMqttString(password))
            }
        }

        val varHeader = byteArrayOf(
            0x00, 0x04, 'M'.code.toByte(), 'Q'.code.toByte(), 'T'.code.toByte(), 'T'.code.toByte(),
            0x04, // MQTT 3.1.1
            flags.toByte(),
            ((keepAliveSec shr 8) and 0xff).toByte(),
            (keepAliveSec and 0xff).toByte()
        )

        sendRaw(buildPacket(0x10, varHeader, payload.toByteArray()))
    }

    private fun startKeepAliveInternal() {
        cancelPingTimers()
        val periodSec = maxOf(8L, (keepAliveSec * 3L) / 4L)
        pingFuture = scheduler.scheduleWithFixedDelay({
            if (!isConnected.get()) return@scheduleWithFixedDelay
            sendRaw(byteArrayOf(0xc0.toByte(), 0x00)) // PINGREQ
            pongTimeoutFuture?.cancel(false)
            pongTimeoutFuture = scheduler.schedule({
                try {
                    webSocket?.cancel()
                } catch (_: Throwable) {
                }
            }, 9, TimeUnit.SECONDS)
        }, periodSec, periodSec, TimeUnit.SECONDS)
    }

    private fun sendSubscribeInternal(topic: String, qos: Int) {
        val pid = nextPacketId()
        val varHeader = byteArrayOf(((pid shr 8) and 0xff).toByte(), (pid and 0xff).toByte())
        val payload = ByteArrayOutputStream()
        payload.write(encodeMqttString(topic))
        payload.write(qos and 0x03)
        sendRaw(buildPacket(0x82, varHeader, payload.toByteArray()))
    }

    private fun onBytesInternal(chunk: ByteArray) {
        rxBuffer += chunk
        while (rxBuffer.size >= 2) {
            val header = rxBuffer[0].toInt() and 0xff
            var multiplier = 1
            var remainingLength = 0
            var idx = 1
            var complete = false

            while (idx < rxBuffer.size && idx <= 4) {
                val byteVal = rxBuffer[idx].toInt() and 0xff
                remainingLength += (byteVal and 0x7f) * multiplier
                idx += 1
                if ((byteVal and 0x80) == 0) {
                    complete = true
                    break
                }
                multiplier *= 128
            }

            if (!complete) break
            val totalLen = idx + remainingLength
            if (rxBuffer.size < totalLen) break

            val body = rxBuffer.copyOfRange(idx, totalLen)
            rxBuffer = rxBuffer.copyOfRange(totalLen, rxBuffer.size)
            handlePacketInternal(header, body)
        }
    }

    private fun handlePacketInternal(header: Int, body: ByteArray) {
        when ((header shr 4) and 0x0f) {
            2 -> { // CONNACK
                val rc = if (body.size >= 2) body[1].toInt() and 0xff else 255
                if (rc == 0) {
                    isConnected.set(true)
                    reconnectAttempt = 0
                    startKeepAliveInternal()
                    onStatusChange(true, "Đã kết nối MQTT Cloud")
                    for ((topic, qos) in subscriptions) {
                        sendSubscribeInternal(topic, qos)
                    }
                    onConnected()
                } else {
                    onStatusChange(false, "Broker từ chối đăng nhập (mã $rc)")
                    disconnect()
                }
            }
            3 -> { // PUBLISH
                if (body.size < 2) return
                val qos = (header shr 1) and 0x03
                val topicLen = ((body[0].toInt() and 0xff) shl 8) or (body[1].toInt() and 0xff)
                var offset = 2 + topicLen
                if (offset > body.size) return
                val topic = String(body, 2, topicLen, Charsets.UTF_8)
                var pid = -1
                if (qos > 0) {
                    if (offset + 2 > body.size) return
                    pid = ((body[offset].toInt() and 0xff) shl 8) or (body[offset + 1].toInt() and 0xff)
                    offset += 2
                }
                val payload = String(body, offset, body.size - offset, Charsets.UTF_8)
                if (qos == 1 && pid >= 0) {
                    sendRaw(byteArrayOf(0x40, 0x02, ((pid shr 8) and 0xff).toByte(), (pid and 0xff).toByte()))
                }
                onMessage(topic, payload)
            }
            13 -> { // PINGRESP
                pongTimeoutFuture?.cancel(false)
                pongTimeoutFuture = null
            }
        }
    }

    private fun encodeMqttString(str: String): ByteArray {
        val utf8 = str.toByteArray(Charsets.UTF_8)
        val out = ByteArray(2 + utf8.size)
        out[0] = ((utf8.size shr 8) and 0xff).toByte()
        out[1] = (utf8.size and 0xff).toByte()
        System.arraycopy(utf8, 0, out, 2, utf8.size)
        return out
    }

    private fun encodeVarInt(length: Int): ByteArray {
        val out = ByteArrayOutputStream()
        var value = length
        do {
            var digit = value % 128
            value /= 128
            if (value > 0) digit = digit or 0x80
            out.write(digit)
        } while (value > 0)
        return out.toByteArray()
    }

    private fun buildPacket(header: Int, varHeader: ByteArray, payload: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(header)
        out.write(encodeVarInt(varHeader.size + payload.size))
        out.write(varHeader)
        out.write(payload)
        return out.toByteArray()
    }
}
