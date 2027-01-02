/** A missing reply never triggers another provider request. Use an installed
 * English voice only. If unavailable, the approved text stays on screen. */
export function playAvaOnDevice(line: string, signal: AbortSignal): Promise<boolean> {
  if (!line.trim() || signal.aborted || typeof window === "undefined" || document.hidden) return Promise.resolve(false);
  return new Promise(resolve => {
    const speech = window.speechSynthesis;
    let utterance: SpeechSynthesisUtterance | undefined;
    let timeout: number | undefined;
    let settled = false;
    function finish(played: boolean, cancel = false) {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", stop);
      window.clearTimeout(timeout);
      if (utterance) {
        utterance.onend = utterance.onerror = null;
        if (cancel) speech.cancel();
      }
      resolve(played);
    }
    function stop() { finish(false, true); }
    try {
      if (!speech || speech.speaking || speech.pending) return finish(false);
      const voice = speech.getVoices().find(v => v.localService && /^en(?:[-_]|$)/i.test(v.lang));
      if (!voice) return finish(false);
      utterance = new SpeechSynthesisUtterance(line);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      signal.addEventListener("abort", stop, { once: true });
      timeout = window.setTimeout(stop, Math.max(15_000, line.length * 130));
      speech.speak(utterance);
    } catch { finish(false); }
  });
}
