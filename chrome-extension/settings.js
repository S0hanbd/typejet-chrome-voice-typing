/* Shared defaults and helpers for the extension pages and service worker. */
const WHISPER_DEFAULTS = Object.freeze({
  backendUrl: 'http://127.0.0.1:8765',
  backendScriptPath: 'scripts\\run_backend.bat',
  maxSeconds: 30,
  silenceSeconds: 5,
});

function normalizeBackendUrl(value) {
  const url = String(value || '').trim().replace(/\/+$/, '');
  return url || WHISPER_DEFAULTS.backendUrl;
}

function normalizePrefs(stored) {
  const prefs = {
    ...WHISPER_DEFAULTS,
    ...stored,
    backendUrl: normalizeBackendUrl(stored.backendUrl),
  };
  const seconds = Number(prefs.maxSeconds);
  prefs.maxSeconds = Number.isFinite(seconds) ? Math.min(300, Math.max(5, Math.round(seconds))) : 30;
  const silence = Number(prefs.silenceSeconds);
  prefs.silenceSeconds = Number.isFinite(silence)
    ? Math.min(60, Math.max(1, Math.round(silence)))
    : WHISPER_DEFAULTS.silenceSeconds;
  return prefs;
}

/** The earlier build defaulted to 120 s; move untouched installs to 30 s. */
function migrateLegacyLimit(stored) {
  if (stored.__limitV2) return;
  if (stored.maxSeconds === undefined || Number(stored.maxSeconds) === 120) {
    chrome.storage.sync.set({ maxSeconds: WHISPER_DEFAULTS.maxSeconds, __limitV2: true });
  } else {
    chrome.storage.sync.set({ __limitV2: true });
  }
}

function isLoopback(address) {
  try {
    const parsed = new URL(address);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '[::1]' ||
      /^127(?:\.\d+){3}$/.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function whisperClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

function shortcutKeycaps(shortcut) {
  const text = String(shortcut || '').trim();
  if (!text) return '<span class="keys">Not assigned</span>';
  const names = {
    ctrl: 'Ctrl', control: 'Ctrl', command: 'Command', cmd: 'Command',
    shift: 'Shift', alt: 'Alt', option: 'Alt', meta: 'Win',
  };
  const parts = text.split('+').map((part) => {
    const key = part.trim().toLowerCase();
    return names[key] || part.trim();
  });
  return '<span class="keys" aria-label="' + parts.join(' plus ') + '">' +
    parts.map((part) => '<kbd>' + part + '</kbd>').join('') + '</span>';
}
