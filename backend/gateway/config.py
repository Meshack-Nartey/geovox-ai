import os
from dotenv import load_dotenv

load_dotenv()


class GatewayConfig:

    SERVICE_NAME = "GeoVox AI Gateway"
    SERVICE_VERSION = "0.1.0"

    SPEECH_URL = os.getenv(
        "SPEECH_SERVICE_URL",
        "http://127.0.0.1:8001"
    )

    SEMANTIC_URL = os.getenv(
        "SEMANTIC_SERVICE_URL",
        "http://127.0.0.1:8002"
    )

    REQUEST_TIMEOUT = 60.0

    MAX_UPLOAD_SIZE = 25 * 1024 * 1024


config = GatewayConfig()