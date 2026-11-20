from fastapi import FastAPI, HTTPException

from services.semantic.config import config
from services.semantic.engine import semantic_engine
from services.semantic.schemas import (
    SemanticRequest,
    SemanticResponse
)


app = FastAPI(
    title=config.SERVICE_NAME,
    version=config.SERVICE_VERSION,
    description="Local general-purpose NLU service."
)


@app.get("/")
def root():

    return {
        "service": config.SERVICE_NAME,
        "version": config.SERVICE_VERSION
    }


@app.get("/health")
def health():

    try:
        semantic_engine.client.show(config.LLM_MODEL)

        return {
            "status": "healthy",
            "provider": "ollama",
            "model": config.LLM_MODEL
        }

    except Exception:
        raise HTTPException(
            status_code=503,
            detail="LLM unavailable"
        )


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