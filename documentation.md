# TypeJet — Technical Documentation

This document describes the features, technology, runtime architecture, data flow, UML views, and DFD views of **TypeJet Voice Typing**.

Repository: <https://github.com/S0hanbd/typejet-chrome-voice-typing.git>

---

## 1. Project overview

TypeJet is a fast, private, offline voice typing system for Chrome on Windows. A Manifest V3 extension records the microphone in a hidden offscreen document, sends the recording to a local FastAPI service, transcribes it with `faster-whisper`, and inserts the resulting text into the focused field of the page where recording started.

There is no cloud API, no account, and no subscription. The only network traffic at run time is loopback HTTP between the extension and the local service.

---

## 2. Features

| Feature | Description |
|---|---|
| **Fast English transcription** | `tiny.en` checkpoint, CPU `int8` inference, greedy decoding (`beam_size=1`, `temperature=0`). |
| **Offline after setup** | Model weights are downloaded once; dictation does not require internet. |
| **Global shortcut** | `Ctrl+Shift+Y` starts/stops dictation from any page. Toolbar button also works. |
| **Hidden recorder** | An offscreen document owns `getUserMedia` and `MediaRecorder`; no visible window. |
| **Live popup states** | Offline, checking, ready, recording, transcribing, blocked, completion, and failure. |
| **Session persistence** | Closing/reopening the popup restores the active recording and elapsed time. |
| **Live audio meter** | Driven by real RMS levels from the microphone; quiet baseline when no level data exists. |
| **Automatic submission** | Stops after a configurable silence timeout (default 5 s) or recording limit (default 30 s). |
| **Configurable timing** | Settings expose recording limit (5–300 s) and silence timeout (1–60 s). |
| **Cursor insertion** | Uses `chrome.scripting.executeScript` with `execCommand('insertText')` and fallbacks. |
| **Copy fallback** | If no editable field is available, the transcript remains in the popup with a Copy button. |
| **Service recovery** | Offline popup shows `scripts\run_backend.bat`, Copy, and Retry connection. |
| **Mic permission flow** | Settings includes Test mic, permission states, and a guide to Chrome microphone settings. |
| **Hidden background service** | `pythonw.exe` launcher, optional Startup shortcut, log file at `logs\backend.log`. |
| **Local API** | `/health` and `/transcribe` endpoints with upload validation and temp-file cleanup. |
| **Privacy** | Audio is sent only to `127.0.0.1` or `localhost`. |

---

## 3. Technology stack

| Layer | Technology |
|---|---|
| Browser extension | Chrome Manifest V3, service worker, offscreen document, popup, options page |
| Frontend | HTML, CSS, vanilla JavaScript |
| Design system | Shared tokens in `chrome-extension/ui.css`, Inter font, local SVG icon sprite |
| Audio capture | `navigator.mediaDevices.getUserMedia`, `MediaRecorder`, Web Audio `AnalyserNode` |
| Audio format | Opus in WebM/OGG from `MediaRecorder`; WAV/m4a accepted by backend |
| Voice activity detection | RMS threshold with adaptive noise floor in offscreen document |
| Extension state | `chrome.storage.sync` for preferences, `chrome.storage.session` for live session |
| Extension APIs | `commands`, `offscreen`, `scripting`, `tabs`, `storage`, `alarms`, `notifications`, `action` |
| Backend | FastAPI, Uvicorn, Python 3.11 |
| Speech engine | `faster-whisper==1.2.1`, CTranslate2, `tiny.en`, CPU `int8` |
| Audio decoding | PyAV (via faster-whisper), ffmpeg-compatible validation |
| Packaging/launching | Batch scripts, VBScript hidden launcher, PowerShell autostart installer |
| Documentation/branding | README, hero PNG, Inter license |

Installed runtime dependencies are pinned in `backend/requirements.txt`:

