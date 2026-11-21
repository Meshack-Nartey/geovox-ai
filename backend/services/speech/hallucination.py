"""Filter text Whisper invents for silence or background noise."""

# Whisper invents text for silence or noise, mostly at the end of a clip. Groq's verbose_json
# reports per-segment confidence: drop segments that are probably not speech, or that loop.
NO_SPEECH_PROB = 0.5        # with a low avg_logprob: probably not speech
LOW_LOGPROB = -0.8
VERY_LOW_LOGPROB = -1.2     # on its own: the model is guessing
MAX_COMPRESSION_RATIO = 2.4  # repeated text ("thank you thank you thank you …")

# Stock phrases Whisper produces from silence (its training data was full of subtitles).
_STOCK_PHRASES = (
    "thank you for watching", "thanks for watching", "please subscribe", "subtitles by",
    "sous-titres réalisés par", "sous-titrage", "merci d'avoir regardé", "untertitel",
)


def _is_hallucinated(sg: dict) -> bool:
    text = str(sg.get("text", "")).strip().lower()
    if not text or any(p in text for p in _STOCK_PHRASES):
        return True
    no_speech = float(sg.get("no_speech_prob") or 0)
    logprob = float(sg.get("avg_logprob") or 0)
    ratio = float(sg.get("compression_ratio") or 0)
    return (
        (no_speech > NO_SPEECH_PROB and logprob < LOW_LOGPROB)
        or logprob < VERY_LOW_LOGPROB
        or ratio > MAX_COMPRESSION_RATIO
    )


def clean_segments(raw: list[dict], text: str) -> tuple[list[dict], str]:
    """Drop hallucinated segments; returns the kept segments and the rebuilt text."""
    kept = [sg for sg in raw if not _is_hallucinated(sg)]
    if len(kept) == len(raw):
        return raw, text.strip()
    return kept, " ".join(str(sg.get("text", "")).strip() for sg in kept).strip()
