import { MqttWsClient } from './mqtt-client.js';
import {
  ANDROID_KEYS,
  BROKER_PRESETS,
  QUICK_APPS,
  buildTopics,
  commandToAdbPreview,
  createCommandPayload,
  decodeShareConfig,
  encodeShareConfig,
  generatePin,
  generateRoomId,
  loadConfig,
  sanitizeRoomId,
  saveConfig,
} from './protocol.js';

// Đăng ký Service Worker để cài ra màn hình chính như app thật (PWA)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

let config = loadConfig();
applyConfigFromUrlHash();

let mqtt = null;
let topics = buildTopics(config.roomId);
let boxState = null;
let pendingCommands = new Map(); // cmdId -> { sentAt, label }
let dialBuffer = '';
let dialAutoTimer = null;
let toastTimer = null;

// DOM Elements
const elDeviceTitle = document.getElementById('deviceTitle');
const elMqttDot = document.getElementById('mqttDot');
const elMqttStatusText = document.getElementById('mqttStatusText');
const elBoxBadge = document.getElementById('boxBadge');
const elBoxDetail = document.getElementById('boxDetail');
const elBtnPingBox = document.getElementById('btnPingBox');
const elVolLabel = document.getElementById('volLabel');
const elQuickApps = document.getElementById('quickAppsStrip');
const elFavChannels = document.getElementById('favChannelsStrip');
const elDialDigits = document.getElementById('dialDigits');
const elLogBox = document.getElementById('logBox');
const elTopicSummary = document.getElementById('topicSummary');
const elSimLink = document.getElementById('openSimulatorLink');
const elToast = document.getElementById('toast');

// Settings Modal DOM
const elModal = document.getElementById('settingsModal');
const elCfgDeviceName = document.getElementById('cfgDeviceName');
const elCfgRoomId = document.getElementById('cfgRoomId');
const elCfgPin = document.getElementById('cfgPin');
const elCfgBrokerPreset = document.getElementById('cfgBrokerPreset');
const elBrokerPresetNote = document.getElementById('brokerPresetNote');
const elCustomBrokerFields = document.getElementById('customBrokerFields');
const elCfgBrokerUrl = document.getElementById('cfgBrokerUrl');
const elCfgUsername = document.getElementById('cfgUsername');
const elCfgPassword = document.getElementById('cfgPassword');
const elChannelEditorList = document.getElementById('channelEditorList');

function applyConfigFromUrlHash() {
  const hash = window.location.hash || '';
  const match = hash.match(/cfg=([^&]+)/);
  if (!match) return;
  const imported = decodeShareConfig(match[1]);
  if (!imported) return;
  config = { ...config, ...imported };
  saveConfig(config);
  history.replaceState(null, '', window.location.pathname + window.location.search);
  setTimeout(() => showToast(`Đã nhập cấu hình: ${config.deviceName}`), 350);
}

function vibrate(ms = 16) {
  if (config.haptics && navigator.vibrate) {
    try {
      navigator.vibrate(ms);
    } catch {
      // ignore
    }
  }
}

function showToast(msg) {
  elToast.textContent = msg;
  elToast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elToast.classList.remove('show'), 2200);
}

function formatTime(date = new Date()) {
  return date.toTimeString().slice(0, 8);
}

