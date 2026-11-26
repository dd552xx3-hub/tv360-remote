import { MqttWsClient } from './mqtt-client.js';
import {
  buildTopics,
  commandToAdbPreview,
  decodeShareConfig,
  loadConfig,
  verifyCommandSignature,
} from './protocol.js';

let config = loadConfig();
const hashMatch = (window.location.hash || '').match(/cfg=([^&]+)/);
if (hashMatch) {
  const imported = decodeShareConfig(hashMatch[1]);
  if (imported) {
    config = { ...config, ...imported };
  }
}

const topics = buildTopics(config.roomId);

const CHANNELS = [
  { number: '1', name: 'VTV1 HD' },
  { number: '2', name: 'VTV2' },
  { number: '3', name: 'VTV3 HD' },
  { number: '5', name: 'VTV5' },
  { number: '6', name: 'VTV Cần Thơ' },
  { number: '15', name: 'HTV7 HD' },
];

const state = {
  online: true,
  power: true,
  volume: 60,
  muted: false,
  currentApp: 'TV360',
  channelNumber: '1',
  channelName: 'VTV1 HD',
  focusIndex: 0,
  playing: true,
  engine: 'simulator',
  updatedAt: Date.now(),
};

const elDot = document.getElementById('simDot');
const elStatus = document.getElementById('simStatus');
const elScreen = document.getElementById('tvScreen');
const elSleep = document.getElementById('tvSleepOverlay');
const elAppName = document.getElementById('tvAppName');
const elChannelBanner = document.getElementById('tvChannelBanner');
const elGrid = document.getElementById('tvGrid');
const elLastAction = document.getElementById('tvLastAction');
const elVolText = document.getElementById('tvVolText');
const elVolFill = document.getElementById('tvVolFill');
const elLogBox = document.getElementById('simLogBox');
document.getElementById('simRoomLabel').textContent = config.roomId;
document.getElementById('simPinLabel').textContent = config.pin || '(Không dùng PIN)';

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function appendLog(type, msg, adb = '') {
  const item = document.createElement('div');
  item.className = 'log-item';
  const cls = type === 'ok' ? 'log-ok' : type === 'err' ? 'log-err' : 'log-cmd';
  const time = new Date().toTimeString().slice(0, 8);
  item.innerHTML =
    `<span class="log-time">${time}</span>` +
    `<span class="${cls}">${escapeHtml(msg)}</span>` +
    (adb ? `<span class="log-adb">$ adb shell ${escapeHtml(adb)}</span>` : '');
  elLogBox.prepend(item);
  while (elLogBox.children.length > 80) elLogBox.removeChild(elLogBox.lastChild);
}

function renderTv() {
  elScreen.classList.toggle('is-sleep', !state.power);
  elSleep.classList.toggle('show', !state.power);
  elAppName.textContent = state.currentApp;
  elChannelBanner.textContent =
    state.currentApp === 'TV360'
      ? `Kênh ${state.channelNumber} · ${state.channelName}`
      : `Đang mở ứng dụng ${state.currentApp}`;

  elVolText.textContent = state.muted ? '🔇 MUTE' : `🔊 ${state.volume}%`;
  elVolFill.style.width = `${state.muted ? 0 : state.volume}%`;

  elGrid.innerHTML = '';
  CHANNELS.forEach((ch, idx) => {
    const tile = document.createElement('div');
    tile.className = `tv-tile${idx === state.focusIndex ? ' focused' : ''}`;
    tile.innerHTML = `<div class="tv-tile-ch">Kênh ${ch.number}</div><div class="tv-tile-name">${ch.name}</div>`;
    elGrid.appendChild(tile);
  });
}

const mqtt = new MqttWsClient({
  url: config.brokerUrl,
  clientId: `boxsim_${Math.random().toString(16).slice(2, 10)}`,
  username: config.username,
  password: config.password,
  keepAlive: 20,
  reconnect: true,
  will: {
    topic: topics.state,
    payload: JSON.stringify({ online: false, engine: 'simulator', updatedAt: Date.now() }),
    qos: 1,
    retain: true,
  },
});

function publishState() {
  state.updatedAt = Date.now();
  mqtt.publish(topics.state, state, { qos: 0, retain: true });
}

