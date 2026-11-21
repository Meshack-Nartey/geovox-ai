from pydantic import BaseModel

from services.speech.schemas import TranscriptionResponse
from services.semantic.schemas import SemanticResponse


class PipelinePerformance(BaseModel):

    speech_inference_s: float
    semantic_inference_s: float

    speech_request_s: float
    semantic_request_s: float

    total_latency_s: float


class PipelineResponse(BaseModel):

    request_id: str

    transcription: TranscriptionResponse

    semantic: SemanticResponse

    performance: PipelinePerformance