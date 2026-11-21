import time
import uuid
import asyncio

from contextlib import asynccontextmanager

import httpx

from fastapi import (
    FastAPI,
    File,
    Form,
    UploadFile,
    HTTPException
)

from gateway.config import config
from gateway.schemas import (
    PipelineResponse,
    PipelinePerformance
)
from services.speech.schemas import TranscriptionResponse
from services.semantic.schemas import (
    RepairRequest,
    RepairResponse,
    IncidentRequest,
    IncidentResponse,
    SemanticResponse
)


@asynccontextmanager
async def lifespan(app: FastAPI):

    async with httpx.AsyncClient(
        timeout=config.REQUEST_TIMEOUT,
        trust_env=False
    ) as client:

        app.state.client = client
        yield


app = FastAPI(
    title=config.SERVICE_NAME,
    version=config.SERVICE_VERSION,
    lifespan=lifespan
)


@app.get("/")
def root():

    return {
        "service": config.SERVICE_NAME,
        "version": config.SERVICE_VERSION
    }


@app.get("/health")
async def health():

    client = app.state.client

    try:

        speech, semantic = await asyncio.gather(
            client.get(
                f"{config.SPEECH_URL}/health"
            ),
            client.get(
                f"{config.SEMANTIC_URL}/health"
            )
        )

        speech.raise_for_status()
        semantic.raise_for_status()

        return {
            "status": "healthy",
            "speech": speech.json(),
            "semantic": semantic.json()
        }

    except httpx.HTTPError as error:

        print(
            f"[Gateway Health Error] "
            f"{type(error).__name__}: {error!r}",
            flush=True
        )

        raise HTTPException(
            status_code=503,
            detail="An AI dependency is unavailable"
        )


@app.post(
    "/v1/process-audio",
    response_model=PipelineResponse
)
async def process_audio(
    file: UploadFile = File(...)
):

    request_id = str(uuid.uuid4())

    pipeline_start = time.perf_counter()

    client = app.state.client

    try:

        audio = await file.read(
            config.MAX_UPLOAD_SIZE + 1
        )

        if not audio:

            raise HTTPException(
                status_code=400,
                detail="Empty audio file"
            )

        if len(audio) > config.MAX_UPLOAD_SIZE:

            raise HTTPException(
                status_code=413,
                detail="Audio exceeds maximum upload size"
            )

        # Stage 1: Speech recognition

        start = time.perf_counter()

        speech_response = await client.post(
            f"{config.SPEECH_URL}/v1/transcribe",

            files={
                "file": (
                    file.filename or "audio.wav",
                    audio,
                    file.content_type
                    or "application/octet-stream"
                )
            }
        )

        speech_response.raise_for_status()

        transcription = (
            TranscriptionResponse.model_validate(
                speech_response.json()
            )
        )

        speech_latency = time.perf_counter() - start

        if not transcription.text.strip():

            raise HTTPException(
                status_code=422,
                detail="No speech detected"
            )

        # Stage 2: Semantic understanding

        start = time.perf_counter()

        semantic_response = await client.post(
            f"{config.SEMANTIC_URL}/v1/analyze",

            json={
                "text": transcription.text
            }
        )

        semantic_response.raise_for_status()

        semantic = SemanticResponse.model_validate(
            semantic_response.json()
        )

        semantic_latency = (
            time.perf_counter() - start
        )

        total_latency = (
            time.perf_counter() - pipeline_start
        )

        return PipelineResponse(

            request_id=request_id,

            transcription=transcription,

            semantic=semantic,

            performance=PipelinePerformance(
                speech_inference_s=(
                    transcription.inference_time
                ),
                semantic_inference_s=(
                    semantic.inference_time
                ),
                speech_request_s=speech_latency,
                semantic_request_s=semantic_latency,
                total_latency_s=total_latency
            )
        )

    except httpx.TimeoutException:

        raise HTTPException(
            status_code=504,
            detail="AI service timed out"
        )

    except httpx.HTTPError:

        raise HTTPException(
            status_code=502,
            detail="AI service request failed"
        )

    finally:

        await file.close()


# ---------------------------------------------------------------------------
# Component endpoints used by the GeoVox Hub (geovox-operator)
# ---------------------------------------------------------------------------


@app.get("/v1/status")
async def status():
    """Per-component health, so callers can use speech even if the LLM is down."""

    client = app.state.client

    async def probe(url: str):
        try:
            response = await client.get(f"{url}/health", timeout=5.0)
            return response.json() if response.status_code == 200 else None
        except httpx.HTTPError:
            return None

    speech, semantic = await asyncio.gather(
        probe(config.SPEECH_URL),
        probe(config.SEMANTIC_URL)
    )

    return {"speech": speech, "semantic": semantic}


@app.post(
    "/v1/transcribe",
    response_model=TranscriptionResponse
)
async def transcribe(
    file: UploadFile = File(...),
    language: str | None = Form(None),
    prompt: str | None = Form(None)
):
    """Speech-to-text only (Whisper). Optional language hint and vocabulary prompt."""

    client = app.state.client

    try:
        audio = await file.read(config.MAX_UPLOAD_SIZE + 1)

        if not audio:
            raise HTTPException(status_code=400, detail="Empty audio file")

        if len(audio) > config.MAX_UPLOAD_SIZE:
            raise HTTPException(status_code=413, detail="Audio exceeds maximum upload size")

        data = {}
        if language:
            data["language"] = language
        if prompt:
            data["prompt"] = prompt

        response = await client.post(
            f"{config.SPEECH_URL}/v1/transcribe",
            files={
                "file": (
                    file.filename or "audio.webm",
                    audio,
                    file.content_type or "application/octet-stream"
                )
            },
            data=data
        )

        response.raise_for_status()

        return TranscriptionResponse.model_validate(response.json())

    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Speech service timed out")

    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Speech service request failed")

    finally:
        await file.close()


@app.post(
    "/v1/repair",
    response_model=RepairResponse
)
async def repair(request: RepairRequest):
    """Transcript repair: fix misheard command words and place names (semantic service)."""

    client = app.state.client

    try:
        response = await client.post(
            f"{config.SEMANTIC_URL}/v1/repair",
            json=request.model_dump()
        )

        response.raise_for_status()

        return RepairResponse.model_validate(response.json())

    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Semantic service timed out")

    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Semantic service request failed")


@app.post(
    "/v1/incident",
    response_model=IncidentResponse
)
async def incident(request: IncidentRequest):
    """Incident / command extraction (Mistral via the semantic service)."""

    client = app.state.client

    try:
        response = await client.post(
            f"{config.SEMANTIC_URL}/v1/incident",
            json=request.model_dump()
        )

        response.raise_for_status()

        return IncidentResponse.model_validate(response.json())

    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Semantic service timed out")

    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Semantic service request failed")
