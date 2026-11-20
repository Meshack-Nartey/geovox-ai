import time
from threading import Lock

from faster_whisper import WhisperModel

from services.speech.config import config
from services.speech.schemas import (
    TranscriptionResponse,
    TranscriptionSegment,
)


class SpeechEngine:

    def __init__(self):

        self.model = None
        self.load_time = None
        self.lock = Lock()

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

    def transcribe(self, audio_path: str):

        if self.model is None:
            raise RuntimeError("Model is not initialized")

        with self.lock:

            start = time.perf_counter()

            segments, info = self.model.transcribe(
                audio_path,
                beam_size=config.BEAM_SIZE,
                task="transcribe"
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
