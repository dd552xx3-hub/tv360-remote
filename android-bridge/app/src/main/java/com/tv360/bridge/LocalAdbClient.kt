package com.tv360.bridge

import android.content.Context
import dadb.AdbKeyPair
import dadb.Dadb
import java.io.File

/**
 * Kết nối ADB nội bộ (127.0.0.1:5555) ngay bên trong chiếc Box Viettel TV360.
 * Lần đầu kết nối, Android TV sẽ hiện hộp thoại "Cho phép gỡ lỗi USB?" -> chọn "Luôn cho phép" + OK.
 */
class LocalAdbClient(context: Context) {

    private val privateKeyFile = File(context.filesDir, "adbkey")
    private val publicKeyFile = File(context.filesDir, "adbkey.pub")
    private val lock = Any()

    @Volatile
    private var dadb: Dadb? = null

    @Volatile
    var isConnected: Boolean = false
        private set

    private fun loadOrCreateKeyPair(): AdbKeyPair {
        if (!privateKeyFile.exists() || !publicKeyFile.exists()) {
            AdbKeyPair.generate(privateKeyFile, publicKeyFile)
        }
        return AdbKeyPair.read(privateKeyFile, publicKeyFile)
    }

    fun ensureConnected(): Boolean {
        synchronized(lock) {
            if (dadb != null && isConnected) return true
            return connectInternal()
        }
    }

    fun testConnection(): Result<String> {
        synchronized(lock) {
            closeInternal()
            return try {
                val keyPair = loadOrCreateKeyPair()
                val conn = Dadb.create("127.0.0.1", 5555, keyPair)
                val resp = conn.shell("echo tv360_ok")
                dadb = conn
                isConnected = true
                Result.success(resp.allOutput.trim())
            } catch (e: Throwable) {
                closeInternal()
                Result.failure(e)
            }
        }
    }

    fun shell(command: String): Result<String> {
        synchronized(lock) {
            try {
                if (dadb == null && !connectInternal()) {
                    return Result.failure(IllegalStateException("ADB 127.0.0.1:5555 chưa kết nối"))
                }
                val resp = dadb!!.shell(command)
                isConnected = true
                return Result.success(resp.allOutput)
            } catch (firstErr: Throwable) {
                // Thử kết nối lại 1 lần nếu adbd vừa khởi động lại
                closeInternal()
                return try {
                    if (!connectInternal()) {
                        Result.failure(firstErr)
                    } else {
                        val resp = dadb!!.shell(command)
                        isConnected = true
                        Result.success(resp.allOutput)
                    }
                } catch (secondErr: Throwable) {
                    closeInternal()
                    Result.failure(secondErr)
                }
            }
        }
    }

    private fun connectInternal(): Boolean {
        return try {
            val keyPair = loadOrCreateKeyPair()
            val conn = Dadb.create("127.0.0.1", 5555, keyPair)
            conn.shell("true")
            dadb = conn
            isConnected = true
            true
        } catch (_: Throwable) {
            closeInternal()
            false
        }
    }

    private fun closeInternal() {
        isConnected = false
        try {
            dadb?.close()
        } catch (_: Throwable) {
        }
        dadb = null
    }

    fun close() {
        synchronized(lock) {
            closeInternal()
        }
    }
}
