@echo off
setlocal
pushd "%~dp0.." || exit /b 1
if not exist ".venv\Scripts\python.exe" (
    echo Run scripts\setup.bat first.
    popd
    exit /b 1
)
echo TypeJet Voice Typing service: http://127.0.0.1:8765
echo Press Ctrl+C to stop.
".venv\Scripts\python.exe" -X utf8 -m backend.app
popd
