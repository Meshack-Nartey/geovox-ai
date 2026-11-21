import gc
import csv
import re
import time
from pathlib import Path

from faster_whisper import WhisperModel
from jiwer import wer, cer


AI_ROOT = Path(__file__).resolve().parents[1]
AUDIO_PATH = str(AI_ROOT / "data/audio/test_english.wav")

REFERENCE = """
Hello, this is the first test of the GeoVox
speech recognition engine. We are evaluating
multilingual speech transcription.
"""

CONFIGURATIONS = [
    ("small", "float16"),
    ("medium", "float16"),
    ("large-v3-turbo", "float16"),
    ("small", "int8_float16"),
    ("medium", "int8_float16"),
    ("large-v3-turbo", "int8_float16"),
]


def normalize(text):
    text = text.lower()
    text = re.sub(r"[^\w\s']", "", text)
    return " ".join(text.split())


results = []

for model_name, precision in CONFIGURATIONS:

    print("\n" + "=" * 60)
    print(f"MODEL: {model_name}")
    print(f"PRECISION: {precision}")
    print("=" * 60)

    model = None

    try:
        start = time.perf_counter()

        model = WhisperModel(
            model_name,
            device="cuda",
            compute_type=precision,
            download_root=str(AI_ROOT / "models/whisper")
        )

        initialization_time = time.perf_counter() - start

        start = time.perf_counter()

        segments, info = model.transcribe(
            AUDIO_PATH,
            beam_size=5
        )

        segments = list(segments)

        inference_time = time.perf_counter() - start

        prediction = " ".join(
            segment.text.strip()
            for segment in segments
        )

        word_error = wer(
            normalize(REFERENCE),
            normalize(prediction)
        )

        char_error = cer(
            normalize(REFERENCE),
            normalize(prediction)
        )

        rtf = inference_time / info.duration

        result = {
            "model": model_name,
            "precision": precision,
            "device": "cuda",
            "audio_duration_s": info.duration,
            "initialization_s": initialization_time,
            "inference_s": inference_time,
            "rtf": rtf,
            "speedup": 1 / rtf,
            "wer_percent": word_error * 100,
            "cer_percent": char_error * 100,
            "language": info.language,
            "transcription": prediction
        }

        results.append(result)

        print("Transcription:", prediction)
        print(f"Initialization: {initialization_time:.3f}s")
        print(f"Inference: {inference_time:.3f}s")
        print(f"RTF: {rtf:.4f}")
        print(f"Speed: {1 / rtf:.2f}x")
        print(f"WER: {word_error * 100:.2f}%")
        print(f"CER: {char_error * 100:.2f}%")

    except Exception as error:
        print("Experiment failed:", error)

    finally:
        del model
        gc.collect()


output_path = Path("reports/whisper_benchmark.csv")
output_path.parent.mkdir(parents=True, exist_ok=True)

if results:
    with output_path.open("w", newline="") as file:
        writer = csv.DictWriter(
            file,
            fieldnames=results[0].keys()
        )

        writer.writeheader()
        writer.writerows(results)

    print("\nResults saved to:", output_path)
else:
    print("\nNo successful experiments.")
