"""Guardrails for the transcript-repair step: accept a fix, never a rewrite."""

MIN_LENGTH_RATIO = 0.5
MAX_LENGTH_RATIO = 1.8
MAX_EXTRA_WORDS = 6


def accept_repair(original: str, corrected: str | None) -> str:
    """Return the corrected transcript if it is a plausible fix of the original, else the original."""
    original = original.strip()
    fixed = (corrected or "").strip().strip('"').strip()
    if not fixed or not original:
        return original
    ratio = len(fixed) / len(original)
    if not MIN_LENGTH_RATIO <= ratio <= MAX_LENGTH_RATIO:
        return original
    if len(fixed.split()) - len(original.split()) > MAX_EXTRA_WORDS:
        return original
    return fixed