```text
faster-whisper==1.2.1
fastapi==0.165.0
uvicorn[standard]==0.54.0
python-multipart==0.0.34
```

---

## 4. Repository structure

| Path | Purpose |
|---|---|
| `backend/app.py` | FastAPI app with `/health`, `/transcribe`, validation, and temp cleanup |
| `backend/whisper_engine.py` | Lazy model loading and fast English transcription |
| `backend/requirements.txt` | Runtime dependencies |
| `chrome-extension/manifest.json` | MV3 manifest, permissions, commands, popup, options |
| `chrome-extension/background.js` | Service worker: state machine, messaging, badge, alarms, insertion |
| `chrome-extension/offscreen.js` | Microphone capture, VAD, upload, result reporting |
| `chrome-extension/popup.js` | Popup view and status/health rendering |
| `chrome-extension/options.js` | Settings view, validation, mic test, connection test |
| `chrome-extension/settings.js` | Shared defaults and helpers |
| `chrome-extension/ui.css` | Shared design tokens and components |
| `chrome-extension/popup.css` | Popup-specific sizing |
| `chrome-extension/options.css` | Settings-specific sizing |
| `chrome-extension/icons/` | Generated PNG icons |
| `chrome-extension/fonts/` | Bundled Inter font and SIL OFL license |
| `scripts/setup.bat` | Creates venv, installs dependencies, downloads model |
| `scripts/run_backend.bat` | Starts API in a visible terminal |
| `scripts/start_backend.vbs` | Starts API hidden with no console |
| `scripts/start_hidden.pyw` | Hidden Python launcher with logging |
| `scripts/install_autostart.ps1` | Installs/removes hidden Startup shortcut |
| `scripts/make_icons.py` | Regenerates PNG icons |
| `assets/typejet-offline-voice-typing.png` | Hero image used by README |
| `README.md` | User-facing setup and usage guide |

---

## 5. UML — Component diagram

```mermaid
flowchart LR
  U[User] -->|click / Ctrl+Shift+Y| P[Popup UI]
  U --> O[Settings UI]

  P -->|runtime.sendMessage: toggle| SW[Background Service Worker]
  O -->|read/write settings| SYNC[(chrome.storage.sync)]
  P -->|read session| SESS[(chrome.storage.session)]

  SW -->|sendMessage: start / stop| OD[Offscreen Recorder]
  SW -->|chrome.scripting.executeScript| PAGE[Focused web page field]

  OD -->|getUserMedia| MIC[Microphone]
  OD -->|POST /transcribe| API[FastAPI Backend]
  API --> ENGINE[WhisperEngine / faster-whisper]
  ENGINE --> MODEL[tiny.en int8 model]

  SW --> BADGE[Chrome Action badge]
  SW --> ALARM[Chrome Alarms]
  SW --> NOTE[Chrome Notifications]
  SW --> SESS
```

---

## 6. UML — Class / object diagram

