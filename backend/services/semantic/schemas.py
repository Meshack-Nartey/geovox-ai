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

# ---------------------------------------------------------------------------
# Incident extraction (GeoVox field reports & commands) — POST /v1/incident
# ---------------------------------------------------------------------------

IncidentCategory = Literal[
    "flooding",
    "blockage",
    "fire",
    "medical",
    "infrastructure",
    "shelter",
    "hazard",
    "sighting",
    "maritime",
    "aviation",
    "cyber",
    "unknown"
]


# Operational environment of the incident (the six GeoVox map domains)
IncidentDomain = Literal[
    "land",
    "maritime",
    "air",
    "space",
    "cyber",
    "forest"
]


class IncidentRequest(BaseModel):

    text: str = Field(
        min_length=1,
        max_length=2000
    )

    # BCP-47 / ISO-639-1 hint of the spoken language, e.g. "fr-FR" or "fr"
    language: str | None = Field(default=None, max_length=16)

    # Registered unit callsigns, so commands can name an assignee ("BRAVO-4")
    callsigns: list[str] = Field(default_factory=list, max_length=300)


class IncidentPlace(BaseModel):

    # exact substring of the input text naming a place
    text: str

    # "named" = proper name ("Gare de Lyon"); "generic" = "the central hospital"
    kind: Literal["named", "generic"]

    # true for streets / roads / bridges / quays
    road: bool

    # correct official spelling when speech recognition misheard a named place
    # ("Gal-Lau-Flandre" → "Gare Lille-Flandres, Lille"); null when unsure or already correct
    normalized: str | None = None


class IncidentResult(BaseModel):

    # report = describes a situation; command = tells a unit to go somewhere
    intent: Literal["report", "command", "other"]

    category: IncidentCategory

    domain: IncidentDomain

    severity: Literal["low", "moderate", "high", "critical"]

    relation: Literal["between", "toward", "near", "at", "along", "none"]

    places: list[IncidentPlace]

    # callsign of the unit being commanded (must be one of the supplied callsigns)
    assignee_callsign: str | None

    # the speaker is unsure about the location
    hedged: bool

    summary: str

    # English translation when the text is not English, else null
    translation_en: str | None

    requires_clarification: bool


class IncidentResponse(BaseModel):

    original_text: str

    result: IncidentResult

    model: str

    inference_time: float

    output_tokens: int

    tokens_per_second: float


class RepairRequest(BaseModel):

    text: str = Field(min_length=1, max_length=2000)

    # ISO-639-1 / BCP-47 hint of the spoken language
    language: str | None = Field(default=None, max_length=16)

    # Registered unit callsigns ("BRAVO-4") the speaker may have said
    callsigns: list[str] = Field(default_factory=list, max_length=300)

    # Place names near the speaker or on their map
    places: list[str] = Field(default_factory=list, max_length=200)

    # What a second, independent recogniser (the browser's live captions) heard, if any
    alternative: str | None = Field(default=None, max_length=2000)


class RepairResult(BaseModel):

    # the transcript with speech-recognition errors fixed, meaning unchanged
    corrected: str


class RepairResponse(BaseModel):

    original_text: str
    text: str
    changed: bool
    model: str
    inference_time: float
