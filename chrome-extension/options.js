'use strict';

const el = (id) => document.getElementById(id);
const icon = (name, small = false) =>
  '<svg aria-hidden="true" class="ico' + (small ? ' sm' : '') + '"><use href="#i-' + name + '"></use></svg>';
const SCRIPT_LABEL = 'scripts\\run_backend.bat';

let prefs = { ...WHISPER_DEFAULTS };
let online = false;
let health = null;
let testing = false;
let retryMessage = '';
let micState = 'unknown';
let shortcutText = '';

const connPanel = el('conn');

function say(message) {
  el('announce').textContent = message;
}

function pathLine() {
  return '<div class="pathline"><code>' + SCRIPT_LABEL + '</code>' +
    '<button type="button" class="quietbtn" data-copy="path" aria-label="Copy script path">' +
    icon('copy') + '<span>Copy</span></button></div>';
}

function renderConnection() {
  const active = connPanel.contains(document.activeElement);
  const local = isLoopback(prefs.backendUrl);
  const editedUrl = el('url').value.trim() !== prefs.backendUrl;
  const heading = online ? 'Service connected' : 'Service offline';
  const glyph = online ? '<span class="dot"></span>' : icon('unplug', true);
  const recovery = online
    ? (local ? 'Audio is processed on this device.' : 'Audio is sent to the configured service.')
    : (local
      ? 'Run this file from your TypeJet project folder.'
      : 'Check the service at the saved address.');

  connPanel.innerHTML =
    '<div class="connectiontop"><span class="name ' + (online ? 'good' : 'warn') + '">' +
    glyph + heading + '</span>' +
    '<button type="button" class="quietbtn" data-action="test"' +
    (testing || editedUrl ? ' disabled' : '') + '>' + icon('refresh', true) +
    (testing ? 'Checking…' : 'Test connection') + '</button></div>' +
    '<div class="recovery">' + recovery + '</div>' +
    (!online && local ? pathLine() : '') +
    '<p class="retry-note" id="retrySettings"></p>';

  el('retrySettings').textContent = retryMessage;
  if (active) connPanel.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });

  const typed = el('url').value.trim();
  let hint = isLoopback(typed)
    ? 'Loopback address. Audio stays on this device.'
    : 'Audio is sent to the computer at this address.';
  if (typed !== prefs.backendUrl) hint += ' Save to test the new address.';
  el('addrHint').textContent = hint;
}

function renderMic() {
  const labels = {
    unknown: 'Access hasn’t been checked.',
    granted: 'Access allowed.',
    blocked: 'Access blocked in Chrome.',
    testing: 'Testing microphone…',
  };
  el('micInfo').textContent = labels[micState] || labels.unknown;
  el('testMic').disabled = micState === 'testing';
}

function renderShortcut() {
  el('shortcutKeys').innerHTML = shortcutKeycaps(shortcutText);
}

function renderModel() {
  el('modelName').textContent = health?.model || 'tiny.en';
  el('modelDevice').textContent = String(health?.device || 'CPU').toUpperCase();
  el('modelSub').textContent = 'English only';
}

function updateDirty() {
  const dirty = el('url').value.trim() !== prefs.backendUrl ||
    String(el('limit').value) !== String(prefs.maxSeconds) ||
    String(el('silence').value) !== String(prefs.silenceSeconds);
  el('save').disabled = !dirty;
  el('saveInfo').textContent = dirty ? 'Unsaved changes' : 'All changes saved';
  el('saveInfo').previousElementSibling.style.display = dirty ? 'none' : '';
  renderConnection();
}

async function checkConnection() {
  testing = true;
  retryMessage = '';
  renderConnection();
  say('Checking connection.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(prefs.backendUrl + '/health', {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    health = await response.json();
    online = true;
    retryMessage = '';
    say('Connection verified.');
  } catch {
    health = null;
    online = false;
    retryMessage = isLoopback(prefs.backendUrl)
      ? 'No answer. Run scripts\\run_backend.bat and test again.'
      : 'No answer. Check the service address.';
  } finally {
    clearTimeout(timeout);
    testing = false;
    renderConnection();
    renderModel();
    say(retryMessage);
  }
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
    el('guideExtra').hidden = true;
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

function showGuide(title, text, extraLabel) {
  el('dialogTitle').textContent = title;
  el('dialogText').textContent = text;
  el('guideExtra').hidden = !extraLabel;
  if (extraLabel) el('guideExtra').textContent = extraLabel;
  el('guide').showModal();
  el('closeGuide').focus();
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
        micState = status.state === 'denied' ? 'blocked'
          : status.state === 'granted' ? 'granted' : 'unknown';
        resolve();
      }, resolve);
    } catch {
      resolve();
    }
  });
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.copy === 'path') {
    await copyValue(SCRIPT_LABEL, button);
    return;
  }
  if (button.dataset.action === 'test') await checkConnection();
});