function handleCommand(cmd) {
  switch (cmd.type) {
    case 'PING':
      elLastAction.textContent = 'Nhận lệnh PING kiểm tra kết nối';
      break;

    case 'KEY': {
      switch (cmd.key) {
        case 'POWER':
          state.power = !state.power;
          elLastAction.textContent = state.power ? 'Đã bật màn hình Box' : 'Đã đưa Box vào trạng thái ngủ';
          break;
        case 'WAKEUP':
          state.power = true;
          elLastAction.textContent = 'Đã đánh thức màn hình';
          break;
        case 'SLEEP':
          state.power = false;
          elLastAction.textContent = 'Đã tắt màn hình';
          break;
        case 'VOLUME_UP':
          state.muted = false;
          state.volume = Math.min(100, state.volume + 5);
          elLastAction.textContent = `Âm lượng: ${state.volume}%`;
          break;
        case 'VOLUME_DOWN':
          state.muted = false;
          state.volume = Math.max(0, state.volume - 5);
          elLastAction.textContent = `Âm lượng: ${state.volume}%`;
          break;
        case 'VOLUME_MUTE':
          state.muted = !state.muted;
          elLastAction.textContent = state.muted ? 'Đã tắt tiếng' : 'Đã mở lại tiếng';
          break;
        case 'DPAD_LEFT':
          state.focusIndex = (state.focusIndex + CHANNELS.length - 1) % CHANNELS.length;
          elLastAction.textContent = 'Di chuyển Trái';
          break;
        case 'DPAD_RIGHT':
          state.focusIndex = (state.focusIndex + 1) % CHANNELS.length;
          elLastAction.textContent = 'Di chuyển Phải';
          break;
        case 'DPAD_UP':
          state.focusIndex = (state.focusIndex + CHANNELS.length - 3) % CHANNELS.length;
          elLastAction.textContent = 'Di chuyển Lên';
          break;
        case 'DPAD_DOWN':
          state.focusIndex = (state.focusIndex + 3) % CHANNELS.length;
          elLastAction.textContent = 'Di chuyển Xuống';
          break;
        case 'DPAD_CENTER': {
          const picked = CHANNELS[state.focusIndex];
          state.power = true;
          state.currentApp = 'TV360';
          state.channelNumber = picked.number;
          state.channelName = picked.name;
          elLastAction.textContent = `OK → Đang phát ${picked.name}`;
          break;
        }
        case 'CHANNEL_UP': {
          const curIdx = CHANNELS.findIndex((c) => c.number === state.channelNumber);
          const next = CHANNELS[(curIdx + 1 + CHANNELS.length) % CHANNELS.length];
          state.currentApp = 'TV360';
          state.channelNumber = next.number;
          state.channelName = next.name;
          state.focusIndex = CHANNELS.indexOf(next);
          elLastAction.textContent = `CH+ → Kênh ${next.number} (${next.name})`;
          break;
        }
        case 'CHANNEL_DOWN': {
          const curIdx = CHANNELS.findIndex((c) => c.number === state.channelNumber);
          const prev = CHANNELS[(curIdx - 1 + CHANNELS.length) % CHANNELS.length];
          state.currentApp = 'TV360';
          state.channelNumber = prev.number;
          state.channelName = prev.name;
          state.focusIndex = CHANNELS.indexOf(prev);
          elLastAction.textContent = `CH- → Kênh ${prev.number} (${prev.name})`;
          break;
        }
        case 'HOME':
          state.power = true;
          state.currentApp = 'Android TV Home';
          elLastAction.textContent = 'Đã về Màn hình chính Android TV';
          break;
        case 'TV':
          state.power = true;
          state.currentApp = 'TV360';
          elLastAction.textContent = 'Đã mở Truyền hình TV360';
          break;
        case 'BACK':
          elLastAction.textContent = 'Đã bấm Quay lại (BACK)';
          break;
        case 'MENU':
          elLastAction.textContent = 'Đã mở Menu tùy chọn';
          break;
        case 'MEDIA_PLAY_PAUSE':
          state.playing = !state.playing;
          elLastAction.textContent = state.playing ? '▶ Đang phát' : '⏸ Đã tạm dừng';
          break;
        default:
          elLastAction.textContent = `Nhận phím: ${cmd.key} (keycode ${cmd.keycode})`;
      }
      break;
    }

    case 'CHANNEL': {
      state.power = true;
      state.currentApp = 'TV360';
      const found = CHANNELS.find((c) => c.number === String(cmd.number));
      state.channelNumber = String(cmd.number);
      state.channelName = cmd.name || found?.name || `Kênh số ${cmd.number}`;
      if (found) state.focusIndex = CHANNELS.indexOf(found);
      elLastAction.textContent = `Chuyển nhanh sang kênh ${state.channelNumber} (${state.channelName})`;
      break;
    }

    case 'APP':
      state.power = true;
      state.currentApp = cmd.name || cmd.app || cmd.packageName;
      elLastAction.textContent = `Đã khởi chạy ứng dụng ${state.currentApp}`;
      break;

    case 'TEXT':
      state.power = true;
      elLastAction.textContent = `Tìm kiếm trên TV: "${cmd.text}"`;
      break;

    default:
      elLastAction.textContent = `Lệnh: ${cmd.type}`;
  }

  renderTv();
  publishState();
}

mqtt.on('status', (status) => {
  elDot.className = 'dot';
  if (status === 'connected') {
    elDot.classList.add('online');
    elStatus.textContent = `Đã kết nối MQTT Cloud · Đang lắng nghe ${topics.cmd}`;
  } else if (status === 'connecting' || status === 'reconnecting') {
    elDot.classList.add('connecting');
    elStatus.textContent = 'Đang kết nối MQTT Cloud...';
  } else {
    elDot.classList.add('offline');
    elStatus.textContent = 'Mất kết nối MQTT';
  }
});

mqtt.on('connect', () => {
  appendLog('ok', `Box giả lập đã online trên ${config.brokerUrl}`);
  mqtt.subscribe(topics.cmd, 0);
  publishState();
});

mqtt.on('message', (topic, payloadText) => {
  if (topic !== topics.cmd) return;
  let cmd = null;
  try {
    cmd = JSON.parse(payloadText);
  } catch {
    return;
  }

  const valid = verifyCommandSignature(cmd, config.pin);
  if (!valid) {
    appendLog('err', `Chặn lệnh sai Mã PIN (id=${cmd.id || '?'})`);
    mqtt.publish(
      topics.ack,
      { id: cmd.id, ok: false, error: 'Sai mã PIN xác thực!', ts: Date.now() },
      { qos: 0, retain: false }
    );
    return;
  }

  appendLog('cmd', `Nhận lệnh [${cmd.type}] từ Remote`, commandToAdbPreview(cmd));
  handleCommand(cmd);
  mqtt.publish(topics.ack, { id: cmd.id, ok: true, ts: Date.now() }, { qos: 0, retain: false });
});

window.addEventListener('beforeunload', () => {
  mqtt.publish(
    topics.state,
    { online: false, engine: 'simulator', updatedAt: Date.now() },
    { qos: 0, retain: true }
  );
  mqtt.disconnect();
});

renderTv();
mqtt.connect();
