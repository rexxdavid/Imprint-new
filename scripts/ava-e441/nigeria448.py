"""Offline synthetic Nigerian English challenge. No speaker reference or user recordings.
Model artifacts pinned by revision. Do not run third-party repository code.
"""
import torch
from transformers import SpeechT5Tokenizer, SpeechT5ForTextToSpeech, SpeechT5HifiGan, set_seed

torch.set_num_threads(2)
torch.set_num_interop_threads(1)
tokenizer=SpeechT5Tokenizer.from_pretrained("microsoft/speecht5_tts",revision="30fcde30f19b87502b8435427b5f5068e401d5f6")
model=SpeechT5ForTextToSpeech.from_pretrained("Ngadou/nigerian_accent_tts_en",revision="ce82cbb6cd6c471c97500b1dc8164e00a2b6c960",use_safetensors=True,trust_remote_code=False).eval()
vocoder=SpeechT5HifiGan.from_pretrained("microsoft/speecht5_hifigan",revision="bb6f429406e86a9992357a972c0698b22043307d",weights_only=True).eval()
embedding=torch.zeros((1,512))
from pathlib import Path
import array
import base64
import hashlib
import math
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
    voice="ng-speecht5"
    set_seed(555+index)
    ids=tokenizer(line.lower(),return_tensors="pt").input_ids
    with torch.inference_mode():
        waveform=model.generate_speech(ids,speaker_embeddings=embedding,vocoder=vocoder,maxlenratio=7.0)
    assert torch.isfinite(waveform).all() and waveform.abs().max()>0.01
    rate=16000
    samples=(waveform/waveform.abs().max()*29200).round().to(torch.int16).tolist()
    print("NG fixture",index,len(samples)/rate,flush=True)
    # Compress 12 kHz samples as signed log-amplitudes. The probe expands to 24 kHz PCM16.
    encoded = bytearray()
    for i in range(int(len(samples) * 12000 / rate)):
        p = i * rate / 12000
        a = int(p)
        v = (samples[a] * (1 - p + a) + samples[min(a+1,len(samples)-1)] * (p-a)) / 32768
        encoded.append(128 + int(math.copysign(round(127 * math.log1p(255 * abs(v)) / math.log(256)), v)))
    assert 10000 < len(encoded) < 170000
    blob = base64.b64encode(zlib.compress(encoded, 9)).decode()
    print("NG448 digest", index, voice, hashlib.sha256(blob.encode()).hexdigest(), len(encoded), len(blob))
    target = Path(__file__).with_name(f"nigeria{index}.b64")
    if target.exists():
        assert target.read_text().strip() == blob
    else:
        for start in range(0, len(blob), 3000):
            print("NG448 sample", index, blob[start:start+3000])
