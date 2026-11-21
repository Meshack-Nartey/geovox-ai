import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

class SpeechConfig:
    MODEL_NAME = os.getenv(
        "WHISPER_MODEL", "large-v3-turbo"
    )

    DEVICE = os.getenv(
        "WHISPER_DEVICE", "cuda"
    )

    COMPUTE_TYPE = os.getenv(
        "WHISPER_COMPUTE_TYPE", "int8_float16"
    )

    # Resolves to this layer's model cache locally and `/app/models/whisper` in containers.
    DOWNLOAD_ROOT = str(Path(__file__).resolve().parents[2] / "models" / "whisper")

    BEAM_SIZE = 5

    MAX_UPLOAD_SIZE = 25 * 1024 * 1024

    # "auto"  → Groq Whisper when GROQ_API_KEY is set, local faster-whisper as fallback
    # "groq"  → Groq only (+ local fallback if SPEECH_FALLBACK=1)
    # "local" → local faster-whisper only (offline)
    SPEECH_PROVIDER = os.getenv("SPEECH_PROVIDER", "auto").strip().lower()
    GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
    GROQ_BASE_URL = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
    GROQ_WHISPER_MODEL = os.getenv("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo")
    CLOUD_TIMEOUT = float(os.getenv("CLOUD_TIMEOUT", "30"))
    CLOUD_COOLDOWN_S = float(os.getenv("CLOUD_COOLDOWN_S", "300"))
    SPEECH_FALLBACK = os.getenv("SPEECH_FALLBACK", "1") != "0"

    SERVICE_NAME = "GeoVox Speech Engine"

    SERVICE_VERSION = "0.1.0"


config = SpeechConfig()
