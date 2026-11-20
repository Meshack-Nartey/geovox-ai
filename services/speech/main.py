import tempfile
from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, UploadFile, HTTPException
from starlette.concurrency import run_in_threadpool

from services.speech.config import config
from services.speech.engine import speech_engine
from services.speech.schemas import TranscriptionResponse


@asynccontextmanager
async def lifespan(app: FastAPI):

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

    if speech_engine.model is None:
        raise HTTPException(
            status_code=503,
            detail="Model not ready"
        )

    return {
        "status": "healthy",
        "model": config.MODEL_NAME,
        "device": config.DEVICE,
        "compute_type": config.COMPUTE_TYPE,
        "model_loaded": True
    }


@app.post(
    "/v1/transcribe",
    response_model=TranscriptionResponse
)
async def transcribe(file: UploadFile = File(...)):

    temporary_path = None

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
            temporary_path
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
