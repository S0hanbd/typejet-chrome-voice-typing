/* Hidden document that owns the microphone stream and the upload. */
const MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];
const MAX_TRANSCRIPTION_MS = 600000;
const SILENCE_RMS_FLOOR = 0.008;
let silenceTimeoutMs = 5000;

let recorder = null;
let stream = null;
let chunks = [];
let settings = null;
let startedAt = 0;
let autoStopTimer = null;
let session = null;
let sessionCounter = 0;

let audioContext = null;
let analyser = null;
let rmsTimer = null;
let lastSpeechAt = 0;
let speechSeen = false;
let loudFrames = 0;
let noiseFloor = 0.004;
let levelTick = 0;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== 'offscreen') return undefined;

  if (message.type === 'start') {
    start(message.settings).then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: friendlyError(error) }),
    );
    return true;
  }

  if (message.type === 'stop') {
    const wasRecording = Boolean(recorder && recorder.state !== 'inactive');
    stop();
    sendResponse({ ok: true, wasRecording });
    return undefined;
  }

  if (message.type === 'ping') {
    sendResponse({ ok: true, recording: Boolean(recorder && recorder.state === 'recording') });
    return undefined;
  }

  return undefined;
});

async function start(config) {
  if (session && !session.finished) throw new Error('A recording is already in progress.');

  settings = { ...config };
  const configuredSilence = Number(settings.silenceSeconds);
  silenceTimeoutMs = Number.isFinite(configuredSilence)
    ? Math.min(60, Math.max(1, configuredSilence)) * 1000
    : 5000;
  chunks = [];
  startedAt = Date.now();

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined,
    );

    const current = { id: ++sessionCounter, finished: false, reported: false };
    session = current;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      finalize(current).catch((error) => reportResult(current, { error: friendlyError(error) }));
    };
    recorder.onerror = (event) => {
      reportResult(current, {
        error: friendlyError(event.error || new Error('The microphone recorder failed.')),
      });
    };

    recorder.start(250);
    startSilenceMonitor();

    const seconds = Math.min(Math.max(Number(settings.maxSeconds) || 30, 5), 300);
    autoStopTimer = setTimeout(() => {
      stop();
      chrome.runtime
        .sendMessage({ target: 'background', type: 'auto-stop' })
        .catch(() => {});
    }, seconds * 1000);
  } catch (error) {
    stopStream();
    recorder = null;
    session = null;
    throw error;
  }
}

function stop() {
  clearAutoStop();
  clearSilenceMonitor();
  if (!recorder || recorder.state === 'inactive') return;
  try {
    recorder.stop();
  } catch (error) {
    if (session) reportResult(session, { error: friendlyError(error) });
  }
}

async function finalize(current) {
  if (current !== session || current.reported) return;

  clearAutoStop();
  const mimeType = recorder?.mimeType || 'audio/webm';
  const blob = new Blob(chunks, { type: mimeType });
  const duration = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

  stopStream();
  recorder = null;
  chunks = [];

  if (blob.size === 0) {
    await reportResult(current, {
      error: 'No audio was captured. Check the microphone and try again.',
    });
    return;
  }

  const form = new FormData();
  form.append('file', blob, `recording.${extensionFor(mimeType)}`);
  form.append('language', 'en');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MAX_TRANSCRIPTION_MS);

  try {
    const response = await fetch(`${normalizeBackendUrl(settings.backendUrl)}/transcribe`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail =
        typeof data.detail === 'string'
          ? data.detail
          : `The local service returned HTTP ${response.status}.`;
      throw new Error(detail);
    }
    await reportResult(current, {
      text: data.text || '',
      language: data.language || '',
      duration,
    });
  } catch (error) {
    await reportResult(current, { error: friendlyError(error) });
  } finally {
    clearTimeout(timer);
  }
}

async function reportResult(current, payload) {
  if (current.reported) return;
  current.reported = true;
  current.finished = true;
  stopStream();
  clearAutoStop();

  try {
    await chrome.runtime.sendMessage({
      target: 'background',
      type: 'transcript-result',
      ...payload,
    });
  } catch {
    // The service worker normally wakes for this message. If the whole
    // extension is shutting down there is nowhere left to deliver it.
  }
}

function stopStream() {
  clearSilenceMonitor();
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
  stream = null;
}

function startSilenceMonitor() {
  try {
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    audioContext.resume().catch(() => {});

    lastSpeechAt = Date.now();
    speechSeen = false;
    loudFrames = 0;
    noiseFloor = 0.004;
    rmsTimer = setInterval(checkSilence, 100);
  } catch {
    // Web Audio unavailable: the maximum-duration timer still works.
    clearSilenceMonitor();
  }
}

function checkSilence() {
  if (!analyser || !recorder || recorder.state !== 'recording') return;
  if (audioContext?.state === 'suspended') audioContext.resume().catch(() => {});
  if (audioContext?.state !== 'running') return;

  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);

  let sum = 0;
  for (const value of data) sum += value * value;
  const rms = Math.sqrt(sum / data.length);

  levelTick += 1;
  if (levelTick % 2 === 0) {
    chrome.runtime
      .sendMessage({
        target: 'background',
        type: 'level',
        value: Math.min(1, rms / 0.18),
      })
      .catch(() => {});
  }

  if (rms < noiseFloor * 2) {
    noiseFloor = noiseFloor * 0.98 + rms * 0.02;
  }
  const threshold = Math.max(SILENCE_RMS_FLOOR, noiseFloor * 3);

  if (rms > threshold) {
    loudFrames += 1;
    if (loudFrames >= 2) {
      speechSeen = true;
      lastSpeechAt = Date.now();
    }
  } else {
    loudFrames = 0;
  }

  if (speechSeen && Date.now() - lastSpeechAt > silenceTimeoutMs) {
    stop();
    chrome.runtime
      .sendMessage({ target: 'background', type: 'auto-stop' })
      .catch(() => {});
  }
}

function clearSilenceMonitor() {
  if (rmsTimer) {
    clearInterval(rmsTimer);
    rmsTimer = null;
  }
  analyser = null;
  speechSeen = false;
  loudFrames = 0;
  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = null;
  }
}

function clearAutoStop() {
  if (autoStopTimer) {
    clearTimeout(autoStopTimer);
    autoStopTimer = null;
  }
}

function extensionFor(mimeType) {
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4')) return 'm4a';
  return 'webm';
}

function friendlyError(error) {
  if (error?.name === 'AbortError') {
    return 'The local service took too long to transcribe. Try a shorter recording.';
  }
  if (error?.name === 'NotAllowedError') {
    return 'Microphone access is blocked. Open the extension settings and click Test microphone to grant it.';
  }
  if (error?.name === 'NotFoundError') {
    return 'No microphone was found. Connect one and try again.';
  }

  const message = String(error?.message || error);
  if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
    return 'Cannot reach the local TypeJet service. Start it with scripts\\run_backend.bat.';
  }
  return message;
}
