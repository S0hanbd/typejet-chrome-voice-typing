"""Fast English-only speech recognition using faster-whisper (CTranslate2).

Greedy decoding with a tiny English checkpoint is used to minimise latency on
CPU. The model is loaded once and transcriptions are serialised.
"""
from __future__ import annotations

import logging
import os
import threading
from dataclasses import dataclass

LOGGER = logging.getLogger("whisper_voice_typing")

DEFAULT_MODEL = "tiny.en"
DEFAULT_COMPUTE_TYPE = "int8"


@dataclass(frozen=True)
class Transcript:
    text: str
    language: str


class WhisperEngine:
    """A lazily loaded English speech model with low-latency decoding."""

    def __init__(
        self,
        model_name: str | None = None,
        device: str | None = None,
        compute_type: str | None = None,
    ) -> None:
        self.model_name = (model_name or os.getenv("WHISPER_MODEL", DEFAULT_MODEL)).strip()
        self.requested_device = (device or os.getenv("WHISPER_DEVICE", "cpu")).strip().lower()
        self.compute_type = (
            compute_type or os.getenv("WHISPER_COMPUTE_TYPE", DEFAULT_COMPUTE_TYPE)
        ).strip().lower()
        self._model = None
        self._device = "cpu"
        self._lock = threading.RLock()

    @classmethod
    def from_env(cls) -> "WhisperEngine":
        return cls()

    @property
    def device(self) -> str:
        return self._device

    @property
    def precision(self) -> str:
        return self.compute_type.upper()

    @property
    def ready(self) -> bool:
        return self._model is not None

    def load(self) -> None:
        with self._lock:
            if self._model is not None:
                return

            from faster_whisper import WhisperModel

            device = self.requested_device
            if device == "cuda":
                try:
                    import torch

                    if not torch.cuda.is_available():
                        device = "cpu"
                except ImportError:
                    device = "cpu"

            LOGGER.info(
                "Loading speech model %s on %s (%s) ...",
                self.model_name,
                device,
                self.compute_type,
            )
            self._model = WhisperModel(
                self.model_name,
                device=device,
                compute_type=self.compute_type,
            )
            self._device = device
            LOGGER.info(
                "Model loaded: %s | device: %s | precision: %s",
                self.model_name,
                device,
                self.precision,
            )

    def transcribe(self, path: str, language: str | None = None) -> Transcript:
        """Transcribe one audio clip as English with the fastest decoding path."""
        self.load()

        with self._lock:
            segments, info = self._model.transcribe(
                str(path),
                language="en",
                task="transcribe",
                beam_size=1,
                best_of=1,
                temperature=0,
                condition_on_previous_text=False,
            )
            text = " ".join(segment.text.strip() for segment in segments).strip()

        detected = str(getattr(info, "language", "en") or "en")
        return Transcript(text=text, language=detected)
