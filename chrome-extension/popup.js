'use strict';

const el = (id) => document.getElementById(id);
const icon = (name, small = false) =>
  '<svg aria-hidden="true" class="ico' + (small ? ' sm' : '') + '"><use href="#i-' + name + '"></use></svg>';

const SCRIPT_LABEL = 'scripts\\run_backend.bat';
const EMPTY_TRANSCRIPT = 'Your next transcript will appear here.';
const STATE_DEFAULTS = {
  recording: false,
  transcribing: false,
  startedAt: null,
  limitSeconds: 30,
  tabId: null,
  lastTranscript: '',
  lastLanguage: '',
  lastError: '',
  lastInserted: null,
  lastEmpty: false,
  levels: [],
};

let settings = { ...WHISPER_DEFAULTS };
let session = { ...STATE_DEFAULTS };
let health = null;
let healthData = null;
let micPermission = 'unknown';
let shortcutText = '';
let selectedField = true;
let retryMessage = '';
let currentMode = '';
let ticker = null;

const consolePanel = el('console');

function say(message) {
  el('announce').textContent = message;
}

function pathLine() {
  return '<div class="pathline"><code>' + SCRIPT_LABEL + '</code>' +
    '<button type="button" class="quietbtn" data-copy="path" aria-label="Copy script path">' +
    icon('copy') + '<span>Copy</span></button></div>';
}

function meterHtml(live) {
  return '<div aria-hidden="true" class="meter' + (live ? ' listening' : '') + '">' +
    Array.from({ length: 48 }, () => '<i></i>').join('') + '</div>';
}

function modeLine(label, style, glyph) {
  return '<div class="mode ' + style + '">' +
    (glyph ? icon(glyph) : '<span class="dot"></span>') + label + '</div>';
}

function actionButton(label, name, content) {
  return '<button type="button" class="act" data-action="' + name + '">' + content + label + '</button>';
}

function shortcutNote() {
  return '<div class="shortcutnote">or press ' + shortcutKeycaps(shortcutText) + '</div>';
}

function determineMode() {
  if (session.recording) return 'recording';
  if (session.transcribing) return 'processing';
  if (micPermission === 'denied') return 'blocked';
  if (health === 'offline' || health === null) return 'offline';
  if (health === 'checking') return 'checking';
  return 'ready';
}

function renderConsole() {
  const focused = consolePanel.contains(document.activeElement)
    ? document.activeElement.dataset.action || document.activeElement.dataset.copy
    : null;
  let html = '';

  if (currentMode === 'offline') {
    const local = isLoopback(settings.backendUrl);
    html = modeLine('Service offline', 'warn', 'unplug') +
      '<h2>' + (local ? 'Start the local service' : 'Reconnect the service') + '</h2>' +
      '<p class="hint">' + (local
        ? 'Run this file from your TypeJet project folder.'
        : 'Check the service at the address in Settings.') + '</p>' +
      (local ? pathLine() : meterHtml(false)) +
      (health === 'checking'
        ? '<button type="button" class="act" disabled>Checking connection…</button>'
        : actionButton('Retry connection', 'retry', icon('refresh'))) +
      '<p class="retry-note" id="retryPopup"></p>';
  } else if (currentMode === 'blocked') {
    html = modeLine('Microphone blocked', 'warn', 'micOff') +
      '<h2>Allow microphone access</h2>' +
      '<p class="hint">Allow TypeJet to use your microphone in Chrome, then test it in Settings.</p>' +
      meterHtml(false) +
      actionButton('Open microphone settings', 'micsettings', icon('gear'));
  } else if (currentMode === 'recording') {
    const limit = whisperClock(session.limitSeconds || settings.maxSeconds);
    html = modeLine('Microphone on', 'live') +
      '<div class="clockrow"><h2>Recording</h2><div class="clock">' +
      '<span id="elapsed">' + whisperClock(0) + '</span> <small>/ ' + limit + '</small></div></div>' +
      '<p class="hint">Stops automatically at ' + limit + '.</p>' +
      meterHtml(true) +
      '<div class="captureaction">' +
      actionButton('Stop recording', 'stop', '<span class="stopper"></span>') + shortcutNote() +
      '</div>';
  } else if (currentMode === 'processing') {
    html = modeLine('Microphone off', '', 'micOff') +
      '<h2>Transcribing…</h2>' +
      '<p class="hint">TypeJet is turning your recording into text.</p>' +
      meterHtml(false) +
      '<button type="button" class="act" disabled>Processing audio</button>';
  } else if (currentMode === 'checking') {
    html = modeLine('Checking service', '') +
      '<h2>Checking connection</h2>' +
      '<p class="hint">Looking for the local service.</p>' +
      meterHtml(false) +
      '<button type="button" class="act" disabled>Checking connection…</button>';
  } else {
    html = modeLine('Service connected', 'good') +
      '<h2>Ready to dictate</h2>' +
      '<p class="hint">' + (selectedField
        ? 'Your text will appear in the selected field.'
        : 'No field selected. You can copy the text here.') + '</p>' +
      meterHtml(false) +
      '<div class="captureaction">' +
      actionButton('Start dictation', 'start', icon('mic')) + shortcutNote() +
      '</div>';
  }

  consolePanel.innerHTML = html;
  const note = el('retryPopup');
  if (note) note.textContent = retryMessage;

  const next = focused
    ? consolePanel.querySelector('[data-action="' + focused + '"],[data-copy="' + focused + '"]')
    : null;
  if (next) next.focus({ preventScroll: true });
  else if (focused) {
    consolePanel.tabIndex = -1;
    consolePanel.focus({ preventScroll: true });
  }
  updateMeter();
  updateClock();
}