function appendLog(type, summary, adbLine = '') {
  const item = document.createElement('div');
  item.className = 'log-item';
  const cls = type === 'ok' ? 'log-ok' : type === 'err' ? 'log-err' : 'log-cmd';
  item.innerHTML =
    `<span class="log-time">${formatTime()}</span>` +
    `<span class="${cls}">${escapeHtml(summary)}</span>` +
    (adbLine ? `<span class="log-adb">$ ${escapeHtml(adbLine)}</span>` : '');
  elLogBox.prepend(item);
  while (elLogBox.children.length > 60) {
    elLogBox.removeChild(elLogBox.lastChild);
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function updateSimulatorLink() {
  const encoded = encodeShareConfig(config);
  elSimLink.href = `./simulator.html#cfg=${encoded}`;
}

function renderQuickApps() {
  elQuickApps.innerHTML = '';
  for (const app of QUICK_APPS) {
    const btn = document.createElement('button');
    btn.className = `r-btn pill-btn${app.id === 'tv360' ? ' app-tv360' : ''}`;
    btn.textContent = app.name;
    btn.addEventListener('click', () => {
      vibrate(20);
      sendCommand(
        {
          type: 'APP',
          app: app.id,
          name: app.name,
          packageName: app.packageName,
          fallbackPackages: app.fallbackPackages,
        },
        `Mở ${app.name}`
      );
    });
    elQuickApps.appendChild(btn);
  }
}

function renderFavChannels() {
  elFavChannels.innerHTML = '';
  for (const ch of config.channels) {
    const btn = document.createElement('button');
    btn.className = 'r-btn pill-btn ch-pill';
    btn.innerHTML = `<span>${escapeHtml(ch.name)}</span><span class="ch-num">${escapeHtml(ch.number)}</span>`;
    btn.addEventListener('click', () => {
      vibrate(18);
      sendCommand(
        {
          type: 'CHANNEL',
          number: String(ch.number),
          name: ch.name,
        },
        `Chuyển kênh ${ch.name} (${ch.number})`
      );
    });
    elFavChannels.appendChild(btn);
  }
}

function renderBoxState() {
  if (!boxState) {
    elBoxBadge.className = 'badge badge-wait';
    elBoxBadge.textContent = 'Chờ Box...';
    elBoxDetail.textContent = 'Chưa thấy Box online trong phòng này';
    elVolLabel.textContent = 'VOL';
    return;
  }

  if (!boxState.online) {
    elBoxBadge.className = 'badge badge-offline';
    elBoxBadge.textContent = 'Box Offline';
    elBoxDetail.textContent = 'Box đang mất mạng hoặc chưa bật Bridge';
    return;
  }

  elBoxBadge.className = 'badge badge-online';
  elBoxBadge.textContent = boxState.power === false ? 'Box Đang ngủ' : 'Box Online';

  const parts = [];
  if (boxState.currentApp) parts.push(boxState.currentApp);
  if (boxState.channelName || boxState.channelNumber) {
    parts.push(
      boxState.channelName
        ? `Kênh ${boxState.channelNumber || ''} ${boxState.channelName}`.trim()
        : `Kênh ${boxState.channelNumber}`
    );
  }
  if (typeof boxState.volume === 'number') {
    elVolLabel.textContent = boxState.muted ? 'MUTE' : `V${boxState.volume}`;
    parts.push(boxState.muted ? 'Tắt tiếng' : `Âm lượng ${boxState.volume}%`);
  }
  if (boxState.engine) parts.push(`[${boxState.engine}]`);

  elBoxDetail.textContent = parts.join(' · ') || 'Sẵn sàng nhận lệnh';
}

function setMqttUiStatus(status) {
  elMqttDot.className = 'dot';
  switch (status) {
    case 'connected':
      elMqttDot.classList.add('online');
      elMqttStatusText.textContent = `MQTT Cloud · Phòng ${config.roomId}`;
      break;
    case 'connecting':
    case 'reconnecting':
      elMqttDot.classList.add('connecting');
      elMqttStatusText.textContent =
        status === 'reconnecting' ? 'Đang kết nối lại MQTT...' : 'Đang kết nối MQTT Cloud...';
      break;
    default:
      elMqttDot.classList.add('offline');
      elMqttStatusText.textContent = 'Mất kết nối MQTT';
      break;
  }
}

function connectMqtt() {
  if (mqtt) {
    mqtt.disconnect();
    mqtt = null;
  }

  topics = buildTopics(config.roomId);
  boxState = null;
  renderBoxState();
  elDeviceTitle.textContent = config.deviceName;
  elTopicSummary.textContent = `Topic: ${topics.cmd}`;
  updateSimulatorLink();

  const clientId = `remote_${Math.random().toString(16).slice(2, 10)}`;
  mqtt = new MqttWsClient({
    url: config.brokerUrl,
    clientId,
    username: config.username,
    password: config.password,
    keepAlive: 25,
    reconnect: true,
  });

  mqtt.on('status', setMqttUiStatus);

  mqtt.on('connect', () => {
    appendLog('ok', `Đã kết nối ${config.brokerUrl} (Phòng: ${config.roomId})`);
    mqtt.subscribe(topics.state, 0);
    mqtt.subscribe(topics.ack, 0);
    // Hỏi trạng thái Box ngay khi vừa vào app
    sendCommand({ type: 'PING' }, 'Kiểm tra kết nối Box', { silentToast: true });
  });

  mqtt.on('message', (topic, payloadText) => {
    let data = null;
    try {
      data = JSON.parse(payloadText);
    } catch {
      return;
    }

    if (topic === topics.state) {
      boxState = data;
      renderBoxState();
      return;
    }

    if (topic === topics.ack) {
      const pending = pendingCommands.get(data.id);
      if (pending) {
        const rtt = Math.max(1, Date.now() - pending.sentAt);
        pendingCommands.delete(data.id);
        elBtnPingBox.textContent = `${rtt}ms`;
        if (data.ok) {
          appendLog('ok', `✓ Box đã thực thi: ${pending.label} (${rtt}ms)`);
        } else {
          appendLog('err', `✗ Box từ chối: ${data.error || 'Sai mã PIN'}`);
          showToast(data.error || 'Box từ chối lệnh (kiểm tra Mã PIN)');
        }
      }
    }
  });

  mqtt.on('error', (err) => {
    appendLog('err', err.message);
  });

  mqtt.connect();
}

function sendCommand(body, label, options = {}) {
  if (!mqtt || !mqtt.connected) {
    showToast('Chưa kết nối được MQTT Cloud...');
    return false;
  }

  const payload = createCommandPayload(body, config.pin);
  const ok = mqtt.publish(topics.cmd, payload, { qos: 0, retain: false });
  if (ok) {
    pendingCommands.set(payload.id, { sentAt: Date.now(), label });
    // Dọn map chống rò rỉ bộ nhớ nếu Box offline không ACK
    if (pendingCommands.size > 40) {
      const firstKey = pendingCommands.keys().next().value;
      pendingCommands.delete(firstKey);
    }
    appendLog('cmd', `→ ${label}`, commandToAdbPreview(payload));
    if (!options.silentToast && boxState && !boxState.online) {
      showToast('Đã gửi lệnh (lưu ý: Box đang báo Offline)');
    }
  }
  return ok;
}

function sendKey(keyName) {
  const def = ANDROID_KEYS[keyName];
  if (!def) return;
  vibrate(16);
  sendCommand(
    {
      type: 'KEY',
      key: keyName,
      keycode: def.code,
    },
    def.label
  );
}

// Gắn sự kiện bấm & giữ lặp lại (press-and-hold) cho các nút remote
function bindRemoteButtons() {
  const buttons = document.querySelectorAll('[data-key]');
  for (const btn of buttons) {
    const keyName = btn.dataset.key;
    const allowRepeat = btn.dataset.repeat === 'true';

    let holdTimeout = null;
    let repeatInterval = null;
    let handledByPointer = false;

    const stopRepeat = () => {
      btn.classList.remove('is-pressed');
      if (holdTimeout) {
        clearTimeout(holdTimeout);
        holdTimeout = null;
      }
      if (repeatInterval) {
        clearInterval(repeatInterval);
        repeatInterval = null;
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      handledByPointer = true;
      btn.classList.add('is-pressed');
      sendKey(keyName);

      if (allowRepeat) {
        holdTimeout = setTimeout(() => {
          repeatInterval = setInterval(() => sendKey(keyName), 155);
        }, 380);
      }
    });

    btn.addEventListener('pointerup', stopRepeat);
    btn.addEventListener('pointerleave', stopRepeat);
    btn.addEventListener('pointercancel', stopRepeat);

    // Hỗ trợ bàn phím / Enter cho accessibility
    btn.addEventListener('click', () => {
      if (handledByPointer) {
        handledByPointer = false;
        return;
      }
      sendKey(keyName);
    });
  }
}

// Bàn phím số 0-9 chọn kênh
function bindNumpad() {
  const updatePreview = () => {
    elDialDigits.textContent = dialBuffer || '---';
  };

  const commitDial = () => {
    clearTimeout(dialAutoTimer);
    if (!dialBuffer) return;
    const num = dialBuffer;
    dialBuffer = '';
    updatePreview();
    sendCommand({ type: 'CHANNEL', number: num }, `Chuyển tới kênh ${num}`);
  };

  document.querySelectorAll('[data-digit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      vibrate(14);
      const digit = btn.dataset.digit;
      if (dialBuffer.length >= 4) dialBuffer = '';
      dialBuffer += digit;
      updatePreview();
      // Cũng gửi luôn hoặc chờ 1.6s tự vào kênh (tiện cho cả TV360 bấm số trực tiếp)
      clearTimeout(dialAutoTimer);
      dialAutoTimer = setTimeout(commitDial, 1600);
    });
  });

  document.getElementById('btnDialClear').addEventListener('click', () => {
    vibrate(12);
    clearTimeout(dialAutoTimer);
    dialBuffer = dialBuffer.slice(0, -1);
    updatePreview();
  });

  document.getElementById('btnDialGo').addEventListener('click', () => {
    vibrate(20);
    commitDial();
  });
}