```mermaid
classDiagram
  class PopupUI {
    -settings
    -session
    -health
    -micPermission
    -selectedField
    -currentMode
    +init()
    +determineMode()
    +renderConsole()
    +renderTranscript()
    +checkBackend()
    +toggle()
    +copyValue()
  }

  class SettingsUI {
    -prefs
    -online
    -health
    -micState
    -shortcutText
    +renderConnection()
    +renderMic()
    +updateDirty()
    +checkConnection()
    +savePrefs()
  }

  class BackgroundWorker {
    -queue
    -STATE_DEFAULTS
    +enqueue()
    +getState()
    +getSettings()
    +startRecording()
    +stopRecording()
    +toggleRecording()
    +handleOffscreenMessage()
    +insertText()
    +reconcileState()
  }

  class OffscreenRecorder {
    -recorder
    -stream
    -chunks
    -session
    -audioContext
    -analyser
    -silenceTimeoutMs
    +start(config)
    +stop()
    +finalize()
    +reportResult()
    +checkSilence()
  }

  class FastAPIApp {
    +root()
    +health()
    +transcribe()
    -_save_upload()
  }

  class WhisperEngine {
    -model
    -model_name
    -compute_type
    -lock
    +load()
    +transcribe()
  }

  class Transcript {
    +text
    +language
  }

  class SyncPrefs {
    +backendUrl
    +backendScriptPath
    +maxSeconds
    +silenceSeconds
    +__limitV2
  }

  class SessionState {
    +recording
    +transcribing
    +startedAt
    +limitSeconds
    +tabId
    +lastTranscript
    +lastLanguage
    +lastError
    +lastInserted
    +lastEmpty
    +levels
  }

  PopupUI --> BackgroundWorker : toggle / retry
  SettingsUI --> SyncPrefs : read/write
  BackgroundWorker --> SyncPrefs : getSettings()
  BackgroundWorker --> SessionState : read/write
  BackgroundWorker --> OffscreenRecorder : start / stop
  OffscreenRecorder --> FastAPIApp : POST /transcribe
  FastAPIApp --> WhisperEngine : transcribe(path)
  WhisperEngine --> Transcript : returns
```

---

## 7. UML — Sequence diagram: record → transcribe → insert

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant P as Popup UI
  participant SW as Service Worker
  participant SS as storage.session
  participant OD as Offscreen Recorder
  participant MIC as Microphone
  participant API as FastAPI Backend
  participant ENG as WhisperEngine
  participant TAB as Focused Web Page

  U->>P: Click Start / press Ctrl+Shift+Y
  P->>SW: sendMessage({type:'toggle'})
  SW->>SW: enqueue(toggleRecording)
  SW->>SS: getState()
  SW->>SW: getSettings() from storage.sync
  SW->>SW: tabs.query(active tab) -> tabId
  SW->>OD: ensureOffscreenDocument()
  SW->>OD: sendMessage({target:'offscreen',type:'start',settings})
  OD->>MIC: getUserMedia({audio})
  MIC-->>OD: MediaStream
  OD->>OD: new MediaRecorder(stream), start(250ms)
  OD->>OD: startSilenceMonitor()
  OD-->>SW: {ok:true}
  SW->>SS: set({recording:true,startedAt,limitSeconds,tabId,...})
  SW->>SW: setBadge('REC')

  loop every 100ms while recording
    OD->>OD: analyser.getFloatTimeDomainData -> RMS
    OD->>SW: {type:'level',value} every 200ms
    SW->>SS: append value to levels (max 48)
    SS-->>P: storage.onChanged
    P->>P: updateMeter(), updateClock()
  end

  alt manual stop
    U->>P: Click Stop / Ctrl+Shift+Y
    P->>SW: sendMessage({type:'toggle'})
    SW->>SS: set({recording:false,transcribing:true,startedAt:null})
    SW->>SW: setBadge('...'), arm alarm 11min
    SW->>OD: sendMessage({type:'stop'})
  else silence timeout
    OD->>OD: Date.now()-lastSpeechAt > silenceTimeoutMs
    OD->>SW: {type:'auto-stop'}
    SW->>SS: set({recording:false,transcribing:true,startedAt:null})
    SW->>SW: setBadge('...'), arm alarm
  else max recording limit
    OD->>OD: setTimeout(maxSeconds) fires
    OD->>SW: {type:'auto-stop'}
  end

  OD->>OD: recorder.stop()
  OD->>OD: onstop -> finalize(session)
  OD->>OD: Blob(chunks), FormData(file, language='en')
  OD->>API: POST http://127.0.0.1:8765/transcribe

  API->>API: validate suffix, save temp file
  API->>ENG: run_in_threadpool(transcribe(path,'en'))
  ENG->>ENG: faster-whisper tiny.en, int8, beam_size=1, greedy
  ENG-->>API: Transcript(text,language)
  API->>API: delete temp file
  API-->>OD: {text,language,model,device,seconds}

  OD->>SW: {type:'transcript-result',text,language,duration}
  SW->>SS: set({recording:false,transcribing:false,levels:[]})
  SW->>SW: clear alarm

  alt text present
    SW->>SS: set({lastTranscript,lastLanguage,lastError:'',lastEmpty:false})
    SW->>TAB: chrome.scripting.executeScript(insertAtCursor,text)
    TAB-->>SW: {ok:true} or {ok:false,reason}
    SW->>SS: set({lastInserted:boolean})
    SW->>SW: badge OK or !
  else empty or error
    SW->>SS: set({lastEmpty:true}) or {lastError}
    SW->>SW: notify user
  end

  SW->>OD: closeOffscreenDocument()
  SS-->>P: storage.onChanged
  P->>P: renderTranscript(), show delivery message
