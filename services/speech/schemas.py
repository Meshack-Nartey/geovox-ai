from pydantic import BaseModel


class TranscriptionSegment(BaseModel):
    start: float
    end: float
    text: str


class TranscriptionResponse(BaseModel):
    text: str
    language: str
    language_probability: float

    audio_duration: float
    inference_time: float
    real_time_factor: float

    model: str
    compute_type: str

    segments: list[TranscriptionSegment]
