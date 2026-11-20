import os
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

    DOWNLOAD_ROOT = "models/whisper"

    BEAM_SIZE = 5

    MAX_UPLOAD_SIZE = 25 * 1024 * 1024

    SERVICE_NAME = "GeoVox Speech Engine"

    SERVICE_VERSION = "0.1.0"


config = SpeechConfig()
