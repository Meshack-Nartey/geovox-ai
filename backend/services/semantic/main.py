from fastapi import FastAPI, HTTPException

from services.semantic.config import config
from services.semantic.engine import semantic_engine
from services.semantic.schemas import (
    RepairRequest,
    RepairResponse,
    IncidentRequest,
    IncidentResponse,
    SemanticRequest,
    SemanticResponse
)


app = FastAPI(
    title=config.SERVICE_NAME,
    version=config.SERVICE_VERSION,
    description="GeoVox NLU service: Mistral on Hugging Face Inference Providers, with a local Ollama fallback."
)


@app.get("/")
def root():

    return {
        "service": config.SERVICE_NAME,
        "version": config.SERVICE_VERSION
    }


@app.get("/health")
def health():

    status = semantic_engine.status()

    if status is None:
        raise HTTPException(
            status_code=503,
            detail="LLM unavailable (Hugging Face and local Ollama)"
        )

    return status


@app.post(
    "/v1/analyze",
    response_model=SemanticResponse
)
def analyze(request: SemanticRequest):

    try:
        return semantic_engine.analyze(
            request.text
        )

    except Exception as error:

        print(f"Semantic error: {error}")

        raise HTTPException(
            status_code=500,
            detail="Semantic analysis failed"
        )


@app.post(
    "/v1/incident",
    response_model=IncidentResponse
)
def incident(request: IncidentRequest):
    """
    GeoVox incident / command extraction: category, severity, places
    (exact spans), command intent and assignee callsign.
    """

    try:
        return semantic_engine.extract_incident(
            request.text,
            request.language,
            request.callsigns
        )

    except Exception as error:

        print(f"Incident extraction error: {error}")

        raise HTTPException(
            status_code=500,
            detail="Incident extraction failed"
        )


@app.post(
    "/v1/repair",
    response_model=RepairResponse
)
def repair(request: RepairRequest):
    """
    Fix speech-recognition errors in a transcript (misheard command words and
    place names), keeping its meaning. Returns the original text when unsure.
    """

    try:
        return semantic_engine.repair_transcript(
            request.text,
            request.language,
            request.callsigns,
            request.places,
            request.alternative
        )

    except Exception as error:

        print(f"Transcript repair error: {error}")

        raise HTTPException(
            status_code=500,
            detail="Transcript repair failed"
        )
