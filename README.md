# TV360 Remote PWA — Điều khiển Box Viettel từ xa qua 4G / MQTT (Phần 1)

Web App / PWA **không cần cài thêm thư viện (`0 dependencies`)**, hỗ trợ cài lên màn hình chính điện thoại Android & iPhone như app thật và điều khiển Box Viettel TV360 từ bất cứ đâu qua **MQTT Cloud (`wss://`)**.

## Cấu trúc thư mục

- `server.mjs` — Web server cục bộ thuần Node.js (không cần `pnpm install`).
- `public/index.html` — Giao diện Remote PWA (Nguồn, Mở màn, Tắt tiếng, Live TV, Ứng dụng nhanh, Kênh yêu thích 1 chạm, VOL/CH, D-Pad 5 chiều, Bàn phím số 0–9, Media + Gõ tìm kiếm lên TV, Nhật ký MQTT).
- `public/simulator.html` — **Box Viettel TV360 Giả lập** kết nối chung MQTT Cloud để test bấm xuyên 4G ngay lập tức trước khi cài Phần 2 lên Box thật.
- `public/js/mqtt-client.js` — Client MQTT 3.1.1 over WebSocket viết thuần JS (tự kết nối lại khi đổi WiFi $\leftrightarrow$ 4G, hỗ trợ Last Will & Testament và xác thực tài khoản Broker riêng).
- `public/js/protocol.js` — Chuẩn giao thức dùng chung cho cả Phần 1 (Remote) và Phần 2 (`TV360-Bridge.apk` trên Box Viettel), kèm chữ ký bảo mật SHA-256 theo Mã PIN.

## Cách chạy thử ngay

```bash
node server.mjs
```

Sau đó mở trình duyệt trên điện thoại (Chrome / Safari):
1. Vào `http://127.0.0.1:8787` để mở **Remote TV360**.
2. Bấm nút **Mở Box giả lập** ở cuối màn hình (hoặc mở trên một thiết bị khác bằng 4G rồi nhập chung **Room ID** & **Mã PIN** trong phần Cài đặt).
3. Bấm thử các phím trên Remote và xem màn hình Box giả lập phản hồi tức thì cùng câu lệnh ADB tương ứng.

## Đưa lên Internet miễn phí để dùng mọi lúc mọi nơi

Vì toàn bộ thư mục `public/` là file tĩnh 100%, bạn có thể đẩy thư mục `public/` lên **Cloudflare Pages**, **GitHub Pages** hoặc **Vercel** hoàn toàn miễn phí để có link `https://...`, sau đó chọn **"Thêm vào màn hình chính" (Add to Home Screen)** trên điện thoại là có app Remote riêng như Hunonic.