```

---

## 8. UML — Popup state machine

```mermaid
stateDiagram-v2
  [*] --> Checking
  Checking --> Offline : health fails / null
  Checking --> Ready : health ok
  Checking --> Recording : session.recording true
  Checking --> Processing : session.transcribing true
  Offline --> Recording : user starts or session restored
  Offline --> Ready : retry succeeds
  Ready --> Recording : start
  Recording --> Processing : stop / auto-stop
  Processing --> Ready : result received
  Processing --> Offline : failure
  Ready --> Blocked : mic permission denied
  Blocked --> Ready : permission granted / test mic
```

Mode priority in `popup.js`: `recording` → `transcribing` → mic denied → `offline` → `checking` → `ready`.

---

## 9. UML — Backend transcription flow

```mermaid
flowchart TD
  A[POST /transcribe] --> B{file present?}
  B -- no --> C[422 FastAPI validation]
  B -- yes --> D[_audio_suffix from filename/content-type]
  D --> E[_save_upload to temp file]
  E --> F{size > MAX_UPLOAD_MB?}
  F -- yes --> G[413 + delete temp]
  F -- no --> H{empty?}
  H -- yes --> I[400 + delete temp]
  H -- no --> J[run_in_threadpool engine.transcribe]
  J --> K[WhisperEngine.load if needed]
  K --> L[faster-whisper tiny.en int8 greedy]
  L --> M[Transcript text/language]
  M --> N[delete temp file]
  N --> O[200 JSON response]
```

Decoding options:

```python
language="en"
task="transcribe"
beam_size=1
best_of=1
temperature=0
condition_on_previous_text=False
```

---

## 10. Storage schemas

### `chrome.storage.sync`

| Key | Type | Default | Purpose |
|---|---|---|---|
| `backendUrl` | string | `http://127.0.0.1:8765` | Local API address |
| `backendScriptPath` | string | `scripts\run_backend.bat` | Displayed/copied launcher path |
| `maxSeconds` | number | `30` | Hard recording limit, 5–300 |
| `silenceSeconds` | number | `5` | Silence before auto-submit, 1–60 |
| `__limitV2` | boolean | absent | One-time migration marker |

### `chrome.storage.session`

| Key | Type | Purpose |
|---|---|---|
| `recording` | boolean | Mic currently active |
| `transcribing` | boolean | Upload/transcription pending |
| `startedAt` | epoch ms | Timer origin |
| `limitSeconds` | number | Limit captured when recording started |
| `tabId` | number/null | Tab that initiated recording |
| `lastTranscript` | string | Most recent successful text |
| `lastLanguage` | string | Usually `en` |
| `lastError` | string | Last human-readable error |
| `lastInserted` | boolean/null | Whether insertion was acknowledged |
| `lastEmpty` | boolean | Last result had no speech |
| `levels` | number[] | Last 48 RMS levels, 0–1 |
| `focusMic` | boolean | Options-page focus handoff |

---

## 11. Message contracts

