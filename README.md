# TypeJet — Fast Offline Voice Typing for Chrome

![TypeJet fast offline voice typing for Chrome on Windows](assets/typejet-offline-voice-typing.png)

**TypeJet** is a fast, private, offline voice typing Chrome extension for Windows. It turns spoken English into text at your cursor using a local `faster-whisper` speech model — no cloud API, no subscription, no account. Open a text field, press the shortcut, speak, and TypeJet does the rest.

**Keywords:** offline voice typing Chrome, local dictation Windows, faster-whisper Chrome extension, private speech-to-text, CPU voice typing, voice to text Chrome extension

Repository: <https://github.com/S0hanbd/typejet-chrome-voice-typing.git>

Full technical documentation — features, architecture, UML, and DFD diagrams: [`documentation.md`](documentation.md).

---

## Why TypeJet

- **Fast:** English-only `tiny.en` model with CPU `int8` inference and greedy decoding. Short clips transcribe in well under a second on a modern PC.
- **Private:** Audio stays on your machine. The extension only talks to a local service on `127.0.0.1`.
- **Offline after setup:** The speech model is downloaded once. Dictation does not need an internet connection.
- **Simple:** Global keyboard shortcut, compact popup, silent background service, and no cloud dashboard.
- **Reliable capture:** Automatic stop after a configurable silence timeout, plus a fixed recording limit.
- **Free and open source:** Clone it, inspect it, and run it on your own hardware.

## How TypeJet works

```
Chrome extension (Manifest V3)
  shortcut / toolbar icon
    -> hidden offscreen document records the microphone
    -> POST http://127.0.0.1:8765/transcribe
      -> FastAPI + faster-whisper tiny.en (CPU, int8)
    <- JSON { text, language, model, seconds }
  -> text is pasted at the cursor in the tab where you started
```

## Requirements

- **Windows 10 or 11, 64-bit**
- **Python 3.11, 64-bit**, installed with the `py` launcher
- **Chrome 116+** (or another Chromium browser such as Edge)
- A microphone
- About **1 GB** of free disk space for the Python environment and speech model

FFmpeg on PATH is **not** required — `faster-whisper` decodes audio with PyAV.

---

## Setup guide: install TypeJet on your PC

### Step 1 — Get the code

```powershell
git clone https://github.com/S0hanbd/typejet-chrome-voice-typing.git
cd typejet-chrome-voice-typing
```

If you downloaded a ZIP instead, extract it and open that folder in PowerShell.

### Step 2 — Install once

```powershell
.\scripts\setup.bat
```

This creates `.venv`, installs the Python dependencies, verifies them, and downloads the English speech model (~80 MB) into your Hugging Face cache. Wait for `Model loaded: tiny.en | device: cpu | precision: INT8`.

### Step 3 — Start the local service

Choose one method:

**A. Visible window (useful the first time)**

```powershell
.\scripts\run_backend.bat
```

Leave the window open. Press `Ctrl+C` to stop.

**B. Hidden, no terminal**

Double-click `scripts\start_backend.vbs`. It starts the service with `pythonw.exe`, so no console appears. Logs go to `logs\backend.log`.

**C. Automatically at every Windows login (recommended)**

```powershell
powershell -ExecutionPolicy Bypass -File ".\scripts\install_autostart.ps1"
```

This creates a Startup shortcut named `TypeJet Voice Typing` that launches the service hidden. Remove it with the same command plus `-Remove`.

Check that the service is ready at <http://127.0.0.1:8765/health>. You should see:

```json
{
  "status": "ok",
  "model": "tiny.en",
  "device": "cpu",
  "precision": "INT8",
  "version": "0.2.0"
}
```

### Step 4 — Load the extension in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. Select the `chrome-extension` folder inside the project.
5. Pin **TypeJet Voice Typing** to the toolbar if you like.

Accept any Chrome prompt about reading data on `127.0.0.1`.

### Step 5 — Grant microphone access

1. Open the extension popup and click the gear icon, or open **Details → Extension options**.
2. Click **Test mic** and allow microphone access when Chrome asks.
3. Click **Test connection** — it should report `Service connected`.
4. If the service is offline, copy `scripts\run_backend.bat` from the panel and run it from the project folder, then click **Retry connection**.

### Step 6 — Start voice typing

1. Click into any editable text field — search box, chat, editor, form, or document.
2. Press **Ctrl+Shift+Y** (or click the toolbar icon / **Start dictation** in the popup).
3. Speak English naturally.
4. Press the shortcut again, or simply pause. After the configured **silence timeout** (default 5 seconds), TypeJet stops and submits automatically.
5. The transcript appears at your cursor. If the page cannot accept text, the transcript is saved in the popup so you can copy it.

---

## Daily use

| Action | What happens |
| --- | --- |
| `Ctrl+Shift+Y` or toolbar icon | Starts or stops a recording |
| Stop talking | Auto-submits after the silence timeout |
| Recording limit reached | Auto-submits at the saved limit (default 30 s) |
| Popup reopened mid-recording | Shows the live session and elapsed time |
| Page cannot accept text | Transcript stays in the popup with a Copy button |
| Service offline | Popup shows the launcher path, Copy, and Retry connection |

The popup keeps the header, working panel, last transcript, and privacy footer in that order. Its working panel shows **Service offline**, **Ready to dictate**, **Recording**, **Transcribing…**, or **Microphone blocked** based on the real session and service state.

## Settings

Open the popup and click the gear icon to configure TypeJet.

