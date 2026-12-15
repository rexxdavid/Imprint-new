import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fixedVoiceLines, voiceHash } from "../src/lib/voice-lines";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "public/voice/lines");
const manifestPath = join(root, "public/voice/manifest.json");

mkdirSync(dir, { recursive: true });

const lines = fixedVoiceLines();
const previous = existsSync(manifestPath)
  ? (JSON.parse(readFileSync(manifestPath, "utf8")) as { lines: Record<string, { file: string; text: string }> })
  : { lines: {} };

async function main() {
  const { KokoroTTS } = await import("kokoro-js");
  let tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
  const manifest: { lines: Record<string, { file: string; text: string }> } = { lines: {} };
  let made = 0;
  let sinceLoad = 0;
  for (const text of lines) {
    const hash = voiceHash(text);
    const file = `lines/${hash.slice(0, 16)}.mp3`;
    const target = join(root, "public/voice", file);
    const same = previous.lines[hash]?.text === text && existsSync(target);
    if (!same) {
      if (sinceLoad >= 1) {
        tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
        sinceLoad = 0;
      }
      const raw = await tts.generate(text, { voice: "af_heart" });
      sinceLoad += 1;
      const samples = raw.audio;
      const rate = raw.sampling_rate || 24000;
      const pcm = Buffer.alloc(samples.length * 2);
      for (let i = 0; i < samples.length; i++) {
        const value = samples[i];
        const clamped = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
        pcm.writeInt16LE(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, i * 2);
      }
      const wav = join(dir, `${hash.slice(0, 16)}.wav`);
      const header = Buffer.alloc(44);
      header.write("RIFF", 0);
      header.writeUInt32LE(36 + pcm.length, 4);
      header.write("WAVE", 8);
      header.write("fmt ", 12);
      header.writeUInt32LE(16, 16);
      header.writeUInt16LE(1, 20);
      header.writeUInt16LE(1, 22);
      header.writeUInt32LE(rate, 24);
      header.writeUInt32LE(rate * 2, 28);
      header.writeUInt16LE(2, 32);
      header.writeUInt16LE(16, 34);
      header.write("data", 36);
      header.writeUInt32LE(pcm.length, 40);
      writeFileSync(wav, Buffer.concat([header, pcm]));
      const encoded = spawnSync("ffmpeg", ["-y", "-i", wav, "-ar", "44100", "-ac", "1", "-codec:a", "libmp3lame", "-q:a", "5", target], { stdio: "pipe" });
      unlinkSync(wav);
      if (encoded.status !== 0) throw new Error(encoded.stderr.toString() || "ffmpeg failed");
      made += 1;
      console.log(`voiced ${made}`);
    }
    manifest.lines[hash] = { file, text };
  }
  writeFileSync(manifestPath, JSON.stringify({ voice: "af_heart", limits: "proxy-ip", desk: "strict", ...manifest }));
  console.log(`manifest ${Object.keys(manifest.lines).length} lines, generated ${made}`);
}

main();
