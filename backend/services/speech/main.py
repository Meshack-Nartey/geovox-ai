import tempfile
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from starlette.concurrency import run_in_threadpool

from services.speech.config import config
from services.speech.engine import speech_engine
from services.speech.schemas import TranscriptionResponse


@asynccontextmanager
async def lifespan(app: FastAPI):

    # Cloud (SPEECH_PROVIDER=groq, SPEECH_FALLBACK=0): no local model to download or load.
    if speech_engine.local_enabled:
        speech_engine.load()

    yield

    speech_engine.model = None


app = FastAPI(
    title=config.SERVICE_NAME,
    version=config.SERVICE_VERSION,
    description="General-purpose GPU speech transcription API.",
    lifespan=lifespan
)


@app.get("/")
def root():

    return {
        "service": config.SERVICE_NAME,
        "version": config.SERVICE_VERSION,
        "status": "running"
    }


@app.get("/health")
def health():

    status = speech_engine.status()

    if status is None:
        raise HTTPException(
            status_code=503,
            detail="Model not ready"
        )

    return status


@app.post(
    "/v1/transcribe",
    response_model=TranscriptionResponse
)
async def transcribe(
    file: UploadFile = File(...),
    language: str | None = Form(None),
    prompt: str | None = Form(None)
):
    """
    Optional form fields (backward compatible):
      language — ISO-639-1 hint, e.g. "fr" (auto-detected when omitted)
      prompt   — vocabulary hint for Whisper, e.g. "BRAVO-4, ALPHA-2, Gare de Lyon"
    """

    temporary_path = None
    language = (language or "").strip().lower()[:2] or None
    prompt = (prompt or "").strip()[:500] or None

    try:
        content = await file.read(
            config.MAX_UPLOAD_SIZE + 1
        )

        if not content:
            raise HTTPException(
                status_code=400,
                detail="Empty audio file"
            )

        if len(content) > config.MAX_UPLOAD_SIZE:
            raise HTTPException(
                status_code=413,
                detail="Audio file exceeds upload limit"
            )

        suffix = Path(file.filename or "").suffix

        with tempfile.NamedTemporaryFile(
            suffix=suffix,
            delete=False
        ) as temporary_file:

            temporary_file.write(content)
            temporary_path = temporary_file.name

        result = await run_in_threadpool(
            speech_engine.transcribe,
            temporary_path,
            language,
            prompt
        )

        return result

    except HTTPException:
        raise

    except Exception as error:

        print(f"Transcription error: {error}")

        raise HTTPException(
            status_code=500,
            detail="Transcription failed"
        )

    finally:

        if temporary_path:
            Path(temporary_path).unlink(
                missing_ok=True
            )

        await file.close()
