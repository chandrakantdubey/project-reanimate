import json, sys, soundfile as sf
from kokoro_onnx import Kokoro
base = sys.argv[1]
k = Kokoro(f"{base}/kokoro-v1.0.fp16.onnx", f"{base}/voices-v1.0.bin")
total = 0.0
for seg in json.load(open("video/script/narration.json")):
    samples, sr = k.create(seg["text"], voice="af_heart", speed=1.05, lang="en-us")
    sf.write(f"video/voice/{seg['id']}.wav", samples, sr)
    d = len(samples) / sr; total += d
    print(f"{seg['id']}: {d:.1f}s")
print(f"total: {total:.1f}s")
