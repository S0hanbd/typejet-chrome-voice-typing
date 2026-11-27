importScripts('settings.js');

const OFFSCREEN_DOCUMENT = 'offscreen.html';
const OFFSCREEN_URL = chrome.runtime.getURL(OFFSCREEN_DOCUMENT);
const TRANSCRIPTION_ALARM = 'transcription-timeout';
const BADGE = {
  recording: '#DC2626',
  busy: '#0D9488',
  error: '#DC2626',
};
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

let queue = Promise.resolve();

/** Serialise state changes so two shortcuts cannot start two recordings. */
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function getState() {
  return chrome.storage.session.get(STATE_DEFAULTS);
}

async function getSettings() {
  const stored = await chrome.storage.sync.get(WHISPER_DEFAULTS);
  migrateLegacyLimit(stored);
  return normalizePrefs(stored);
}

async function setBadge(text, color) {
  await chrome.action.setBadgeBackgroundColor({ color: color || BADGE.busy });
  await chrome.action.setBadgeText({ text: text || '' });
}

async function notify(title, message) {
  try {
    await chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title,
      message,
      priority: 0,
      silent: true,
    });
  } catch {
    // Notifications are a nicety; never fail a transcription over one.
  }
}

async function hasOffscreenDocument() {
  if (!chrome.runtime.getContexts) return false;
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [OFFSCREEN_URL],
  });
  return contexts.length > 0;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_DOCUMENT,
      reasons: ['USER_MEDIA'],
      justification: 'Record microphone audio for local TypeJet transcription.',
    });
  } catch (error) {
    if (!String(error?.message || error).includes('single offscreen')) throw error;
  }
}

async function closeOffscreenDocument() {
  try {
    if (await hasOffscreenDocument()) await chrome.offscreen.closeDocument();
  } catch {
    // Already gone is fine.
  }
}

function sendToOffscreen(message) {
  return chrome.runtime.sendMessage({ target: 'offscreen', ...message });
}

async function armTranscriptionTimeout() {
  await chrome.alarms.create(TRANSCRIPTION_ALARM, { delayInMinutes: 11 });
}

async function clearTranscriptionTimeout() {
  await chrome.alarms.clear(TRANSCRIPTION_ALARM);
}

async function startRecording() {
  const state = await getState();
  if (state.recording) return { ok: true, recording: true };
  if (state.transcribing) {
    return { ok: false, error: 'Still transcribing the previous recording.' };
  }

  const settings = await getSettings();
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  await ensureOffscreenDocument();

  let response;
  try {
    response = await sendToOffscreen({ type: 'start', settings });
    if (!response?.ok) throw new Error(response?.error || 'Could not start recording.');
  } catch (error) {
    const detail = String(error?.message || error);
    await closeOffscreenDocument();
    await chrome.storage.session.set({ lastError: detail });
    await setBadge('!', BADGE.error);
    await notify('Voice typing failed', detail);
    throw new Error(detail);
  }

  await chrome.storage.session.set({
    recording: true,
    transcribing: false,
    startedAt: Date.now(),
    limitSeconds: settings.maxSeconds,
    tabId: tab?.id ?? null,
    lastError: '',
    lastInserted: null,
    lastEmpty: false,
    levels: [],
  });
  await setBadge('REC', BADGE.recording);
  return { ok: true, recording: true };
}

async function stopRecording() {
  const state = await getState();
  if (!state.recording) return { ok: false, error: 'Not recording.' };

  await chrome.storage.session.set({
    recording: false,
    transcribing: true,
    startedAt: null,
  });
  await setBadge('...', BADGE.busy);
  await armTranscriptionTimeout();

  try {
    const response = await sendToOffscreen({ type: 'stop' });
    if (!response?.ok) throw new Error(response?.error || 'Could not stop the recorder.');
    return { ok: true, transcribing: true };
  } catch (error) {
    const detail = String(error?.message || error);
    await clearTranscriptionTimeout();
    await chrome.storage.session.set({
      recording: false,
      transcribing: false,
      lastError: detail,
    });
    await setBadge('!', BADGE.error);
    await closeOffscreenDocument();
    return { ok: false, error: detail };
  }
}

async function toggleRecording() {
  const state = await getState();
  if (state.recording) return stopRecording();
  return startRecording();
}

async function handleOffscreenMessage(message) {
  if (message.type === 'auto-stop') {
    const state = await getState();
    if (!state.recording) return { ok: true };
    await chrome.storage.session.set({
      recording: false,
      transcribing: true,
      startedAt: null,
    });
    await setBadge('...', BADGE.busy);
    await armTranscriptionTimeout();
    return { ok: true };
  }

  const state = await getState();
  await clearTranscriptionTimeout();
  await chrome.storage.session.set({
    recording: false,
    transcribing: false,
    startedAt: null,
    levels: [],
  });

  try {
    if (message.error) throw new Error(message.error);

    const text = String(message.text || '').trim();
    if (!text) {
      await chrome.storage.session.set({ lastEmpty: true, lastInserted: null });
      await setBadge('', BADGE.busy);
      await notify('No speech detected', 'Try again and speak a little closer to the microphone.');
      return { ok: true, empty: true };
    }

    await chrome.storage.session.set({
      lastTranscript: text,
      lastLanguage: message.language || '',
      lastError: '',
      lastEmpty: false,
    });

    const inserted = await insertText(text, state.tabId);
    await chrome.storage.session.set({ lastInserted: Boolean(inserted.ok) });
    if (inserted.ok) {
      await setBadge('OK', BADGE.busy);
      setTimeout(() => setBadge('', BADGE.busy).catch(() => {}), 1800);
    } else {
      await setBadge('!', BADGE.error);
      await notify(
        'Transcript ready',
        'This page cannot accept text. Open the extension popup to copy the transcript.',
      );
    }
    return { ok: true, inserted: inserted.ok };
  } catch (error) {
    const detail = String(error?.message || error);
    await chrome.storage.session.set({ lastError: detail });
    await setBadge('!', BADGE.error);
    await notify('Voice typing failed', detail);
    return { ok: false, error: detail };
  } finally {
    await closeOffscreenDocument();
  }
}

