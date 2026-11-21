import time
from pathlib import Path

from faster_whisper import WhisperModel

AI_ROOT = Path(__file__).resolve().parents[1]
audio_path = AI_ROOT / "data/audio/test_english.wav"

if not audio_path.exists():
    raise FileNotFoundError(audio_path)

print("Loading Whisper model...")

start = time.perf_counter()

model = WhisperModel(
    "small",
    device="cuda",
    compute_type="float16",
    download_root=str(AI_ROOT / "models/whisper")
)

load_time = time.perf_counter() - start

print(f"Model loading time: {load_time:.3f} seconds")
print("Transcribing audio...")

start = time.perf_counter()

segments, info = model.transcribe(
    str(audio_path),
    beam_size=5
)

segments = list(segments)

elapsed = time.perf_counter() - start

print("\n===== TRANSCRIPTION RESULT =====")

for segment in segments:
    print(segment.text.strip())

print("\n===== PERFORMANCE =====")

print(f"Audio duration: {info.duration:.3f} seconds")
print(f"Inference time: {elapsed:.3f} seconds")

if info.duration > 0:
    print(f"Real-time factor: {elapsed / info.duration:.4f}")

print("===============================")
