"""Fast, local English-only speech-to-text service."""
from __future__ import annotations

import logging
import mimetypes
import os
import tempfile
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from . import __version__
from .whisper_engine import WhisperEngine

LOGGER = logging.getLogger("whisper_voice_typing")

MAX_UPLOAD_MB = max(1, int(os.getenv("MAX_UPLOAD_MB", "30")))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
AUDIO_SUFFIXES = {
    ".wav", ".m4a", ".mp3", ".flac", ".webm", ".ogg",
    ".oga", ".aac", ".mp4", ".opus", ".mpga",
}


class HealthResponse(BaseModel):
    status: str
    model: str
    device: str
    precision: str
    version: str


class TranscriptResponse(BaseModel):
    text: str
    language: str
    model: str
    device: str
    seconds: float


def create_app(engine: WhisperEngine | None = None) -> FastAPI:
    """Build the app. Tests can pass a fake engine with the same interface."""
    engine = engine or WhisperEngine.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.engine = engine
        await run_in_threadpool(engine.load)
        yield

    app = FastAPI(
        title="TypeJet Voice Typing",
        version=__version__,
        description="Fast local English speech-to-text for the Chrome extension.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    @app.get("/", include_in_schema=False)
    def root() -> dict[str, str]:
        return {"name": "TypeJet Voice Typing", "version": __version__, "docs": "/docs"}

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            model=engine.model_name,
            device=engine.device,
            precision=engine.precision,
            version=__version__,
        )

    @app.post("/transcribe", response_model=TranscriptResponse)
    async def transcribe(
        file: UploadFile = File(..., description="Recorded audio (webm, ogg, wav, m4a, ...)."),
        language: str = Form("en", description="Accepted for compatibility; always English."),
    ) -> TranscriptResponse:
        # This build is English-only. The field is ignored so older copies of
        # the extension keep working without an update.
        del language

        suffix = _audio_suffix(file)
        path, _ = await _save_upload(file, suffix)
        started = time.perf_counter()
        try:
            transcript = await run_in_threadpool(engine.transcribe, path, "en")
        except Exception as error:
            LOGGER.exception("Transcription failed")
            raise HTTPException(
                status_code=422,
                detail=f"The local service could not transcribe this recording: {error}",
            ) from error
        finally:
            Path(path).unlink(missing_ok=True)

        return TranscriptResponse(
            text=transcript.text.strip(),
            language="en",
            model=engine.model_name,
            device=engine.device,
            seconds=round(time.perf_counter() - started, 2),
        )

    return app


def _audio_suffix(file: UploadFile) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix in AUDIO_SUFFIXES:
        return suffix
    guessed = mimetypes.guess_extension((file.content_type or "").split(";")[0].strip())
    return guessed if guessed in AUDIO_SUFFIXES else ".webm"


async def _save_upload(file: UploadFile, suffix: str) -> tuple[str, int]:
    handle, path = tempfile.mkstemp(prefix="whisper-", suffix=suffix)
    total = 0
    try:
        with os.fdopen(handle, "wb") as target:
            while chunk := await file.read(1024 * 1024):
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Recording is larger than {MAX_UPLOAD_MB} MB.",
                    )
                target.write(chunk)
        if total == 0:
            raise HTTPException(status_code=400, detail="The uploaded recording is empty.")
        return path, total
    except BaseException:
        Path(path).unlink(missing_ok=True)
        raise
    finally:
        await file.close()


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        app,
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "8765")),
        log_level="info",
    )
