package com.tv360.bridge

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import org.json.JSONObject
import kotlin.math.roundToInt

data class ExecResult(
    val ok: Boolean,
    val detail: String = "",
    val error: String = ""
)

class CommandExecutor(
    private val context: Context,
    val adbClient: LocalAdbClient
) {
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager

    @Volatile
    private var lastAppLabel: String = "Viettel TV360"

    @Volatile
    private var lastChannelNumber: String = ""

    @Volatile
    private var lastChannelName: String = ""

    private val friendlyAppNames = mapOf(
        "com.viettel.tv360.tv" to "TV360",
        "com.viettel.tv360" to "TV360",
        "vn.viettel.tv360" to "TV360",
        "com.google.android.youtube.tv" to "YouTube",
        "com.google.android.youtube" to "YouTube",
        "com.vtv.vtvgo.tv" to "VTVgo",
        "vn.vtv.vtvgo" to "VTVgo",
        "com.netflix.ninja" to "Netflix",
        "com.netflix.mediaclient" to "Netflix",
        "com.android.tv.settings" to "Cài đặt",
        "com.google.android.tvlauncher" to "Trang chủ Android TV"
    )

    fun execute(cmd: JSONObject): ExecResult {
        val type = cmd.optString("type", "")
        return when (type) {
            "PING" -> {
                adbClient.ensureConnected()
                ExecResult(ok = true, detail = "PONG")
            }
            "KEY" -> handleKey(cmd)
            "CHANNEL" -> handleChannel(cmd)
            "APP" -> handleApp(cmd)
            "TEXT" -> handleText(cmd)
            else -> ExecResult(ok = false, error = "Lệnh không hỗ trợ: $type")
        }
    }

    private fun handleKey(cmd: JSONObject): ExecResult {
        val key = cmd.optString("key", "")
        val keycode = cmd.optInt("keycode", -1)
        if (keycode !in 1..350) {
            return ExecResult(ok = false, error = "Keycode không hợp lệ: $keycode")
        }

        // Ưu tiên 1: ADB nội bộ (hỗ trợ 100% mọi phím D-Pad, Số, Kênh, Nguồn, Media)
        val adbRes = adbClient.shell("input keyevent $keycode")
        if (adbRes.isSuccess) {
            if (key == "HOME") lastAppLabel = "Trang chủ Android TV"
            if (key == "TV") lastAppLabel = "TV360"
            return ExecResult(ok = true, detail = "ADB keyevent $keycode ($key)")
        }

        // Ưu tiên 2: Chế độ dự phòng không cần ADB (Âm lượng, Mở màn, Home, Back)
        return when (key) {
            "VOLUME_UP" -> {
                audioManager.adjustStreamVolume(
                    AudioManager.STREAM_MUSIC,
                    AudioManager.ADJUST_RAISE,
                    AudioManager.FLAG_SHOW_UI
                )
                ExecResult(ok = true, detail = "AudioManager VOL+")
            }
            "VOLUME_DOWN" -> {
                audioManager.adjustStreamVolume(
                    AudioManager.STREAM_MUSIC,
                    AudioManager.ADJUST_LOWER,
                    AudioManager.FLAG_SHOW_UI
                )
                ExecResult(ok = true, detail = "AudioManager VOL-")
            }
            "VOLUME_MUTE" -> {
                audioManager.adjustStreamVolume(
                    AudioManager.STREAM_MUSIC,
                    AudioManager.ADJUST_TOGGLE_MUTE,
                    AudioManager.FLAG_SHOW_UI
                )
                ExecResult(ok = true, detail = "AudioManager MUTE")
            }
            "WAKEUP" -> {
                wakeScreenNative()
                ExecResult(ok = true, detail = "WakeLock đánh thức màn hình")
            }
            "HOME" -> {
                val acc = TvAccessibilityService.instance
                if (acc != null && acc.runGlobal(AccessibilityService.GLOBAL_ACTION_HOME)) {
                    lastAppLabel = "Trang chủ Android TV"
                    ExecResult(ok = true, detail = "Accessibility HOME")
                } else {
                    val homeIntent = Intent(Intent.ACTION_MAIN).apply {
                        addCategory(Intent.CATEGORY_HOME)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(homeIntent)
                    lastAppLabel = "Trang chủ Android TV"
                    ExecResult(ok = true, detail = "Intent HOME")
                }
            }
            "BACK" -> {
                val acc = TvAccessibilityService.instance
                if (acc != null && acc.runGlobal(AccessibilityService.GLOBAL_ACTION_BACK)) {
                    ExecResult(ok = true, detail = "Accessibility BACK")
                } else {
                    ExecResult(
                        ok = false,
                        error = "Cần bật ADB (Gỡ lỗi USB/Mạng) hoặc Trợ năng trên Box để dùng nút Quay lại"
                    )
                }
            }
            "POWER" -> {
                val acc = TvAccessibilityService.instance
                if (!powerManager.isInteractive) {
                    wakeScreenNative()
                    ExecResult(ok = true, detail = "WakeLock bật màn hình")
                } else if (acc != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                    acc.runGlobal(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN)
                ) {
                    ExecResult(ok = true, detail = "Accessibility khóa màn hình")
                } else {
                    ExecResult(
                        ok = false,
                        error = "Cần bật Gỡ lỗi USB/Mạng trên Box để tắt nguồn từ xa"
                    )
                }
            }
            else -> ExecResult(
                ok = false,
                error = "Chưa kết nối ADB (127.0.0.1:5555) — hãy bật Gỡ lỗi USB/Mạng trên Box"
            )
        }
    }

    private fun handleChannel(cmd: JSONObject): ExecResult {
        val digits = cmd.optString("number", "").filter { it.isDigit() }
        if (digits.isEmpty() || digits.length > 5) {
            return ExecResult(ok = false, error = "Số kênh không hợp lệ")
        }
        val name = cmd.optString("name", "")
        val codes = digits.map { 7 + (it - '0') }.joinToString(" ")
        val adbRes = adbClient.shell("input keyevent $codes 23")
        return if (adbRes.isSuccess) {
            lastAppLabel = "TV360"
            lastChannelNumber = digits
            lastChannelName = name
            ExecResult(ok = true, detail = "Chuyển kênh $digits ($name)")
        } else {
            ExecResult(
                ok = false,
                error = "Chuyển kênh số cần kết nối ADB (127.0.0.1:5555) trên Box"
            )
        }
    }

    private fun handleApp(cmd: JSONObject): ExecResult {
        val candidates = mutableListOf<String>()
        val primary = cmd.optString("packageName", "").trim()
        if (primary.isNotEmpty()) candidates.add(primary)
        val fallbacks = cmd.optJSONArray("fallbackPackages")
        if (fallbacks != null) {
            for (i in 0 until fallbacks.length()) {
                val pkg = fallbacks.optString(i, "").trim()
                if (pkg.isNotEmpty()) candidates.add(pkg)
            }
        }
        val displayName = cmd.optString("name", primary)
        val pm = context.packageManager

        // Cách 1: Mở trực tiếp bằng Android Intent (chạy tốt ngay cả khi không có ADB!)
        for (pkg in candidates) {
            val intent = pm.getLeanbackLaunchIntentForPackage(pkg)
                ?: pm.getLaunchIntentForPackage(pkg)
            if (intent != null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(intent)
                lastAppLabel = displayName
                return ExecResult(ok = true, detail = "Mở $displayName ($pkg)")
            }
        }

        // Cách 2: Dự phòng qua ADB monkey
        for (pkg in candidates) {
            if (!pkg.matches(Regex("^[a-zA-Z0-9._]+$"))) continue
            val res = adbClient.shell("monkey -p $pkg -c android.intent.category.LEANBACK_LAUNCHER 1")
            if (res.isSuccess && !res.getOrDefault("").contains("No activities found")) {
                lastAppLabel = displayName
                return ExecResult(ok = true, detail = "ADB mở $displayName ($pkg)")
            }
        }

        return ExecResult(ok = false, error = "Không tìm thấy ứng dụng $displayName trên Box")
    }

    private fun handleText(cmd: JSONObject): ExecResult {
        val raw = cmd.optString("text", "")
            .replace("\r", "")
            .replace("\n", "")
            .trim()
        if (raw.isEmpty()) return ExecResult(ok = false, error = "Nội dung trống")
        val submit = cmd.optBoolean("submit", true)

        // Chuyển khoảng trắng thành %s và bọc nháy đơn an toàn cho shell
        val adbEncoded = raw.replace(" ", "%s")
        val shellSafe = "'" + adbEncoded.replace("'", "'\\''") + "'"
        val fullCmd = if (submit) {
            "input text $shellSafe && input keyevent 66"
        } else {
            "input text $shellSafe"
        }

        val res = adbClient.shell(fullCmd)
        return if (res.isSuccess) {
            ExecResult(ok = true, detail = "Đã gửi chữ: $raw")
        } else {
            ExecResult(ok = false, error = "Gõ chữ từ xa cần bật ADB (127.0.0.1:5555) trên Box")
        }
    }

    @Suppress("DEPRECATION")
    private fun wakeScreenNative() {
        try {
            val wl = powerManager.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "tv360bridge:wake"
            )
            wl.acquire(3000L)
        } catch (_: Throwable) {
        }
    }

    fun buildStateJson(online: Boolean = true): String {
        val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val curVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val volPct = ((curVol.toFloat() / maxVol.toFloat()) * 100f).roundToInt().coerceIn(0, 100)
        val muted = audioManager.isStreamMute(AudioManager.STREAM_MUSIC)
        val isScreenOn = powerManager.isInteractive

        val fgPkg = TvAccessibilityService.lastForegroundPackage
        val currentApp = friendlyAppNames[fgPkg] ?: lastAppLabel

        val engine = when {
            adbClient.isConnected -> "adb"
            TvAccessibilityService.isEnabled() -> "accessibility"
            else -> "basic"
        }

        return JSONObject().apply {
            put("online", online)
            put("power", isScreenOn)
            put("volume", volPct)
            put("muted", muted)
            put("currentApp", currentApp)
            if (lastChannelNumber.isNotEmpty()) put("channelNumber", lastChannelNumber)
            if (lastChannelName.isNotEmpty()) put("channelName", lastChannelName)
            put("engine", engine)
            put("model", Build.MODEL)
            put("updatedAt", System.currentTimeMillis())
        }.toString()
    }
}
