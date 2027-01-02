/** A final question already offered before seven minutes can receive one reply. */
export const FINAL_ANSWER_GRACE_MS = 20_000;
/** Maximum size of a single captured utterance, independent of the interview clock. */
export const AUDIO_LIMIT_SECONDS = 60;
export const AVA_CLOSING_LINE = "Thank you for sharing that with me. That’s the end of our interview. Let’s review everything you’ve told me.";

type VoiceState = {
  mode: string;
  semantic: boolean;
  audio: boolean;
  liveInterview?: boolean;
  voiceCheck?: boolean;
  finalAnswerUntil?: string | null;
  revision: number;
  memory: { done: boolean; question: string; turns: readonly unknown[] };
  receipts: readonly { mode: string; outcome: string }[];
};

/** Never infer extra time from the device clock or extend another interview mode. */
export function voiceAnswerDeadline(session: VoiceState, hardEnd: number) {
  if (!session.liveInterview || session.voiceCheck || session.mode !== "voice" ||
      !session.semantic || !session.audio || session.memory.done ||
      !session.memory.question.trim() || !session.finalAnswerUntil) return hardEnd;
  const offered = Date.parse(session.finalAnswerUntil);
  // A question approved before the deadline can arrive just after it. The
  // server anchors this one-off offer to its receipt, including that delay.
  return offered > hardEnd ? offered : hardEnd;
}

/** Only a newly committed voice answer may trigger an on-device replacement.
 * The provider's unverified audio is withheld, so speak the saved script once.
 * Old receipts, reloading, transcription failures and lost consent are inert. */
export function localVoiceReply(previous: VoiceState, next: VoiceState) {
  const receipt = next.receipts.at(-1);
  if (!next.liveInterview || next.voiceCheck || next.mode !== "voice" || !next.audio || !next.semantic ||
      next.revision !== previous.revision + 1 || next.memory.turns.length !== previous.memory.turns.length + 1 ||
      receipt?.mode !== "voice" || !["speech_drift", "audio_interrupted"].includes(receipt.outcome)) return "";
  return next.memory.done ? AVA_CLOSING_LINE : next.memory.question.trim();
}
