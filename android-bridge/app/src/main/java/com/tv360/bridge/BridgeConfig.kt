package com.tv360.bridge

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class BridgeConfig(
    val brokerUrl: String,
    val username: String,
    val password: String,
    val roomId: String,
    val pin: String,
    val autoStart: Boolean
) {
    val cmdTopic: String get() = "tv360/v1/$roomId/cmd"
    val stateTopic: String get() = "tv360/v1/$roomId/state"
    val ackTopic: String get() = "tv360/v1/$roomId/ack"

    companion object {
        const val DEFAULT_BROKER = "wss://broker.emqx.io:8084/mqtt"
        private const val PREFS_NAME = "tv360_bridge_prefs"
        private val random = SecureRandom()

        fun sanitizeRoomId(raw: String): String {
            val cleaned = raw.trim().lowercase(Locale.US).replace(Regex("[^a-z0-9_-]"), "")
            return cleaned.ifEmpty { generateShortRoomId() }
        }

        fun generateShortRoomId(): String {
            val num = 1000 + random.nextInt(9000)
            return "tv360-$num"
        }

        fun generatePin(): String {
            return String.format(Locale.US, "%06d", random.nextInt(1_000_000))
        }

        fun load(context: Context): BridgeConfig {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            var roomId = prefs.getString("roomId", null)
            var pin = prefs.getString("pin", null)
            if (roomId.isNullOrBlank()) {
                roomId = generateShortRoomId()
                prefs.edit().putString("roomId", roomId).apply()
            }
            if (pin == null) {
                pin = generatePin()
                prefs.edit().putString("pin", pin).apply()
            }
            return BridgeConfig(
                brokerUrl = prefs.getString("brokerUrl", DEFAULT_BROKER)?.ifBlank { DEFAULT_BROKER }
                    ?: DEFAULT_BROKER,
                username = prefs.getString("username", "") ?: "",
                password = prefs.getString("password", "") ?: "",
                roomId = sanitizeRoomId(roomId),
                pin = pin,
                autoStart = prefs.getBoolean("autoStart", true)
            )
        }

        fun save(context: Context, config: BridgeConfig) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString("brokerUrl", config.brokerUrl.trim().ifBlank { DEFAULT_BROKER })
                .putString("username", config.username.trim())
                .putString("password", config.password)
                .putString("roomId", sanitizeRoomId(config.roomId))
                .putString("pin", config.pin.trim())
                .putBoolean("autoStart", config.autoStart)
                .apply()
        }
    }
}

data class BridgeUiState(
    val running: Boolean = false,
    val mqttStatus: String = "Chưa khởi chạy",
    val mqttConnected: Boolean = false,
    val adbReady: Boolean = false,
    val accessibilityReady: Boolean = false,
    val engineSummary: String = "Đang kiểm tra động cơ điều khiển...",
    val logs: List<String> = emptyList()
)

object BridgeStateStore {
    private val _state = MutableStateFlow(BridgeUiState())
    val state: StateFlow<BridgeUiState> = _state.asStateFlow()
    private val timeFmt = SimpleDateFormat("HH:mm:ss", Locale.US)

    fun update(transform: (BridgeUiState) -> BridgeUiState) {
        _state.value = transform(_state.value)
    }

    fun log(message: String) {
        val line = "[${timeFmt.format(Date())}] $message"
        _state.value = _state.value.let { cur ->
            val updated = (listOf(line) + cur.logs).take(30)
            cur.copy(logs = updated)
        }
    }
}
