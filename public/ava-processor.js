// Downmixing happens at the AudioWorkletNode input. Keep fractional sample
// boundaries across render blocks, including on 44.1 kHz audio devices.
class AvaRecorder extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.remaining = processorOptions.samples;
    this.weight = 0;
    this.sum = 0;
    this.packet = new DataView(new ArrayBuffer(480)); // 10 ms of mono PCM16
    this.offset = 0;
    this.energy = 0;
  }

  process(inputs) {
    const mono = inputs[0][0];
    if (!mono) return true;
    for (let i = 0; i < mono.length; i++) {
      let left = 24000;
      while (left > 0) {
        const weight = Math.min(left, sampleRate - this.weight);
        this.sum += mono[i] * weight;
        this.weight += weight;
        left -= weight;
        if (this.weight < sampleRate) continue;

        const value = this.sum / sampleRate;
        this.sum = this.weight = 0;
        this.energy += value * value;
        this.packet.setInt16(this.offset, Math.max(-32768, Math.min(32767, Math.round(value * 32768))), true);
        this.offset += 2;
        this.remaining--;
        if (this.offset === this.packet.byteLength || !this.remaining) {
          const bytes = new Uint8Array(this.packet.buffer, 0, this.offset);
          const rms = Math.sqrt(this.energy / (this.offset / 2));
          this.port.postMessage({ bytes, rms, capturedAt: typeof currentTime === "number" ? currentTime - .01 : 0 }, [bytes.buffer]);
          if (!this.remaining) return false;
          this.packet = new DataView(new ArrayBuffer(480));
          this.offset = this.energy = 0;
        }
      }
    }
    // Leave the output silent. Never monitor the microphone on speakers.
    return true;
  }
}

registerProcessor("ava-recorder", AvaRecorder);
