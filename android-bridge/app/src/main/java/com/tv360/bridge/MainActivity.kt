package com.tv360.bridge

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

class MainActivity : AppCompatActivity() {

    private lateinit var txtMqttStatus: TextView
    private lateinit var txtEngineStatus: TextView
    private lateinit var txtPairingBig: TextView
    private lateinit var txtLogs: TextView

    private lateinit var edtRoomId: EditText
    private lateinit var edtPin: EditText
    private lateinit var edtBrokerUrl: EditText
    private lateinit var edtUsername: EditText
    private lateinit var edtPassword: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        txtMqttStatus = findViewById(R.id.txtMqttStatus)
        txtEngineStatus = findViewById(R.id.txtEngineStatus)
        txtPairingBig = findViewById(R.id.txtPairingBig)
        txtLogs = findViewById(R.id.txtLogs)

        edtRoomId = findViewById(R.id.edtRoomId)
        edtPin = findViewById(R.id.edtPin)
        edtBrokerUrl = findViewById(R.id.edtBrokerUrl)
        edtUsername = findViewById(R.id.edtUsername)
        edtPassword = findViewById(R.id.edtPassword)

        requestNotificationPermissionIfNeeded()

        val cfg = BridgeConfig.load(this)
        populateForm(cfg)

        val btnStart = findViewById<Button>(R.id.btnStartService)
        val btnShortCode = findViewById<Button>(R.id.btnShortCode)
        val btnStop = findViewById<Button>(R.id.btnStopService)
        val btnTestAdb = findViewById<Button>(R.id.btnTestAdb)
        val btnAccessibility = findViewById<Button>(R.id.btnAccessibility)

        btnStart.setOnClickListener {
            val newCfg = readFormConfig(autoStart = true)
            BridgeConfig.save(this, newCfg)
            populateForm(newCfg)
            BridgeForegroundService.start(this)
            Toast.makeText(this, "Đã lưu và bật cầu nối phòng ${newCfg.roomId}", Toast.LENGTH_SHORT).show()
        }

        btnShortCode.setOnClickListener {
            val shortRoom = BridgeConfig.generateShortRoomId()
            val newPin = BridgeConfig.generatePin()
            edtRoomId.setText(shortRoom)
            edtPin.setText(newPin)
            val newCfg = readFormConfig(autoStart = true)
            BridgeConfig.save(this, newCfg)
            populateForm(newCfg)
            BridgeForegroundService.start(this)
            Toast.makeText(this, "Đã tạo mã ngắn: $shortRoom / PIN: $newPin", Toast.LENGTH_LONG).show()
        }

        btnStop.setOnClickListener {
            val newCfg = readFormConfig(autoStart = false)
            BridgeConfig.save(this, newCfg)
            BridgeForegroundService.stop(this)
        }

        btnTestAdb.setOnClickListener {
            Toast.makeText(
                this,
                "Đang kết nối ADB 127.0.0.1:5555... Nếu hiện hộp thoại trên TV hãy bấm Luôn cho phép → OK",
                Toast.LENGTH_LONG
            ).show()
            BridgeForegroundService.testAdb(this)
        }

        btnAccessibility.setOnClickListener {
            try {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            } catch (_: Throwable) {
                Toast.makeText(this, "Vào Cài đặt → Tùy chọn thiết bị → Hỗ trợ tiếp cận để bật TV360 Bridge", Toast.LENGTH_LONG).show()
            }
        }

        // Đặt focus mặc định vào nút chính để người dùng Box TV bấm OK là chạy ngay
        btnStart.requestFocus()

        lifecycleScope.launch {
            BridgeStateStore.state.collectLatest { st ->
                txtMqttStatus.text = "MQTT Cloud: ${st.mqttStatus}"
                txtMqttStatus.setTextColor(
                    when {
                        st.mqttConnected -> Color.parseColor("#34D399")
                        st.running -> Color.parseColor("#FBBF24")
                        else -> Color.parseColor("#F87171")
                    }
                )
                txtEngineStatus.text = "Động cơ: ${st.engineSummary}"
                txtLogs.text = if (st.logs.isEmpty()) {
                    "Chưa có lệnh nào. Mở https://dd552xx3-hub.github.io/tv360-remote/ trên điện thoại và nhập Mã phòng + PIN ở trên."
                } else {
                    st.logs.joinToString("\n")
                }
            }
        }

        // Tự khởi động luôn dịch vụ nền khi vừa mở app lần đầu
        if (!BridgeStateStore.state.value.running && cfg.autoStart) {
            BridgeForegroundService.start(this)
        }
    }

    private fun populateForm(cfg: BridgeConfig) {
        edtRoomId.setText(cfg.roomId)
        edtPin.setText(cfg.pin)
        edtBrokerUrl.setText(cfg.brokerUrl)
        edtUsername.setText(cfg.username)
        edtPassword.setText(cfg.password)
        txtPairingBig.text = "Mã phòng: ${cfg.roomId}   |   PIN: ${cfg.pin.ifBlank { "(Trống)" }}"
    }

    private fun readFormConfig(autoStart: Boolean): BridgeConfig {
        return BridgeConfig(
            brokerUrl = edtBrokerUrl.text.toString().trim().ifBlank { BridgeConfig.DEFAULT_BROKER },
            username = edtUsername.text.toString().trim(),
            password = edtPassword.text.toString(),
            roomId = BridgeConfig.sanitizeRoomId(edtRoomId.text.toString()),
            pin = edtPin.text.toString().trim(),
            autoStart = autoStart
        )
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    1001
                )
            }
        }
    }
}
