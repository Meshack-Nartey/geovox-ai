import time
from pathlib import Path
from threading import Lock

import httpx
from faster_whisper import WhisperModel

from services.speech.config import config
from services.speech.hallucination import clean_segments
from services.speech.schemas import (
    TranscriptionResponse,
    TranscriptionSegment,
)


# Groq returns the language name ("english"); the hub and semantic service use ISO-639-1.
_LANG_CODES = {
    "english": "en", "french": "fr", "german": "de", "spanish": "es", "italian": "it", "portuguese": "pt",
    "dutch": "nl", "polish": "pl", "ukrainian": "uk", "russian": "ru", "romanian": "ro", "czech": "cs",
    "slovak": "sk", "hungarian": "hu", "greek": "el", "swedish": "sv", "norwegian": "no", "nynorsk": "nn",
    "danish": "da", "finnish": "fi", "estonian": "et", "latvian": "lv", "lithuanian": "lt", "bulgarian": "bg",
    "croatian": "hr", "serbian": "sr", "slovenian": "sl", "turkish": "tr", "arabic": "ar", "hebrew": "he",
    "persian": "fa", "chinese": "zh", "japanese": "ja", "korean": "ko", "hindi": "hi", "swahili": "sw",
    "belarusian": "be", "georgian": "ka", "armenian": "hy", "catalan": "ca", "basque": "eu", "welsh": "cy",
}


class GroqWhisper:
    """Whisper large-v3(-turbo) on Groq (OpenAI-compatible /audio/transcriptions)."""

    def __init__(self):
        self.client = httpx.Client(
            base_url=config.GROQ_BASE_URL,
            timeout=config.CLOUD_TIMEOUT,
            headers={"Authorization": f"Bearer {config.GROQ_API_KEY}"},
        )
        self._down: tuple[float, str | None] = (0.0, None)

    @property
    def configured(self) -> bool:
        return bool(config.GROQ_API_KEY) and config.SPEECH_PROVIDER in ("auto", "groq")

    @property
    def available(self) -> tuple[bool, str | None]:
        until, reason = self._down
        return (False, reason) if time.monotonic() < until else (True, None)

    def transcribe(self, audio_path: str, language: str | None, prompt: str | None) -> TranscriptionResponse:
        ok, reason = self.available
        if not ok:
            raise RuntimeError(f"skipped: {reason}")
        data = {"model": config.GROQ_WHISPER_MODEL, "response_format": "verbose_json", "temperature": "0"}
        if language:
            data["language"] = language
        if prompt:
            data["prompt"] = prompt
        start = time.perf_counter()
        with open(audio_path, "rb") as f:
            r = self.client.post("/audio/transcriptions", data=data, files={"file": (Path(audio_path).name or "audio.webm", f)})
        elapsed = time.perf_counter() - start
        if r.status_code >= 400:
            if r.status_code == 429:
                retry = r.headers.get("retry-after")
                self._trip("rate limit reached", min(float(retry) if retry and retry.replace(".", "").isdigit() else 60.0, 600.0))
            elif r.status_code in (401, 402, 403):
                self._trip(f"refused ({r.status_code})", config.CLOUD_COOLDOWN_S)
            raise RuntimeError(f"Groq {r.status_code}: {r.text[:300]}")
        j = r.json()
        lang = str(j.get("language") or language or "").lower()
        lang = _LANG_CODES.get(lang, lang[:2])
        duration = float(j.get("duration") or 0)
        raw, text = clean_segments(j.get("segments") or [], str(j.get("text") or ""))
        segments = [
            TranscriptionSegment(start=float(sg.get("start", 0)), end=float(sg.get("end", 0)), text=str(sg.get("text", "")).strip())
            for sg in raw
        ]
        return TranscriptionResponse(
            text=text,
            language=lang,
            language_probability=1.0 if language else 0.0,
            audio_duration=duration,
            inference_time=elapsed,
            real_time_factor=(elapsed / duration if duration > 0 else 0),
            model=f"{config.GROQ_WHISPER_MODEL} (Groq)",
            compute_type="groq",
            segments=segments,
        )

    def _trip(self, why: str, seconds: float):
        self._down = (time.monotonic() + seconds, f"Groq Whisper {why}")
        print(f"[speech] Groq Whisper {why}; using local Whisper for {int(seconds)} s", flush=True)


class SpeechEngine:

    def __init__(self):

        self.model = None
        self.load_time = None
        self.lock = Lock()
        self.groq = GroqWhisper()

    @property
    def local_enabled(self) -> bool:
        if config.SPEECH_PROVIDER == "local" or not self.groq.configured:
            return True
        return config.SPEECH_FALLBACK

    def status(self) -> dict | None:
        """Active engine (Groq first, then local) for /health."""
        local = {"model": config.MODEL_NAME, "device": config.DEVICE, "compute_type": config.COMPUTE_TYPE, "model_loaded": self.model is not None}
        if self.groq.configured:
            ok, reason = self.groq.available
            if ok:
                return {"status": "healthy", "provider": "groq", "model": f"{config.GROQ_WHISPER_MODEL} (Groq)", "device": "cloud",
                        "compute_type": "groq", "model_loaded": True, "fallback": local if self.local_enabled else None}
        if self.model is not None and self.local_enabled:
            return {"status": "healthy", "provider": "local", **local,
                    "fallback": {"model": f"{config.GROQ_WHISPER_MODEL} (Groq)", "error": self.groq.available[1]} if self.groq.configured else None}
        return None

    def load(self):

        print("Initializing GeoVox Speech Engine...")

        start = time.perf_counter()

        self.model = WhisperModel(
            config.MODEL_NAME,
            device=config.DEVICE,
            compute_type=config.COMPUTE_TYPE,
            download_root=config.DOWNLOAD_ROOT
        )

        self.load_time = time.perf_counter() - start

        print(f"Model: {config.MODEL_NAME}")
        print(f"Device: {config.DEVICE}")
        print(f"Precision: {config.COMPUTE_TYPE}")
        print(f"Load time: {self.load_time:.3f}s")

    def transcribe(
        self,
        audio_path: str,
        language: str | None = None,
        prompt: str | None = None
    ):
        """
        language: optional ISO-639-1 hint ("en", "fr"); None = auto-detect.
        prompt:   optional vocabulary hint (e.g. unit callsigns, place names)
                  passed to Whisper as the initial prompt.
        """

        if self.groq.configured:
            try:
                return self.groq.transcribe(audio_path, language, prompt)
            except Exception as error:
                print(f"[speech] groq failed: {type(error).__name__}: {str(error)[:300]}", flush=True)
                if not self.local_enabled:
                    raise

        if self.model is None:
            raise RuntimeError("Model is not initialized")

        with self.lock:

            start = time.perf_counter()

            segments, info = self.model.transcribe(
                audio_path,
                beam_size=config.BEAM_SIZE,
                task="transcribe",
                language=language or None,
                initial_prompt=prompt or None
            )

            segments = list(segments)

            elapsed = time.perf_counter() - start

        output_segments = [
            TranscriptionSegment(
                start=segment.start,
                end=segment.end,
                text=segment.text.strip()
            )
            for segment in segments
        ]

        text = " ".join(
            segment.text
            for segment in output_segments
        )

        return TranscriptionResponse(
            text=text,
            language=info.language,
            language_probability=info.language_probability,
            audio_duration=info.duration,
            inference_time=elapsed,
            real_time_factor=(
                elapsed / info.duration
                if info.duration > 0 else 0
            ),
            model=config.MODEL_NAME,
            compute_type=config.COMPUTE_TYPE,
            segments=output_segments
        )


speech_engine = SpeechEngine()