// Chuyển tab dưới cùng
function bindTabs() {
  const tabBtns = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.tab-panel');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
    });
  });
}

// Gửi văn bản tìm kiếm lên TV
function bindTextInput() {
  const form = document.getElementById('textSendForm');
  const input = document.getElementById('tvTextInput');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    vibrate(18);
    sendCommand({ type: 'TEXT', text, submit: true }, `Gõ chữ: "${text}"`);
    input.value = '';
    showToast(`Đã gửi chữ lên TV: ${text}`);
  });
}

// Modal Cài đặt
function initBrokerPresets() {
  elCfgBrokerPreset.innerHTML = '';
  for (const preset of BROKER_PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    elCfgBrokerPreset.appendChild(opt);
  }
}

function syncBrokerPresetUi() {
  const preset = BROKER_PRESETS.find((p) => p.id === elCfgBrokerPreset.value) || BROKER_PRESETS[0];
  elBrokerPresetNote.textContent = preset.note;
  const isCustom = preset.id === 'custom';
  elCustomBrokerFields.style.display = isCustom ? 'flex' : 'none';
  if (!isCustom) {
    elCfgBrokerUrl.value = preset.url;
  }
}

function renderChannelEditor(channels) {
  elChannelEditorList.innerHTML = '';
  channels.forEach((ch, idx) => {
    const row = document.createElement('div');
    row.className = 'channel-editor-row';
    row.innerHTML = `
      <input type="text" class="ch-edit-name" value="${escapeHtml(ch.name)}" placeholder="Tên kênh (VD: VTV1)" />
      <input type="text" class="ch-edit-num" value="${escapeHtml(ch.number)}" inputmode="numeric" placeholder="Số" />
      <button type="button" class="btn-danger-sm" title="Xóa">×</button>
    `;
    row.querySelector('.btn-danger-sm').addEventListener('click', () => {
      row.remove();
    });
    elChannelEditorList.appendChild(row);
  });
}