el('prefs').addEventListener('submit', async (event) => {
  event.preventDefault();
  let firstError = null;

  const urlValue = el('url').value.trim();
  let parsed;
  try {
    parsed = new URL(urlValue);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) throw new Error();
  } catch {
    el('addressDetails').open = true;
    el('addrError').textContent = 'Enter a complete service URL starting with http:// or https://.';
    el('url').setAttribute('aria-invalid', 'true');
    firstError = firstError || el('url');
  }

  const rawLimit = String(el('limit').value).trim();
  const limit = Number(rawLimit);
  if (!rawLimit || !Number.isSafeInteger(limit) || limit < 5 || limit > 300) {
    el('limitError').textContent = 'Enter a whole number of seconds between 5 and 300.';
    el('limit').setAttribute('aria-invalid', 'true');
    firstError = firstError || el('limit');
  }

  if (firstError) {
    firstError.focus();
    return;
  }

  const rawSilence = String(el('silence').value).trim();
  const silence = Number(rawSilence);
  if (!rawSilence || !Number.isSafeInteger(silence) || silence < 1 || silence > 60) {
    el('silenceError').textContent = 'Enter a whole number of seconds between 1 and 60.';
    el('silence').setAttribute('aria-invalid', 'true');
    firstError = firstError || el('silence');
  }

  if (firstError) {
    firstError.focus();
    return;
  }

  const addressChanged = prefs.backendUrl !== urlValue;
  prefs = { ...prefs, backendUrl: urlValue, maxSeconds: limit, silenceSeconds: silence };
  await chrome.storage.sync.set({
    backendUrl: prefs.backendUrl,
    maxSeconds: prefs.maxSeconds,
    silenceSeconds: prefs.silenceSeconds,
  });
  el('url').value = prefs.backendUrl;
  el('limit').value = String(prefs.maxSeconds);
  el('silence').value = String(prefs.silenceSeconds);
  el('url').removeAttribute('aria-invalid');
  el('limit').removeAttribute('aria-invalid');
  el('silence').removeAttribute('aria-invalid');
  el('addrError').textContent = '';
  el('limitError').textContent = '';
  el('silenceError').textContent = '';
  updateDirty();
  say('Settings saved.');
  if (addressChanged) {
    online = false;
    health = null;
    renderConnection();
    await checkConnection();
  }
});

for (const [field, error] of [
  ['url', 'addrError'],
  ['limit', 'limitError'],
  ['silence', 'silenceError'],
]) {
  el(field).addEventListener('input', () => {
    el(error).textContent = '';
    el(field).removeAttribute('aria-invalid');
    updateDirty();
  });
}

el('testMic').addEventListener('click', async () => {
  micState = 'testing';
  renderMic();
  say('Testing microphone.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    micState = 'granted';
    say('Microphone access allowed.');
  } catch (error) {
    micState = 'blocked';
    const name = error?.name || '';
    const detail = name === 'NotFoundError'
      ? 'No microphone was found. Connect one and try again.'
      : 'Allow microphone access for TypeJet Voice Typing in Chrome, then test again.';
    showGuide(
      name === 'NotFoundError' ? 'No microphone found' : 'Allow microphone access',
      detail,
      name === 'NotFoundError' ? '' : 'Open Chrome settings',
    );
    say(el('micInfo').textContent);
  } finally {
    renderMic();
  }
});

el('guideExtra').addEventListener('click', async () => {
  try {
    await chrome.tabs.create({ url: 'chrome://settings/content/microphone' });
  } catch {
    el('guideExtra').hidden = true;
  }
});

el('shortcut').addEventListener('click', async () => {
  try {
    await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  } catch {
    showGuide('Change the keyboard shortcut', 'Open chrome://extensions/shortcuts and choose a new shortcut for dictation.');
  }
});

el('closeGuide').addEventListener('click', () => el('guide').close());
el('guide').setAttribute('aria-labelledby', 'dialogTitle');

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync' || !changes.backendUrl && !changes.maxSeconds && !changes.silenceSeconds) return;
  chrome.storage.sync.get(WHISPER_DEFAULTS).then((stored) => {
    prefs = normalizePrefs(stored);
    el('url').value = prefs.backendUrl;
    el('limit').value = String(prefs.maxSeconds);
    el('silence').value = String(prefs.silenceSeconds);
    updateDirty();
  });
});

async function init() {
  const stored = await chrome.storage.sync.get(WHISPER_DEFAULTS);
  migrateLegacyLimit(stored);
  prefs = normalizePrefs(stored);
  el('url').value = prefs.backendUrl;
  el('limit').value = String(prefs.maxSeconds);
  el('silence').value = String(prefs.silenceSeconds);
  await Promise.all([loadShortcut(), loadMicPermission()]);
  renderShortcut();
  renderMic();
  renderModel();
  updateDirty();
  await checkConnection();

  const flag = await chrome.storage.session.get({ focusMic: false });
  if (flag.focusMic) {
    await chrome.storage.session.set({ focusMic: false });
    el('testMic').focus({ preventScroll: true });
  }
}

init().catch((error) => {
  el('saveInfo').textContent = String(error?.message || error);
});