function renderTranscript() {
  const text = String(session.lastTranscript || '').trim();
  el('transcript').textContent = text || EMPTY_TRANSCRIPT;
  el('copyText').hidden = !text;
  const language = session.lastLanguage ? String(session.lastLanguage).toUpperCase() : 'English';
  el('metadata').textContent = text ? language + '  ·  ' + Array.from(text).length + ' characters' : '';

  let delivery = '';
  if (session.lastError && currentMode !== 'offline' && currentMode !== 'blocked') {
    delivery = session.lastError;
  } else if (retryMessage && currentMode === 'ready' && !retryMessage.startsWith('Connection verified')) {
    delivery = retryMessage;
  } else if (session.lastEmpty) {
    delivery = 'No speech was detected. Try again.';
  } else if (session.lastInserted === true) {
    delivery = 'Inserted into the selected field.';
  } else if (session.lastInserted === false) {
    delivery = 'Transcript ready to copy. No text field was selected.';
  }
  el('delivery').textContent = delivery;

  const local = isLoopback(settings.backendUrl);
  el('popupPrivacy').textContent = local
    ? 'Audio stays on this device'
    : 'Audio destination · ' + new URL(settings.backendUrl).host;
}

function updateMeter() {
  const bars = consolePanel.querySelectorAll('.meter i');
  if (!bars.length) return;
  const levels = Array.isArray(session.levels) ? session.levels : [];
  bars.forEach((bar, index) => {
    const value = levels.length ? levels[index % levels.length] : 0;
    const height = levels.length ? 2 + Math.min(1, Math.max(0, value)) * 32 : 2;
    bar.style.height = height.toFixed(1) + 'px';
  });
}

function updateClock() {
  const clock = el('elapsed');
  if (!clock || !session.recording || !session.startedAt) return;
  clock.textContent = whisperClock((Date.now() - session.startedAt) / 1000);
}