async function insertText(text, preferredTabId) {
  let tabId = preferredTabId;
  if (!tabId) {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    tabId = tab?.id;
  }
  if (!tabId) return { ok: false, reason: 'no-tab' };

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: insertAtCursor,
      args: [text],
    });
    const result = results?.[0]?.result;
    if (result?.ok) return { ok: true };
    return { ok: false, reason: result?.reason || 'not-editable' };
  } catch (error) {
    return { ok: false, reason: 'blocked', error: String(error?.message || error) };
  }
}

/** Runs inside the page. Must be self-contained. */
function insertAtCursor(text) {
  function activeElementDeep() {
    let element = document.activeElement;
    while (element?.shadowRoot?.activeElement) {
      element = element.shadowRoot.activeElement;
    }
    return element;
  }

  const element = activeElementDeep();
  if (!element) return { ok: false, reason: 'not-editable' };

  const tag = element.tagName;
  const type = String(element.type || '').toLowerCase();
  const isTextField =
    tag === 'TEXTAREA' ||
    (tag === 'INPUT' && ['text', 'search', 'url', 'tel', 'email', 'number'].includes(type));
  const isEditable = element.isContentEditable || isTextField;
  if (!isEditable || element.disabled || element.readOnly) {
    return { ok: false, reason: 'not-editable' };
  }

  element.focus({ preventScroll: true });

  if (element.isContentEditable) {
    const selection = window.getSelection();
    if (
      !selection ||
      selection.rangeCount === 0 ||
      !element.contains(selection.anchorNode)
    ) {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }

  try {
    if (document.execCommand('insertText', false, text)) return { ok: true };
  } catch {
    // Fall through to manual insertion.
  }

  if (isTextField) {
    const start = element.selectionStart ?? element.value.length;
    const end = element.selectionEnd ?? start;
    element.setRangeText(text, start, end, 'end');
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true };
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return { ok: false, reason: 'no-caret' };
  const range = selection.getRangeAt(0);
  range.deleteContents();
  range.insertNode(document.createTextNode(text));
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
  element.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }),
  );
  return { ok: true };
}

async function reconcileState() {
  const state = await getState();

  if (state.recording) {
    if (!(await hasOffscreenDocument())) {
      await chrome.storage.session.set({
        recording: false,
        transcribing: false,
        startedAt: null,
        lastError: 'Recording was interrupted. Try again.',
      });
      await setBadge('!', BADGE.error);
      return;
    }
    await setBadge('REC', BADGE.recording);
    return;
  }

  if (state.transcribing) {
    if (!(await hasOffscreenDocument())) {
      await clearTranscriptionTimeout();
      await chrome.storage.session.set({
        recording: false,
        transcribing: false,
        startedAt: null,
        lastError: 'Transcription was interrupted. Try again.',
      });
      await setBadge('!', BADGE.error);
      return;
    }
    await setBadge('...', BADGE.busy);
    return;
  }

  await clearTranscriptionTimeout();
  await setBadge('', BADGE.busy);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;
  if (message.target === 'offscreen') return undefined;

  if (message.type === 'level') {
    enqueue(async () => {
      const current = await getState();
      if (!current.recording) return;
      const value = Math.max(0, Math.min(1, Number(message.value) || 0));
      const levels = (current.levels || []).concat(value).slice(-48);
      await chrome.storage.session.set({ levels });
    }).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === 'transcript-result' || message.type === 'auto-stop') {
    enqueue(() => handleOffscreenMessage(message)).then(sendResponse, (error) =>
      sendResponse({ ok: false, error: String(error?.message || error) }),
    );
    return true;
  }

  if (message.type === 'toggle') {
    enqueue(toggleRecording).then(sendResponse, (error) =>
      sendResponse({ ok: false, error: String(error?.message || error) }),
    );
    return true;
  }

  if (message.type === 'status') {
    getState().then(sendResponse, (error) =>
      sendResponse({ ok: false, error: String(error?.message || error) }),
    );
    return true;
  }

  return undefined;
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-recording') enqueue(toggleRecording).catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== TRANSCRIPTION_ALARM) return;
  enqueue(async () => {
    const state = await getState();
    if (!state.transcribing) return;
    await chrome.storage.session.set({
      recording: false,
      transcribing: false,
      startedAt: null,
      lastError: 'Transcription timed out.',
    });
    await setBadge('!', BADGE.error);
    await closeOffscreenDocument();
    await notify(
      'Voice typing timed out',
      'The local service did not answer. Check that the backend is running.',
    );
  }).catch(() => {});
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.storage.sync.set(WHISPER_DEFAULTS);
  enqueue(reconcileState).catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  enqueue(reconcileState).catch(() => {});
});