| Setting | Default | Notes |
| --- | --- | --- |
| Service URL | `http://127.0.0.1:8765` | Only loopback addresses are accepted. |
| Recording limit | 30 seconds | Whole seconds from 5 to 300. |
| Silence timeout | 5 seconds | Whole seconds from 1 to 60 before auto-submit. |
| Keyboard shortcut | `Ctrl+Shift+Y` | Change it at `chrome://extensions/shortcuts`. |
| Speech model | `tiny.en · CPU` | Read live from `/health`. |

**Service address** starts collapsed. Expand it to edit the URL; the helper text always says which address will be tested. Invalid values show an inline error and keep your input until you correct it. **Save changes** is enabled only after an edit.

## Privacy and security

- Audio is sent only to the local service on `127.0.0.1` or `localhost`; no cloud provider receives it.
- The API has no authentication, so keep it bound to loopback. Any local process can call it.
- The compiled model and Python packages are installed locally; dictation works offline after setup.
- Transcripts are kept in `chrome.storage.session` until the browser closes. The most recent one is shown in the popup.
- The bundled Inter font is licensed under the SIL Open Font License; see `chrome-extension/fonts/INTER-LICENSE.txt`.

## Local API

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

Multipart form with a `file` field. An optional `language` field is accepted for compatibility but ignored — every request is transcribed as English.

```powershell
curl.exe -s -X POST "http://127.0.0.1:8765/transcribe" `
  -F "file=@D:\Recordings\english.m4a"
```

```json
{
  "text": "Today I am testing voice typing on my computer.",
  "language": "en",
  "model": "tiny.en",
  "device": "cpu",
  "seconds": 0.68
}
```

Uploads are limited to 30 MB, temporary files are deleted after each request, and transcriptions run one at a time.

## Configuration

Set environment variables in PowerShell before starting the service:

| Variable | Default | Purpose |
| --- | --- | --- |
| `WHISPER_MODEL` | `tiny.en` | `tiny.en` (fastest), `base.en`, `small.en`, or another Whisper model. |
| `WHISPER_DEVICE` | `cpu` | `cpu` or `cuda`. |
| `WHISPER_COMPUTE_TYPE` | `int8` | Quantisation: `int8`, `int8_float16`, `float16`, `float32`. |
| `MAX_UPLOAD_MB` | `30` | Upload limit. |
| `HOST` | `127.0.0.1` | Keep this on loopback. |
| `PORT` | `8765` | Change it here and in the extension options. |

For higher accuracy at the cost of speed:

```powershell
$env:WHISPER_MODEL = "base.en"
.\scripts\run_backend.bat
```

## Troubleshooting

- **Popup says "Service offline".** Start `scripts\run_backend.bat`, check <http://127.0.0.1:8765/health>, then click **Retry connection**.
- **Microphone is blocked.** Use **Test mic** in Settings; also check Windows **Settings → Privacy & security → Microphone**. If permission was denied, the microphone guide can open the Chrome permission page.
- **Text does not appear.** The focused element must be a text input, textarea, or contenteditable editor. Iframes, `chrome://` pages, and the PDF viewer are not supported. Copy the transcript from the popup.
- **First run is slow.** The model downloads once (~80 MB). After that, short clips usually transcribe in under a second.
- **Recording stops too early or not at all.** Silence detection starts after your first speech. Adjust **Silence timeout** in Settings, keep noise low, or press the shortcut to stop manually.
- **Accuracy is not good enough.** Use `WHISPER_MODEL=base.en` or `small.en`, speak clearly, and reduce background noise.
- **Port already in use.** Stop the other process or set `PORT` and update the Service URL in Settings.
- **Extension shows an error.** Open `chrome://extensions`, click **Errors** on the card, and confirm the selected folder contains `manifest.json`.

Logs from the hidden service are in `logs\backend.log`.

## Frequently asked questions

**Does TypeJet work without internet?** Yes. After the one-time setup and model download, recording and transcription are fully local.

**Which speech model does it use?** `faster-whisper` with the English-only `tiny.en` checkpoint and CPU `int8` quantisation by default. You can choose a larger model with `WHISPER_MODEL`.

**Which languages are supported?** English only in this build.

**Can TypeJet type into any application?** It pastes into editable fields in normal web pages. Browser internal pages, PDFs, iframes, and password fields are not supported.

**How do I update TypeJet?** Run `git pull`, click the refresh icon on the extension card in `chrome://extensions`, and restart the backend service.

## Project structure

| Path | Purpose |
| --- | --- |
| `backend/app.py` | FastAPI API: `/health`, `/transcribe`, upload validation and cleanup. |
| `backend/whisper_engine.py` | Fast English speech engine with greedy, int8 decoding. |
| `backend/requirements.txt` | Runtime Python dependencies. |
| `chrome-extension/` | Manifest V3 extension: service worker, offscreen recorder, popup, settings. |
| `chrome-extension/icons/` | PNG toolbar and store icons. |
| `chrome-extension/fonts/` | Bundled Inter font and its license. |
| `scripts/setup.bat` | Creates the environment, installs dependencies, downloads the model. |
| `scripts/run_backend.bat` | Starts the local API on `127.0.0.1:8765`. |
| `scripts/start_backend.vbs` | Starts the API hidden with no terminal. |
| `scripts/install_autostart.ps1` | Installs or removes the hidden background startup shortcut. |
| `scripts/make_icons.py` | Regenerates the extension icons. |
| `assets/typejet-offline-voice-typing.png` | Hero image used by this README. |

---

TypeJet — fast offline voice typing for Chrome, running entirely on your Windows PC.
