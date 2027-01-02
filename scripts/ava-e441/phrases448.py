"""Rebuild the fictional audio input for the provider probe on Ubuntu 24.04.
Use eSpeak NG offline. No person, microphone, recording or cloud endpoint.
"""
from pathlib import Path
import array
import base64
import hashlib
import math
import subprocess
import sys
import tempfile
import wave
import zlib

# No hints or corrected spelling. Measure the transcription of the spoken words.
lines = [
    "Morrow Skin has not launched yet.",
    "We want three shops in five years. We have none today.",
    "Parcel Relay charges forty-five thousand naira a month in Ibadan.",
    "We start in Lagos. Ilorin is only a possibility.",
    "I would rather not discuss the founder's background.",
    "Keep the name, refine the logo and replace the packaging."
]
for index,line in enumerate(lines,1):
    voice = "en-gb" if index % 2 else "en-us"
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "fiction.wav"
        subprocess.run(["espeak-ng", "-v", voice, "-s", "155", "-w", str(path), line], check=True)
        with wave.open(str(path)) as w:
            assert w.getsampwidth() == 2 and w.getnchannels() == 1
            rate = w.getframerate()
            samples = array.array("h", w.readframes(w.getnframes()))
            if sys.byteorder != "little":
                samples.byteswap()
    # Compress 12 kHz samples as signed log-amplitudes. The probe expands to 24 kHz PCM16.
    encoded = bytearray()
    for i in range(int(len(samples) * 12000 / rate)):
        p = i * rate / 12000
        a = int(p)
        v = (samples[a] * (1 - p + a) + samples[min(a+1,len(samples)-1)] * (p-a)) / 32768
        encoded.append(128 + int(math.copysign(round(127 * math.log1p(255 * abs(v)) / math.log(256)), v)))
    assert 24000 < len(encoded) < 96000
    blob = base64.b64encode(zlib.compress(encoded, 9)).decode()
    print("E448 digest", index, voice, hashlib.sha256(blob.encode()).hexdigest(), len(encoded), len(blob))
    target = Path(__file__).with_name(f"phrase{index}.b64")
    if target.exists():
        assert target.read_text().strip() == blob
    else:
        for start in range(0, len(blob), 3000):
            print("E448 sample", index, blob[start:start+3000])
