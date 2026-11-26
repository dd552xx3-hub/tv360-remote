# TV360 Remote — Điều khiển Box Viettel TV360 từ xa qua 4G / MQTT

Hệ thống điều khiển Box TV Viettel TV360 từ bất cứ đâu (4G/5G/WiFi khác nhau, **0đ phần cứng**) gồm 2 phần:

- **Phần 1 (`public/` — Web App / PWA Remote):**
  - Mở ngay trên điện thoại (Android & iPhone): https://dd552xx3-hub.github.io/tv360-remote/
  - Box TV360 Giả lập để test nhanh: https://dd552xx3-hub.github.io/tv360-remote/simulator.html
- **Phần 2 (`android-bridge/` — App Cầu Nối `TV360-Bridge.apk` cài lên Box Viettel):**
  - Tải file `.apk` build sẵn tự động trên GitHub Releases:
    https://github.com/dd552xx3-hub/tv360-remote/releases/latest/download/TV360-Bridge.apk

---

## Hướng dẫn cài đặt 1 lần lên Box Viettel TV360 (~5 phút)

### Bước 1: Bật Gỡ lỗi USB / Mạng trên Box Viettel
1. Trên màn hình TV, vào **Cài đặt (Settings) → Tùy chọn thiết bị (Device Preferences) → Giới thiệu (About)**.
2. Di chuyển xuống mục **Bản dựng (Build)** và bấm phím **OK liên tiếp 7 lần** cho đến khi hiện *"Bạn đã là nhà phát triển"*.
3. Quay ra mục **Tùy chọn nhà phát triển (Developer options)** $\rightarrow$ bật **Gỡ lỗi USB (USB debugging)** (và **Gỡ lỗi qua mạng / Network debugging** nếu Box có mục này).

### Bước 2: Tải & cài `TV360-Bridge.apk` lên Box Viettel
Chọn 1 trong 3 cách tiện nhất cho bạn:
- **Cách 1 (Nhanh nhất bằng app Downloader trên CH Play của Box):**
  Mở CH Play trên TV tải app **Downloader by AFTVnews**, gõ đường link:
  `https://github.com/dd552xx3-hub/tv360-remote/releases/latest/download/TV360-Bridge.apk`
  rồi bấm **Go → Cài đặt (Install)**.
- **Cách 2 (App Send Files to TV):**
  Tải file `TV360-Bridge.apk` về điện thoại rồi gửi sang Box qua app **Send Files to TV** (cài trên cả điện thoại và Box).
- **Cách 3 (USB):**
  Chép file `TV360-Bridge.apk` vào USB, cắm vào Box Viettel và mở bằng trình quản lý tệp để cài.

### Bước 3: Ghép nối lần đầu trên TV & Điện thoại
1. Mở app **TV360 Bridge** trên Box Viettel.
2. Ghi lại **Mã phòng** (VD: `tv360-4829`) và **Mã PIN 6 số** đang hiển thị to trên màn hình TV.
3. Bấm nút **Kết nối ADB (127.0.0.1:5555)** trên màn hình TV $\rightarrow$ khi Android TV hiện hộp thoại *"Cho phép gỡ lỗi USB?"*, tích chọn **Luôn cho phép từ máy tính này** rồi bấm **OK**.
4. *(Khuyên dùng)* Bấm tiếp **Bật Trợ năng dự phòng** $\rightarrow$ bật **TV360 Bridge** để các phím Home/Quay lại/Âm lượng/Mở App luôn chạy bền bỉ kể cả sau khi mất điện.
5. Trên điện thoại, mở https://dd552xx3-hub.github.io/tv360-remote/ $\rightarrow$ bấm biểu tượng **Cài đặt (⚙)** $\rightarrow$ nhập đúng **Mã phòng** và **Mã PIN** trên TV $\rightarrow$ bấm **Lưu & Kết nối lại**.
6. Khi thấy đèn chuyển sang **Box Online**, bạn có thể tắt WiFi, bật **4G/5G** và bấm thử mọi phím từ bất cứ đâu!

---

## Chạy thử Web App tại máy (Development)

```bash
node server.mjs
```
Mở `http://127.0.0.1:8787` trên trình duyệt.
