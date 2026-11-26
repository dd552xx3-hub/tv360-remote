package com.tv360.bridge

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

/**
 * Dịch vụ Trợ năng dự phòng:
 * - Tự sống sót kể cả sau khi mất điện / rút phích cắm Box.
 * - Hỗ trợ HOME, BACK, RECENTS, POWER_DIALOG và theo dõi tên ứng dụng đang mở.
 */
class TvAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: TvAccessibilityService? = null
            private set

        @Volatile
        var lastForegroundPackage: String = ""
            private set

        fun isEnabled(): Boolean = instance != null
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        BridgeStateStore.update { it.copy(accessibilityReady = true) }
        BridgeStateStore.log("Trợ năng dự phòng đã sẵn sàng")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString()
        if (!pkg.isNullOrBlank() && pkg != packageName) {
            lastForegroundPackage = pkg
        }
    }

    override fun onInterrupt() {
        // Không cần xử lý
    }

    override fun onDestroy() {
        super.onDestroy()
        instance = null
        BridgeStateStore.update { it.copy(accessibilityReady = false) }
    }

    fun runGlobal(action: Int): Boolean {
        return try {
            performGlobalAction(action)
        } catch (_: Throwable) {
            false
        }
    }
}
