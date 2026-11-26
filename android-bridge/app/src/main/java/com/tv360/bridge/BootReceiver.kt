package com.tv360.bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Tự động khởi động lại TV360 Bridge khi Box Viettel bật nguồn hoặc có điện trở lại
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_LOCKED_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            val cfg = BridgeConfig.load(context)
            if (cfg.autoStart) {
                BridgeForegroundService.start(context)
            }
        }
    }
}
