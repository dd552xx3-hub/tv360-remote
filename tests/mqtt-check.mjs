import assert from 'node:assert/strict';
import {
  ANDROID_KEYS,
  buildTopics,
  createCommandPayload,
  decodeShareConfig,
  encodeShareConfig,
  sha256Hex,
  verifyCommandSignature,
} from '../public/js/protocol.js';
import { MqttWsClient } from '../public/js/mqtt-client.js';

// 1. Kiểm tra SHA-256 chuẩn khớp với vector NIST ("abc")
assert.equal(
  sha256Hex('abc'),
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  'SHA-256 test vector failed'
);
console.log('[OK] SHA-256 pure-JS khớp 100% chuẩn NIST (tương thích Kotlin MessageDigest)');

// 2. Kiểm tra ký & xác thực Mã PIN lệnh MQTT
const cmd = createCommandPayload({ type: 'KEY', key: 'DPAD_UP', keycode: ANDROID_KEYS.DPAD_UP.code }, '123456');
assert.equal(verifyCommandSignature(cmd, '123456'), true, 'Valid PIN should pass');
assert.equal(verifyCommandSignature(cmd, '999999'), false, 'Wrong PIN must fail');
console.log('[OK] Xác thực chữ ký Mã PIN hoạt động chuẩn');

// 3. Kiểm tra mã hóa / giải mã link chia sẻ cho người nhà
const sampleCfg = {
  brokerPreset: 'emqx-public',
  brokerUrl: 'wss://broker.emqx.io:8084/mqtt',
  username: '',
  password: '',
  roomId: 'tv360-phongkhach',
  pin: '654321',
  deviceName: 'Box Viettel Phòng Khách',
};
const decoded = decodeShareConfig(encodeShareConfig(sampleCfg));
assert.equal(decoded.roomId, sampleCfg.roomId);
assert.equal(decoded.pin, sampleCfg.pin);
assert.equal(decoded.deviceName, sampleCfg.deviceName);
console.log('[OK] Encode/Decode link chia sẻ cho người nhà chuẩn');

// 4. Kiểm tra gửi-nhận MQTT thật qua EMQX Cloud WebSocket (tự động dọn dẹp sau 5s)
const room = `tv360-selftest-${Math.random().toString(36).slice(2, 8)}`;
const topics = buildTopics(room);
const brokerUrl = 'wss://broker.emqx.io:8084/mqtt';

const boxClient = new MqttWsClient({ url: brokerUrl, clientId: `test_box_${Date.now()}`, reconnect: false });
const remoteClient = new MqttWsClient({ url: brokerUrl, clientId: `test_rem_${Date.now()}`, reconnect: false });

await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => {
    boxClient.disconnect();
    remoteClient.disconnect();
    reject(new Error('Timeout kết nối MQTT Cloud (có thể mạng đang offline)'));
  }, 10000);

  let connectedCount = 0;
  const startTest = () => {
    connectedCount += 1;
    if (connectedCount < 2) return;
    boxClient.subscribe(topics.cmd, 0);
    remoteClient.subscribe(topics.ack, 0);
    setTimeout(() => {
      const testCmd = createCommandPayload({ type: 'CHANNEL', number: '1', name: 'VTV1' }, '123456');
      remoteClient.publish(topics.cmd, testCmd, { qos: 0, retain: false });
    }, 350);
  };

  boxClient.on('connect', startTest);
  remoteClient.on('connect', startTest);

  boxClient.on('message', (topic, text) => {
    if (topic !== topics.cmd) return;
    const received = JSON.parse(text);
    assert.equal(verifyCommandSignature(received, '123456'), true);
    assert.equal(received.number, '1');
    boxClient.publish(topics.ack, { id: received.id, ok: true }, { qos: 0, retain: false });
  });

  remoteClient.on('message', (topic, text) => {
    if (topic !== topics.ack) return;
    const ack = JSON.parse(text);
    assert.equal(ack.ok, true);
    clearTimeout(timeout);
    boxClient.disconnect();
    remoteClient.disconnect();
    console.log(`[OK] Test vòng lặp MQTT Cloud thật (Remote -> EMQX -> Box -> ACK) thành công!`);
    resolve();
  });

  boxClient.on('error', (e) => {
    clearTimeout(timeout);
    reject(e);
  });

  boxClient.connect();
  remoteClient.connect();
});
