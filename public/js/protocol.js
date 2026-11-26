/**
 * Giao thức điều khiển Box Viettel TV360 qua MQTT (v1)
 * Dùng chung giữa:
 *  - Phần 1: Web App / PWA Remote + Box Giả lập (simulator.html)
 *  - Phần 2: App Cầu Nối TV360-Bridge (.apk) cài trên Box Viettel thật
 */

export const PROTOCOL_VERSION = 'v1';
export const STORAGE_KEY = 'tv360_remote_config_v1';

export const BROKER_PRESETS = [
  {
    id: 'emqx-public',
    label: 'EMQX Cloud Miễn phí (Khuyên dùng test nhanh)',
    url: 'wss://broker.emqx.io:8084/mqtt',
    note: 'Miễn phí, chạy ngay lập tức qua 4G/WiFi. Nên đặt thêm Mã PIN bên dưới.',
  },
  {
    id: 'hivemq-public',
    label: 'HiveMQ Public Cloud (Dự phòng)',
    url: 'wss://broker.hivemq.com:8884/mqtt',
    note: 'Máy chủ công cộng dự phòng khi EMQX bận.',
  },
  {
    id: 'custom',
    label: 'Broker Riêng (HiveMQ Cloud / Mosquitto cá nhân)',
    url: '',
    note: 'Bảo mật tuyệt đối với URL wss://, Username & Password riêng của bạn.',
  },
];

/**
 * Bảng mã phím Android TV KeyEvent (dùng với `adb shell input keyevent <code>`)
 */
export const ANDROID_KEYS = {
  POWER: { code: 26, label: 'Nguồn' },
  WAKEUP: { code: 224, label: 'Bật màn hình' },
  SLEEP: { code: 223, label: 'Tắt màn hình (Ngủ)' },
  VOLUME_UP: { code: 24, label: 'Tăng âm lượng' },
  VOLUME_DOWN: { code: 25, label: 'Giảm âm lượng' },
  VOLUME_MUTE: { code: 164, label: 'Tắt tiếng' },
  DPAD_UP: { code: 19, label: 'Lên' },
  DPAD_DOWN: { code: 20, label: 'Xuống' },
  DPAD_LEFT: { code: 21, label: 'Trái' },
  DPAD_RIGHT: { code: 22, label: 'Phải' },
  DPAD_CENTER: { code: 23, label: 'OK' },
  BACK: { code: 4, label: 'Quay lại' },
  HOME: { code: 3, label: 'Trang chủ' },
  MENU: { code: 82, label: 'Menu' },
  SETTINGS: { code: 176, label: 'Cài đặt' },
  CHANNEL_UP: { code: 166, label: 'Kênh +' },
  CHANNEL_DOWN: { code: 167, label: 'Kênh -' },
  TV: { code: 170, label: 'Truyền hình' },
  GUIDE: { code: 172, label: 'Lịch phát sóng' },
  INFO: { code: 165, label: 'Thông tin' },
  MEDIA_PLAY_PAUSE: { code: 85, label: 'Phát / Tạm dừng' },
  MEDIA_REWIND: { code: 89, label: 'Tua lùi' },
  MEDIA_FAST_FORWARD: { code: 90, label: 'Tua tới' },
  DIGIT_0: { code: 7, label: '0' },
  DIGIT_1: { code: 8, label: '1' },
  DIGIT_2: { code: 9, label: '2' },
  DIGIT_3: { code: 10, label: '3' },
  DIGIT_4: { code: 11, label: '4' },
  DIGIT_5: { code: 12, label: '5' },
  DIGIT_6: { code: 13, label: '6' },
  DIGIT_7: { code: 14, label: '7' },
  DIGIT_8: { code: 15, label: '8' },
  DIGIT_9: { code: 16, label: '9' },
};

export const QUICK_APPS = [
  {
    id: 'tv360',
    name: 'TV360',
    accent: '#ee0033',
    packageName: 'com.viettel.tv360.tv',
    fallbackPackages: ['com.viettel.tv360', 'vn.viettel.tv360'],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    accent: '#ff1f1f',
    packageName: 'com.google.android.youtube.tv',
    fallbackPackages: ['com.google.android.youtube'],
  },
  {
    id: 'vtvgo',
    name: 'VTVgo',
    accent: '#0ea5e9',
    packageName: 'com.vtv.vtvgo.tv',
    fallbackPackages: ['vn.vtv.vtvgo'],
  },
  {
    id: 'netflix',
    name: 'Netflix',
    accent: '#e50914',
    packageName: 'com.netflix.ninja',
    fallbackPackages: ['com.netflix.mediaclient'],
  },
  {
    id: 'settings',
    name: 'Cài đặt',
    accent: '#64748b',
    packageName: 'com.android.tv.settings',
    fallbackPackages: ['com.android.settings'],
  },
];

export const DEFAULT_CHANNELS = [
  { name: 'VTV1', number: '1' },
  { name: 'VTV2', number: '2' },
  { name: 'VTV3', number: '3' },
  { name: 'VTV5', number: '5' },
  { name: 'HTV7', number: '15' },
  { name: 'VTV Cần Thơ', number: '6' },
];