| From | To | `type` | Payload | Response |
|---|---|---|---|---|
| Popup | Service worker | `toggle` | — | `{ok, recording?}` or `{ok:false,error}` |
| Popup | Service worker | `status` | — | session state |
| Service worker | Offscreen | `start` | `{settings}` | `{ok}` or `{ok:false,error}` |
| Service worker | Offscreen | `stop` | — | `{ok, wasRecording}` |
| Offscreen | Service worker | `level` | `{value}` | `{ok:true}` |
| Offscreen | Service worker | `auto-stop` | — | `{ok:true}` |
| Offscreen | Service worker | `transcript-result` | `{text?,language?,duration?,error?}` | `{ok}` |

Messages for the offscreen document include `target:'offscreen'`. Messages from offscreen to the worker include `target:'background'`.

---

## 12. Local API

### `GET /health`

```json
{
  "status": "ok",
  "model": "tiny.en",
  "device": "cpu",
  "precision": "INT8",
  "version": "0.2.0"
}
```

### `POST /transcribe`

Multipart fields:

- `file`: audio blob
- `language`: accepted for compatibility but ignored; always English

Response:

```json
{
  "text": "Today I am testing voice typing on my computer.",
  "language": "en",
  "model": "tiny.en",
  "device": "cpu",
  "seconds": 0.68
}
```

---

## 13. Text insertion detail

`insertAtCursor` runs inside the page via `chrome.scripting.executeScript`.

1. Resolve `document.activeElement`, including shadow roots.
2. Accept `TEXTAREA`, text-like `INPUT`, or `isContentEditable`.
3. Reject disabled, read-only, or non-editable elements.
4. Focus the element.
5. For contenteditable, ensure a caret inside the element.
6. Try `document.execCommand('insertText', false, text)`.
7. Fallback for inputs: `setRangeText(...)` plus an `input` event.
8. Fallback for contenteditable: Range insertion plus an `InputEvent`.
9. Return `{ok:true}` or `{ok:false, reason}`.

Not supported: `chrome://` pages, PDF viewer, iframes, password fields, and non-editable canvases.

---

## 14. DFD — Level 0 context diagram

```mermaid
flowchart LR
  U[User] -->|1. Start/stop command<br/>settings<br/>Copy click| TJ[[TypeJet system<br/>Chrome extension + local API]]
  TJ -->|2. Popup state<br/>last transcript<br/>Copied feedback| U

  MIC[Microphone] -->|3. Audio stream| TJ
  TJ -->|4. Inserted text + input events| WEB[Focused web page field]

  NET[GitHub / Internet<br/>setup only] -->|5. Source code + speech model download| TJ
```

No cloud service is used at run time.

---

## 15. DFD — Level 1 main processes and stores

```mermaid
flowchart TB
  subgraph EXT[External]
    U[User]
    MIC[Microphone]
    WEB[Focused web page field]
    CHROME[Chrome APIs]
  end

  subgraph BROWSER[Chrome extension]
    P1[P1 Popup UI]
    P2[P2 Settings UI]
    P3[P3 Service Worker Controller]
    P4[P4 Offscreen Recorder + VAD]
    P7[P7 Page Inserter]
    D1[(D1 chrome.storage.sync<br/>preferences)]
    D2[(D2 chrome.storage.session<br/>live session)]
    D3[(D3 Audio chunks<br/>in memory)]
    D7[(D7 Clipboard)]
  end

  subgraph LOCAL[Local backend]
    P5[P5 FastAPI /health + /transcribe]
    P6[P6 WhisperEngine<br/>faster-whisper tiny.en]
    P8[P8 Hidden launcher / setup]
    D4[(D4 Temp audio file)]
    D5[(D5 Model cache)]
    D6[(D6 logs/backend.log)]
  end

  U -->|toggle, retry, copy, settings edits| P1
  U -->|URL, limit, silence timeout, mic test| P2

  CHROME -->|command: toggle-recording| P3
  P1 -->|toggle / retry messages| P3

  P2 <-->|read/write preferences| D1
  P1 <-->|read settings| D1
  P3 <-->|getSettings| D1
  P2 -->|focusMic flag| D2

  P3 -->|start / stop + settings| P4
  MIC -->|audio stream| P4
  P4 -->|chunks| D3
  P4 -->|level, auto-stop, transcript-result| P3
  P4 -->|POST /transcribe<br/>FormData file + language=en| P5

  P3 <-->|state: recording, transcribing,<br/>startedAt, tabId, lastTranscript, levels| D2
  D2 -->|session view| P1
  D2 -->|session view| P2

  P5 -->|write temp file| D4
  D4 -->|path| P6
  D5 -->|model weights| P6
  P6 -->|Transcript text| P5
  P5 -->|JSON response| P4

  P3 -->|text + tabId| P7
  P7 -->|executeScript / insertText| WEB
  P7 -->|inserted ok/failure| P3

  P1 -->|copy path / transcript| D7
  P8 -->|stdout/stderr| D6
```

