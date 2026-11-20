import os

from dotenv import load_dotenv

load_dotenv()


class SemanticConfig:

    SERVICE_NAME = "GeoVox Semantic Engine"
    SERVICE_VERSION = "0.1.0"

    LLM_BASE_URL = os.getenv(
        "LLM_BASE_URL",
        "http://127.0.0.1:11434"
    )

    LLM_MODEL = os.getenv(
        "LLM_MODEL",
        "mistral:7b-instruct-v0.3-q4_K_M"
    )

    TEMPERATURE = 0.0

    CONTEXT_LENGTH = 2048

    MAX_OUTPUT_TOKENS = 256

    KEEP_ALIVE = "30m"


config = SemanticConfig()