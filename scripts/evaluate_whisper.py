from jiwer import wer, cer, process_words
import re


def normalize(text):
    text = text.lower()
    text = re.sub(r"[^\w\s']", "", text)
    return " ".join(text.split())


reference = """
Hello, this is the first test of the GeoVox speech
recognition engine. We are evaluating multilingual
speech transcription.
"""

prediction = """
Hello, this is the first test of the Geobux speech
recognition engine. We are evaluating what's in the
speech transcription.
"""

reference = normalize(reference)
prediction = normalize(prediction)

word_error = wer(reference, prediction)
char_error = cer(reference, prediction)

result = process_words(reference, prediction)

print("===== ACCURACY EVALUATION =====")
print(f"Word Error Rate: {word_error * 100:.2f}%")
print(f"Character Error Rate: {char_error * 100:.2f}%")
print(f"Substitutions: {result.substitutions}")
print(f"Insertions: {result.insertions}")
print(f"Deletions: {result.deletions}")
print(f"Correct words: {result.hits}")