---

## 16. DFD — Level 2 record → transcribe → insert

```mermaid
flowchart TB
  START([Start trigger]) --> C1[P3: toggleRecording]
  C1 --> C2{State check}
  C2 -->|recording true| STOP[P3: stopRecording]
  C2 -->|transcribing| ERR1[Return: still transcribing]
  C2 -->|idle| LOAD[P3: getSettings + active tab]

  LOAD --> ENSURE[P3: ensure offscreen document]
  ENSURE --> MSG1[P3 -> P4: start settings]
  MSG1 --> CAP[P4.1 getUserMedia + MediaRecorder]
  CAP --> AUDIO[(Mic stream)]
  CAP --> VAD[P4.2 VAD + RMS meter]

  VAD --> LEVEL[P4 -> P3: level 0..1]
  LEVEL --> SESSION[(D2 session.levels)]
  SESSION --> METER[P1: popup meter]

  VAD --> SILENCE{silence > silenceSeconds?<br/>or maxSeconds reached?}
  SILENCE -- yes --> AUTO[P4 -> P3: auto-stop]
  SILENCE -- no --> CAP

  STOP --> MSG2[P3 -> P4: stop]
  AUTO --> MSG2B[P3 updates session:<br/>transcribing=true]
  MSG2 --> RECSTOP[P4: recorder.stop]
  MSG2B --> RECSTOP

  RECSTOP --> FINAL[P4: finalize]
  FINAL --> BLOB[Blob from chunks]
  BLOB --> FORM[FormData: file + language=en]
  FORM --> POST[HTTP POST /transcribe]

  POST --> VALIDATE[P5: validate upload]
  VALIDATE --> TEMP[(D4 temp audio file)]
  TEMP --> DECODE[P6: faster-whisper decode]
  DECODE --> TRANS[Transcript: text, language]
  TRANS --> RESP[P5: JSON response]
  RESP --> RESULT[P4 -> P3: transcript-result]

  RESULT --> CLEAR[P3: clear alarm, set transcribing=false]
  CLEAR --> TEXTPATH{text present?}
  TEXTPATH -- no --> EMPTY[Set lastEmpty / notify]
  TEXTPATH -- yes --> STORE[Set lastTranscript / lastLanguage]
  STORE --> INSERT[P7: insertAtCursor in saved tab]
  INSERT --> ACK{insertion acknowledged?}
  ACK -- yes --> OK[Set lastInserted=true, badge OK]
  ACK -- no --> COPYMSG[Set lastInserted=false, notify: copy available]
```

---

## 17. DFD data store dictionary

