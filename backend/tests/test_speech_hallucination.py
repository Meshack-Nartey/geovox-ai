from services.speech.hallucination import clean_segments


def seg(text, no_speech=0.01, logprob=-0.2, ratio=1.2):
    return {"text": text, "no_speech_prob": no_speech, "avg_logprob": logprob, "compression_ratio": ratio}


def test_keeps_clear_speech_unchanged():
    raw = [seg(" Route me to Lille-Flandres station.")]
    kept, text = clean_segments(raw, " Route me to Lille-Flandres station.")
    assert kept == raw
    assert text == "Route me to Lille-Flandres station."


def test_drops_trailing_noise_segment():
    raw = [seg(" Route me to Lille-Flandres station."), seg(" You take the T and have your plug.", no_speech=0.7, logprob=-1.0)]
    kept, text = clean_segments(raw, "ignored")
    assert len(kept) == 1
    assert text == "Route me to Lille-Flandres station."


def test_drops_stock_subtitle_phrase():
    _, text = clean_segments([seg(" Fire at Gare du Nord."), seg(" Thank you for watching!")], "ignored")
    assert text == "Fire at Gare du Nord."


def test_drops_repetition_loop():
    _, text = clean_segments([seg(" Flooding on the quay."), seg(" station station station", ratio=3.1)], "ignored")
    assert text == "Flooding on the quay."


def test_keeps_low_confidence_speech_that_is_not_silence():
    raw = [seg(" BRAVO-4, go to the town hall.", no_speech=0.1, logprob=-0.9)]
    kept, _ = clean_segments(raw, " BRAVO-4, go to the town hall.")
    assert kept == raw
