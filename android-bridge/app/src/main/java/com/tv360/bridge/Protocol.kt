package com.tv360.bridge

import org.json.JSONObject
import java.security.MessageDigest
import kotlin.math.abs

/**
 * Xác thực lệnh MQTT khớp 100% với public/js/protocol.js của Phần 1
 */
object Protocol {

    fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(input.toByteArray(Charsets.UTF_8))
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            sb.append(String.format("%02x", b.toInt() and 0xff))
        }
        return sb.toString()
    }

    fun signCommand(id: String, type: String, ts: Long, pin: String): String {
        val cleanPin = pin.trim()
        if (cleanPin.isEmpty()) return ""
        return sha256Hex("$cleanPin|$id|$type|$ts").take(24)
    }

    fun verifyCommandSignature(cmd: JSONObject, pin: String): Boolean {
        val cleanPin = pin.trim()
        if (cleanPin.isEmpty()) return true
        val id = cmd.optString("id", "")
        val type = cmd.optString("type", "")
        val sig = cmd.optString("sig", "")
        val ts = cmd.optLong("ts", 0L)
        if (id.isEmpty() || type.isEmpty() || sig.isEmpty() || ts == 0L) return false
        // Chống phát lại gói tin quá 2 phút (nếu đồng hồ Box lệch nhẹ vẫn chấp nhận)
        if (abs(System.currentTimeMillis() - ts) > 120_000L) return false
        val expected = signCommand(id, type, ts, cleanPin)
        return sig == expected
    }
}