| Store | Physical location | Contents | Readers | Writers |
|---|---|---|---|---|
| **D1** | `chrome.storage.sync` | `backendUrl`, `backendScriptPath`, `maxSeconds`, `silenceSeconds`, `__limitV2` | Popup, Settings, Service worker | Settings, migration helper, install handler |
| **D2** | `chrome.storage.session` | Session state and results | Popup, Settings, Service worker | Service worker, Popup, Settings |
| **D3** | Offscreen memory | `Blob[]` chunks from `MediaRecorder` | Offscreen recorder | `ondataavailable` |
| **D4** | OS temp file | Uploaded audio | WhisperEngine | FastAPI `_save_upload` |
| **D5** | Hugging Face cache | `faster-whisper-tiny.en` weights | WhisperEngine | Setup / first load |
| **D6** | `logs/backend.log` | Hidden service stdout/stderr | User | `start_hidden.pyw` |
| **D7** | Browser clipboard | Copied launcher path or transcript | User | Popup, Settings |

---

## 18. DFD data flow dictionary

| Flow | Format | Source → Destination |
|---|---|---|
| Toggle command | Runtime message `{type:'toggle'}` | Popup / Chrome command → Service worker |
| Start command | `{type:'start', settings}` | Service worker → Offscreen |
| Audio stream | `MediaStream` | Microphone → Offscreen |
| Audio chunks | `Blob[]` | `MediaRecorder` → D3 |
| Level event | `{type:'level', value}` | Offscreen → Service worker → D2 |
| Auto-stop event | `{type:'auto-stop'}` | Offscreen → Service worker |
| Stop command | `{type:'stop'}` | Service worker → Offscreen |
| Upload | `multipart/form-data` with `file` and `language=en` | Offscreen → FastAPI |
| Temp path | `string` | FastAPI → WhisperEngine |
| Decoded transcript | `{text, language}` | WhisperEngine → FastAPI |
| Health JSON | `{status, model, device, precision, version}` | FastAPI → Popup / Settings |
| Transcription JSON | `{text, language, model, device, seconds}` | FastAPI → Offscreen |
| Result message | `{type:'transcript-result', ...}` | Offscreen → Service worker |
| Insertion request | `text` + `tabId` | Service worker → Page inserter |
| Inserted text | DOM text + input events | Page inserter → Focused page |
| Insertion result | `{ok, reason}` | Page inserter → Service worker |
| Session update | State object | Service worker → D2 → Popup |
| Copy command | String | Popup / Settings → Clipboard |

---

## 19. Trust boundaries

1. **User input boundary** — keyboard, toolbar, popup clicks enter the extension.
2. **Microphone boundary** — browser permission gate through `getUserMedia`.
3. **Loopback network boundary** — extension ↔ FastAPI on `127.0.0.1:8765`.
4. **Page scripting boundary** — extension injects text into a web page with `chrome.scripting`.
5. **Local filesystem boundary** — temp audio file, model cache, logs.
6. **No cloud boundary crossing at run time** — everything remains on the PC.

---

## 20. Git/publishing flow

```mermaid
sequenceDiagram
  actor Dev as Developer
  participant Local as Local repo
  participant Remote as GitHub origin/main

  Dev->>Local: git add -A
  Dev->>Local: git commit -m "..."
  Dev->>Remote: git push -u origin main
  Remote-->>Local: branch tracking established
```

Remote: `https://github.com/S0hanbd/typejet-chrome-voice-typing.git`

---

## 21. Limitations

- English only in this build.
- One recording at a time.
- Insertion targets the top frame of the tab where recording started; iframes are not supported.
- `chrome://` pages, PDF viewer, and password fields cannot receive inserted text.
- The local API has no authentication; it must stay bound to loopback.
- The VAD uses RMS with an adaptive noise floor, not a neural VAD model; very noisy rooms may delay or prevent auto-stop.

---

## 22. References

- <https://github.com/SYSTRAN/faster-whisper>
- <https://huggingface.co/Systran/faster-whisper-tiny.en>
- <https://developer.chrome.com/docs/extensions/reference/api/offscreen>
- <https://developer.chrome.com/docs/extensions/reference/api/scripting>
