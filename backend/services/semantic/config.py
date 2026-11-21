import os

from dotenv import load_dotenv

load_dotenv()


class SemanticConfig:

    SERVICE_NAME = "GeoVox Semantic Engine"
    SERVICE_VERSION = "0.1.0"

    # "auto"        → every cloud provider with a key (Groq, then Hugging Face), then local Ollama
    # "groq" / "huggingface" → only that cloud provider (+ Ollama fallback if LLM_FALLBACK=1)
    # "ollama"      → local Ollama only (offline)
    LLM_PROVIDER = os.getenv("LLM_PROVIDER", "auto").strip().lower()

    # Groq (OpenAI-compatible). Groq hosts no Mistral model since Mistral Saba was retired (07/2025);
    # gpt-oss-120b supports structured JSON output. GET https://api.groq.com/openai/v1/models lists yours.
    GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
    GROQ_BASE_URL = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
    GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    GROQ_REASONING_EFFORT = os.getenv("GROQ_REASONING_EFFORT", "low")

    # Hugging Face Inference Providers (OpenAI-compatible router).
    # Official Mistral chat model on the router today: Mistral-Large-4-1T-A52B (provider: Mistral AI).
    # Check what your token can call with: GET https://router.huggingface.co/v1/models
    HF_TOKEN = os.getenv("HF_TOKEN", "").strip()
    HF_BASE_URL = os.getenv("HF_BASE_URL", "https://router.huggingface.co/v1").rstrip("/")
    HF_MODEL = os.getenv("HF_MODEL", "mistralai/Mistral-Large-4-1T-A52B")
    # Cloud request timeout, and how long to skip a provider after a hard refusal
    # (no credits, unknown model, bad key). Rate limits (429) use the provider's retry-after.
    CLOUD_TIMEOUT = float(os.getenv("CLOUD_TIMEOUT", os.getenv("HF_TIMEOUT", "30")))
    CLOUD_COOLDOWN_S = float(os.getenv("CLOUD_COOLDOWN_S", os.getenv("HF_COOLDOWN_S", "300")))

    # Fall back to the local Ollama model when Hugging Face fails (no network in the field).
    LLM_FALLBACK = os.getenv("LLM_FALLBACK", "1") != "0"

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

    # incident extraction returns more fields (places, translation)
    INCIDENT_MAX_OUTPUT_TOKENS = 512

    KEEP_ALIVE = "30m"


config = SemanticConfig()