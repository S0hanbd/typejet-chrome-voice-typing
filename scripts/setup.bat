@echo off
setlocal
pushd "%~dp0.." || exit /b 1
py -3.11 -c "import sys; assert sys.maxsize > 2**32" >nul 2>&1 || goto :nopy
if not exist ".venv\Scripts\python.exe" (
    py -3.11 -m venv .venv || goto :failed
)
set "PY=.venv\Scripts\python.exe"
"%PY%" -c "import sys; assert sys.version_info[:2] == (3,11) and sys.maxsize > 2**32" || goto :badvenv
"%PY%" -m pip install --upgrade pip || goto :failed
"%PY%" -m pip install -r backend\requirements.txt || goto :failed
"%PY%" -m pip check || goto :failed
echo Downloading the fast English speech model (about 80 MB, only once) ...
"%PY%" -X utf8 -c "from backend.whisper_engine import WhisperEngine; WhisperEngine().load()" || goto :failed
echo Ready. Start the service with scripts\run_backend.bat, then load chrome-extension in Chrome.
popd
exit /b 0

:nopy
echo Install 64-bit Python 3.11 with the py launcher using the README.
goto :failed
:badvenv
echo Existing .venv uses the wrong Python. Rename it and run setup again.
goto :failed
:failed
echo Setup stopped. Check the first error above before retrying.
popd
exit /b 1
