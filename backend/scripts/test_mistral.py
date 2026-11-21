import os
import time

from dotenv import load_dotenv
from ollama import Client

load_dotenv()

MODEL = os.getenv(
    "LLM_MODEL",
    "mistral:7b-instruct-v0.3-q4_K_M"
)

client = Client(
    host=os.getenv(
        "LLM_BASE_URL",
        "http://127.0.0.1:11434"
    )
)

print("===== GEOVOX LOCAL LLM TEST =====")
print(f"Model: {MODEL}")

start = time.perf_counter()

response = client.chat(
    model=MODEL,
    messages=[
        {
            "role": "system",
            "content": "You are a concise text analysis assistant."
        },
        {
            "role": "user",
            "content": (
                "Explain the difference between speech "
                "recognition and natural language understanding."
            )
        }
    ],
    options={
        "temperature": 0.1,
        "num_ctx": 2048
    },
    stream=False,
    keep_alive="30m"
)

elapsed = time.perf_counter() - start

print("\n===== RESPONSE =====")
print(response.message.content)

print("\n===== PERFORMANCE =====")
print(f"Total latency: {elapsed:.3f}s")

if response.load_duration:
    print(
        f"Model loading: "
        f"{response.load_duration / 1e9:.3f}s"
    )

if response.prompt_eval_count:
    print(
        f"Input tokens: "
        f"{response.prompt_eval_count}"
    )

if response.eval_count:
    print(f"Output tokens: {response.eval_count}")

if response.eval_duration and response.eval_count:
    generation_speed = (
        response.eval_count /
        (response.eval_duration / 1e9)
    )

    print(
        f"Generation speed: "
        f"{generation_speed:.2f} tokens/s"
    )

print("===============================")