export function buildTopics(roomId) {
  const safeRoom = sanitizeRoomId(roomId);
  const base = `tv360/${PROTOCOL_VERSION}/${safeRoom}`;
  return {
    base,
    cmd: `${base}/cmd`,
    state: `${base}/state`,
    ack: `${base}/ack`,
  };
}

export function sanitizeRoomId(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned || 'tv360-demo';
}

export function generateRoomId() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = 'tv360-';
  const arr = new Uint8Array(10);
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < arr.length; i++) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

export function generatePin() {
  const arr = new Uint32Array(1);
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(arr);
  } else {
    arr[0] = Math.floor(Math.random() * 1000000);
  }
  return String(arr[0] % 1000000).padStart(6, '0');
}

export function generateCmdId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * SHA-256 thuần JS (chạy giống hệt nhau trên cả HTTP LAN, HTTPS, Node.js và Kotlin Android)
 */
export function sha256Hex(message) {
  const utf8 = new TextEncoder().encode(String(message));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const bitLen = utf8.length * 8;
  const paddedLen = (((utf8.length + 9 + 63) >> 6) << 6);
  const bytes = new Uint8Array(paddedLen);
  bytes.set(utf8);
  bytes[utf8.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e;
      e = (d + temp1) >>> 0;
      d = c; c = b; b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

/**
 * Tạo chữ ký xác thực cho mỗi gói lệnh MQTT bằng Mã PIN bí mật + id + timestamp
 * Giúp chặn lệnh lạ ngay cả khi dùng MQTT Broker công cộng
 */
export function signCommand(cmd, pin) {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) return '';
  return sha256Hex(`${cleanPin}|${cmd.id}|${cmd.type}|${cmd.ts}`).slice(0, 24);
}

export function verifyCommandSignature(cmd, pin) {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) return true;
  if (!cmd || !cmd.sig || !cmd.id || !cmd.ts) return false;
  // Chống phát lại gói tin cũ quá 2 phút
  if (Math.abs(Date.now() - Number(cmd.ts)) > 120_000) return false;
  return cmd.sig === signCommand(cmd, cleanPin);
}

export function createCommandPayload(body, pin) {
  const cmd = {
    id: generateCmdId(),
    ts: Date.now(),
    ...body,
  };
  const sig = signCommand(cmd, pin);
  if (sig) cmd.sig = sig;
  return cmd;
}

/**
 * Hiển thị câu lệnh ADB tương đương mà App Cầu Nối (Phần 2) sẽ chạy trên Box Viettel
 */
export function commandToAdbPreview(cmd) {
  if (!cmd) return '';
  switch (cmd.type) {
    case 'KEY':
      return `input keyevent ${cmd.keycode}  # ${cmd.key}`;
    case 'CHANNEL': {
      const digits = String(cmd.number || '').replace(/\D/g, '').split('');
      const codes = digits.map((d) => 7 + Number(d)).join(' ');
      return `input keyevent ${codes} 23  # Kênh ${cmd.number}${cmd.name ? ` (${cmd.name})` : ''}`;
    }
    case 'APP':
      return `monkey -p ${cmd.packageName} -c android.intent.category.LEANBACK_LAUNCHER 1`;
    case 'TEXT': {
      const escaped = String(cmd.text || '').replace(/\s+/g, '%s');
      return `input text "${escaped}"${cmd.submit ? ' && input keyevent 66' : ''}`;
    }
    case 'PING':
      return `# PING kiểm tra trạng thái Box`;
    default:
      return `# ${cmd.type}`;
  }
}

export function getDefaultConfig() {
  return {
    brokerPreset: 'emqx-public',
    brokerUrl: BROKER_PRESETS[0].url,
    username: '',
    password: '',
    roomId: generateRoomId(),
    pin: generatePin(),
    deviceName: 'Box Viettel Phòng Khách',
    haptics: true,
    channels: DEFAULT_CHANNELS.map((c) => ({ ...c })),
  };
}

export function loadConfig() {
  const defaults = getDefaultConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      saveConfig(defaults);
      return defaults;
    }
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      roomId: sanitizeRoomId(parsed.roomId || defaults.roomId),
      channels:
        Array.isArray(parsed.channels) && parsed.channels.length
          ? parsed.channels
          : defaults.channels,
    };
  } catch {
    return defaults;
  }
}

export function saveConfig(cfg) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function encodeShareConfig(cfg) {
  const minimal = {
    b: cfg.brokerPreset,
    u: cfg.brokerUrl,
    un: cfg.username || '',
    pw: cfg.password || '',
    r: cfg.roomId,
    p: cfg.pin,
    n: cfg.deviceName,
  };
  const json = JSON.stringify(minimal);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareConfig(encoded) {
  try {
    const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || !data.r) return null;
    return {
      brokerPreset: data.b || 'emqx-public',
      brokerUrl: data.u || BROKER_PRESETS[0].url,
      username: data.un || '',
      password: data.pw || '',
      roomId: sanitizeRoomId(data.r),
      pin: String(data.p || ''),
      deviceName: String(data.n || 'Box Viettel TV360'),
    };
  } catch {
    return null;
  }
}