function openSettings() {
  elCfgDeviceName.value = config.deviceName;
  elCfgRoomId.value = config.roomId;
  elCfgPin.value = config.pin;
  elCfgBrokerPreset.value = config.brokerPreset || 'emqx-public';
  elCfgBrokerUrl.value = config.brokerUrl;
  elCfgUsername.value = config.username || '';
  elCfgPassword.value = config.password || '';
  syncBrokerPresetUi();
  renderChannelEditor(config.channels);
  elModal.classList.add('open');
}

function closeSettings() {
  elModal.classList.remove('open');
}

function copyShareLink() {
  const encoded = encodeShareConfig(config);
  const url = `${window.location.origin}${window.location.pathname}#cfg=${encoded}`;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(url)
      .then(() => showToast('Đã sao chép link chia sẻ cấu hình!'))
      .catch(() => prompt('Sao chép link này gửi cho người nhà:', url));
  } else {
    prompt('Sao chép link này gửi cho người nhà:', url);
  }
}

function bindSettings() {
  initBrokerPresets();

  document.getElementById('btnOpenSettings').addEventListener('click', openSettings);
  document.getElementById('btnCloseSettings').addEventListener('click', closeSettings);
  document.getElementById('btnCancelSettings').addEventListener('click', closeSettings);
  document.getElementById('btnShareQuick').addEventListener('click', copyShareLink);
  document.getElementById('btnCopyShareLink').addEventListener('click', copyShareLink);

  elModal.addEventListener('click', (e) => {
    if (e.target === elModal) closeSettings();
  });

  elCfgBrokerPreset.addEventListener('change', syncBrokerPresetUi);

  document.getElementById('btnGenRoom').addEventListener('click', () => {
    elCfgRoomId.value = generateRoomId();
  });

  document.getElementById('btnGenPin').addEventListener('click', () => {
    elCfgPin.value = generatePin();
  });

  document.getElementById('btnAddChannel').addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'channel-editor-row';
    row.innerHTML = `
      <input type="text" class="ch-edit-name" placeholder="Tên kênh (VD: VTV6)" />
      <input type="text" class="ch-edit-num" inputmode="numeric" placeholder="Số" />
      <button type="button" class="btn-danger-sm" title="Xóa">×</button>
    `;
    row.querySelector('.btn-danger-sm').addEventListener('click', () => row.remove());
    elChannelEditorList.appendChild(row);
  });

  document.getElementById('btnSaveSettings').addEventListener('click', () => {
    const presetId = elCfgBrokerPreset.value;
    const preset = BROKER_PRESETS.find((p) => p.id === presetId);
    const brokerUrl =
      presetId === 'custom' ? elCfgBrokerUrl.value.trim() : preset?.url || BROKER_PRESETS[0].url;

    if (!brokerUrl.startsWith('ws://') && !brokerUrl.startsWith('wss://')) {
      showToast('URL Broker phải bắt đầu bằng wss:// hoặc ws://');
      return;
    }

    const editedChannels = [];
    elChannelEditorList.querySelectorAll('.channel-editor-row').forEach((row) => {
      const name = row.querySelector('.ch-edit-name').value.trim();
      const number = row.querySelector('.ch-edit-num').value.trim();
      if (name && number) editedChannels.push({ name, number });
    });

    config = {
      ...config,
      deviceName: elCfgDeviceName.value.trim() || 'Box Viettel TV360',
      roomId: sanitizeRoomId(elCfgRoomId.value),
      pin: elCfgPin.value.trim(),
      brokerPreset: presetId,
      brokerUrl,
      username: presetId === 'custom' ? elCfgUsername.value.trim() : '',
      password: presetId === 'custom' ? elCfgPassword.value : '',
      channels: editedChannels.length ? editedChannels : config.channels,
    };

    saveConfig(config);
    renderFavChannels();
    closeSettings();
    connectMqtt();
    showToast('Đã lưu cài đặt & kết nối lại MQTT!');
  });

  elBtnPingBox.addEventListener('click', () => {
    vibrate(14);
    elBtnPingBox.textContent = '...';
    sendCommand({ type: 'PING' }, 'Ping đo độ trễ');
  });

  document.getElementById('btnClearLogs').addEventListener('click', () => {
    elLogBox.innerHTML = '';
  });
}

// Khởi chạy ứng dụng
renderQuickApps();
renderFavChannels();
bindRemoteButtons();
bindNumpad();
bindTabs();
bindTextInput();
bindSettings();
connectMqtt();