function render() {
  const nextMode = determineMode();
  if (nextMode !== currentMode) {
    currentMode = nextMode;
    const announcements = {
      recording: 'Recording started.',
      processing: 'Recording stopped. Transcribing.',
      ready: 'Ready for voice typing.',
      offline: 'The local service is offline.',
      blocked: 'Microphone access is blocked.',
      checking: 'Checking the local service.',
    };
    say(announcements[nextMode] || '');
    renderConsole();
  }
  renderTranscript();

  if (session.recording) {
    if (!ticker) ticker = setInterval(updateClock, 250);
  } else if (ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

async function checkBackend() {
  health = 'checking';
  renderConsole();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(settings.backendUrl + '/health', {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    healthData = await response.json();
    health = 'online';
    retryMessage = '';
    say('Connection verified.');
  } catch {
    health = 'offline';
    healthData = null;
    retryMessage = isLoopback(settings.backendUrl)
      ? 'Still offline. Check that the script is running.'
      : 'Still offline. Check the service address.';
  } finally {
    clearTimeout(timeout);
  }
  render();
  renderConsole();
}

async function refreshSession() {
  session = { ...STATE_DEFAULTS, ...(await chrome.storage.session.get(STATE_DEFAULTS)) };
  render();
}

async function refreshSettings() {
  const stored = await chrome.storage.sync.get(WHISPER_DEFAULTS);
  migrateLegacyLimit(stored);
  settings = normalizePrefs(stored);
  await loadShortcut();
  checkBackend();
}

function loadShortcut() {
  return new Promise((resolve) => {
    try {
      chrome.commands.getAll((commands) => {
        const command = commands.find((item) => item.name === 'toggle-recording');
        shortcutText = command ? command.shortcut || '' : '';
        resolve();
      });
    } catch {
      resolve();
    }
  });
}

function loadMicPermission() {
  return new Promise((resolve) => {
    try {
      navigator.permissions.query({ name: 'microphone' }).then((status) => {
        micPermission = status.state === 'denied' ? 'denied'
          : status.state === 'granted' ? 'granted' : 'unknown';
        status.addEventListener('change', () => {
          micPermission = status.state === 'denied' ? 'denied'
            : status.state === 'granted' ? 'granted' : 'unknown';
          render();
        });
        resolve();
      }, resolve);
    } catch {
      resolve();
    }
  });
}

function loadSelectedField() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab || !tab.id) { selectedField = false; resolve(); return; }
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const node = document.activeElement;
          if (!node) return false;
          if (node.isContentEditable) return true;
          const tag = node.tagName;
          const type = String(node.type || '').toLowerCase();
          return tag === 'TEXTAREA' ||
            (tag === 'INPUT' && ['text', 'search', 'url', 'tel', 'email', 'number'].includes(type));
        },
      }, (results) => {
        selectedField = Boolean(results && results[0] && results[0].result);
        resolve();
      });
    });
  });
}

async function copyValue(value, button) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(value);
    copied = true;
  } catch {
    const helper = document.createElement('textarea');
    helper.value = value;
    helper.style.cssText = 'position:fixed;left:-9999px';
    document.body.append(helper);
    helper.select();
    try { copied = document.execCommand('copy'); } catch { /* ignored */ }
    helper.remove();
    button.focus();
  }
  if (!copied) {
    el('dialogTitle').textContent = 'Copy manually';
    el('dialogText').textContent = value;
    el('guide').showModal();
    return;
  }
  const label = button.querySelector('span');
  if (label) {
    label.textContent = 'Copied';
    clearTimeout(button.copyTimer);
    button.copyTimer = setTimeout(() => { label.textContent = 'Copy'; }, 1400);
  }
  say('Copied to clipboard.');
}

async function toggle() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'toggle' });
    if (!response) throw new Error('The extension background did not respond.');
    if (!response.ok && response.error) throw new Error(response.error);
  } catch (error) {
    retryMessage = String(error?.message || error);
    say(retryMessage);
  }
  await refreshSession();
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  if (button.dataset.copy === 'path') {
    await copyValue(SCRIPT_LABEL, button);
    return;
  }

  switch (button.dataset.action) {
    case 'retry':
      await checkBackend();
      break;
    case 'start':
    case 'stop':
      await toggle();
      break;
    case 'micsettings':
      await chrome.storage.session.set({ focusMic: true });
      chrome.runtime.openOptionsPage();
      window.close();
      break;
    default:
      break;
  }
});

el('copyText').addEventListener('click', async () => {
  const text = String(session.lastTranscript || '');
  if (text) await copyValue(text, el('copyText'));
});

el('goSettings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

el('closeGuide').addEventListener('click', () => el('guide').close());

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session') return;
  if (Object.keys(changes).length === 1 && changes.levels) {
    session.levels = changes.levels.newValue || [];
    updateMeter();
    return;
  }
  refreshSession();
});

async function init() {
  const [stored, storedSession] = await Promise.all([
    chrome.storage.sync.get(WHISPER_DEFAULTS),
    chrome.storage.session.get(STATE_DEFAULTS),
  ]);
  migrateLegacyLimit(stored);
  settings = normalizePrefs(stored);
  session = { ...STATE_DEFAULTS, ...storedSession };
  await Promise.all([loadShortcut(), loadMicPermission(), loadSelectedField()]);
  render();
  checkBackend();
}

init();
