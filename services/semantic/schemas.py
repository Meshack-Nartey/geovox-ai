from pydantic import BaseModel, Field
from typing import Literal


class SemanticRequest(BaseModel):

    text: str = Field(
        min_length=1,
        max_length=2000
    )


class SemanticResult(BaseModel):

    category: Literal[
        "question",
        "statement",
        "request",
        "feedback",
        "unknown"
    ]

    summary: str

    keywords: list[str]

    requires_clarification: bool


class SemanticResponse(BaseModel):

    original_text: str

    result: SemanticResult

    model: str

    inference_time: float

    output_tokens: int

    tokens_per_second: float