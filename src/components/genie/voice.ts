"use client";

// Voice ordering with what the browser already has: speech recognition for
// talking to Genie and speech synthesis for hearing its replies. No audio is
// sent to our server; the browser turns speech into text, and that text goes
// through the same chat as a typed message, so every rule still applies.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// ---------- plain functions (unit tested) ----------

export type VoiceLanguage = "en-IN" | "hi-IN";
export const VOICE_LANGUAGES: { code: VoiceLanguage; label: string }[] = [
  { code: "en-IN", label: "English" },
  { code: "hi-IN", label: "Hindi" },
];

export function isVoiceLanguage(value: unknown): value is VoiceLanguage {
  return VOICE_LANGUAGES.some((language) => language.code === value);
}

/** Turn a chat reply into something pleasant to hear: no markdown signs, and money read as rupees. */
export function speakableText(text: string): string {
  return text
    .replace(/\*\*|__|`/g, "") // bold and code marks
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "") // list bullets and numbers
    .replace(/(?:₹|Rs\.?)\s*(\d+(?:,\d+)*(?:\.\d+)?)/gi, "$1 rupees")
    .replace(/(\d)\s*[x×]\s+/g, "$1 ") // "2 x Dosa" is read as "2 Dosa"
    .replace(/\bord_[a-z0-9]+\b/gi, "") // nobody wants an order id read out
    .replace(/Order ID:\s*/gi, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * Cut a reply into short pieces, one sentence or line each.
 * Chrome stops reading in the middle of one long piece of text, and short
 * pieces also let "stop" take effect sooner.
 */
export function speechChunks(text: string, limit = 180): string[] {
  const chunks: string[] = [];
  const sentences = text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?।])\s+/)) // a sentence ends at a full stop followed by a space, so "286.50" stays whole
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  for (const sentence of sentences) {
    let rest = sentence;
    // A sentence longer than the limit is cut at the last comma or space before it.
    while (rest.length > limit) {
      const head = rest.slice(0, limit);
      const cut = Math.max(head.lastIndexOf(", ") + 1, 0) || head.lastIndexOf(" ");
      const at = cut > 0 ? cut : limit;
      chunks.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) chunks.push(rest);
  }
  return chunks;
}

/** Hindi written in its own script is read by a Hindi voice; everything else by an Indian English one. */
export function spokenLanguage(text: string): VoiceLanguage {
  const hindiLetters = text.match(/[\u0900-\u097F]/g)?.length ?? 0;
  const latinLetters = text.match(/[A-Za-z]/g)?.length ?? 0;
  return hindiLetters > latinLetters ? "hi-IN" : "en-IN";
}

const STOP_PHRASES = new Set([
  "stop",
  "stop listening",
  "stop it",
  "that's all",
  "thats all",
  "that is all",
  "goodbye",
  "bye",
  "bas",
  "bas karo",
  "band karo",
  "बस",
  "बस करो",
  "बंद करो",
  "रुको",
]);

/** In a hands-free conversation, is this the customer ending it? Only whole phrases count, so "stop adding rice" is still a message. */
export function isStopPhrase(text: string): boolean {
  const said = text
    .toLowerCase()
    .replace(/[.!?,।]/g, "")
    .replace(/’/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return STOP_PHRASES.has(said);
}

type VoiceChoice = { lang: string; name: string; default?: boolean };

/** The best installed voice for a language: the natural-sounding ones first, then any voice of that language. */
export function pickVoice<V extends VoiceChoice>(voices: V[], language: VoiceLanguage): V | null {
  const same = (voice: V) => voice.lang.replace("_", "-").toLowerCase() === language.toLowerCase();
  const family = (voice: V) => voice.lang.toLowerCase().startsWith(language.slice(0, 2));
  const natural = (voice: V) => /natural|google|online/i.test(voice.name);
  return (
    voices.find((voice) => same(voice) && natural(voice)) ??
    voices.find(same) ??
    voices.find((voice) => family(voice) && natural(voice)) ??
    voices.find(family) ??
    null
  );
}

// ---------- the browser side ----------

// The parts of the browser's speech recognition that this file uses.
// Chrome and Safari only offer it under the "webkit" name.
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionMaker = new () => Recognition;

function recognitionMaker(): RecognitionMaker | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionMaker; webkitSpeechRecognition?: RecognitionMaker };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Browser support does not change while the page is open, so there is nothing to subscribe to. */
const neverChanges = () => () => {};

const HEARING_PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked for this site. Allow it in the browser's site settings.",
  "service-not-allowed": "The microphone is blocked for this site. Allow it in the browser's site settings.",
  "no-speech": "I did not hear anything. Press Speak to try again.",
  "audio-capture": "No microphone was found.",
  "language-not-supported": "This browser cannot listen in that language. Choose English.",
  network: "Speech recognition needs an internet connection.",
};

type VoiceOptions = {
  /** The language to listen in. */
  language: VoiceLanguage;
  /** The words heard so far, while the customer is still talking. */
  whileListening: (text: string) => void;
  /** The finished sentence. */
  onHeard: (text: string) => void;
  /** Listening ended and nothing was said. */
  onSilence?: () => void;
};

/** Listening and speaking for the chat page. */
export function useVoice({ language, whileListening, onHeard, onSilence }: VoiceOptions) {
  // What the browser supports is only known in the browser: on the server both are "no".
  const canListen = useSyncExternalStore(neverChanges, () => recognitionMaker() !== null, () => false);
  const canSpeak = useSyncExternalStore(neverChanges, () => "speechSynthesis" in window, () => false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  // Each reply read aloud gets a number. Stopping, or a newer reply, moves the
  // number on, and pieces of an older reply then know they are out of date.
  const speechRun = useRef(0);
  // The latest settings and callbacks, so a recognition that is already running uses the current ones.
  const latest = useRef({ language, whileListening, onHeard, onSilence });
  useEffect(() => {
    latest.current = { language, whileListening, onHeard, onSilence };
  });

  useEffect(() => {
    // Chrome loads its list of voices only after it is first asked for.
    if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
    // Leaving the page: stop listening and stop talking.
    return () => {
      recognition.current?.abort();
      speechRun.current += 1;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    speechRun.current += 1;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  /** Read a reply aloud, sentence by sentence. `whenDone` runs only if it was read to the end. */
  const speak = useCallback((text: string, whenDone?: () => void) => {
    const chunks = "speechSynthesis" in window ? speechChunks(speakableText(text)) : [];
    if (chunks.length === 0) {
      whenDone?.();
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel(); // a new reply replaces one still being read
    const run = ++speechRun.current;
    const voices = synth.getVoices();
    setSpeaking(true);
    chunks.forEach((chunk, index) => {
      const utterance = new SpeechSynthesisUtterance(chunk);
      const wanted = spokenLanguage(chunk);
      const voice = pickVoice(voices, wanted);
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang ?? wanted;
      if (index === chunks.length - 1) {
        const finished = () => {
          if (speechRun.current !== run) return; // stopped, or replaced by a newer reply
          setSpeaking(false);
          whenDone?.();
        };
        utterance.onend = finished;
        utterance.onerror = finished;
      }
      synth.speak(utterance);
    });
  }, []);

  const startListening = useCallback(() => {
    const Maker = recognitionMaker();
    if (!Maker || recognition.current) return;
    stopSpeaking(); // do not let Genie's own voice be heard as the customer
    setProblem(null);
    const session = new Maker();
    session.lang = latest.current.language; // Indian English also copes with common Hinglish
    session.interimResults = true;
    session.continuous = false; // one sentence, then it stops by itself
    let heard = "";
    session.onresult = (event) => {
      heard = "";
      for (let i = 0; i < event.results.length; i++) heard += event.results[i][0].transcript;
      latest.current.whileListening(heard);
    };
    session.onerror = (event) => {
      if (event.error !== "aborted") setProblem(HEARING_PROBLEMS[event.error] ?? "I could not hear that. Press Speak to try again.");
    };
    session.onend = () => {
      setListening(false);
      recognition.current = null;
      // Pressing Stop can end the session before the browser marks the words
      // as final, so whatever was heard last is what gets sent.
      const said = heard.trim();
      if (said) latest.current.onHeard(said);
      else latest.current.onSilence?.();
    };
    recognition.current = session;
    setListening(true);
    try {
      session.start();
    } catch {
      recognition.current = null;
      setListening(false);
      setProblem("The microphone could not be started. Press Speak to try again.");
    }
  }, [stopSpeaking]);

  const stopListening = useCallback(() => recognition.current?.stop(), []);

  /** Drop what is being heard without sending it. */
  const cancelListening = useCallback(() => {
    const session = recognition.current;
    if (!session) return;
    session.onresult = null;
    session.onend = null;
    session.abort();
    recognition.current = null;
    setListening(false);
  }, []);

  return { canListen, canSpeak, listening, speaking, problem, startListening, stopListening, cancelListening, speak, stopSpeaking };
}
