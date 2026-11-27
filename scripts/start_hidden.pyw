"""Start the local backend with no console window. Safe to run repeatedly."""
import os
import socket
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8765"))


def already_running() -> bool:
    with socket.socket() as probe:
        probe.settimeout(0.3)
        return probe.connect_ex((HOST, PORT)) == 0


def main() -> None:
    if already_running():
        return

    log_dir = ROOT / "logs"
    log_dir.mkdir(exist_ok=True)
    log_file = open(log_dir / "backend.log", "a", encoding="utf-8")
    sys.stdout = log_file
    sys.stderr = log_file

    os.chdir(ROOT)
    sys.path.insert(0, str(ROOT))
    import uvicorn

    from backend.app import app

    uvicorn.run(app, host=HOST, port=PORT, log_level="info")


if __name__ == "__main__":
    main()
