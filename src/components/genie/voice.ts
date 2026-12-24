"use client";

// Voice ordering with what the browser already has: speech recognition for
// talking to Genie and speech synthesis for hearing its replies. No audio is
// sent to our server; the browser turns speech into text, and that text goes
// through the same chat as a typed message, so every rule still applies.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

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
  "no-speech": "I did not hear anything. Try again.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection.",
};

/**
 * Listening and speaking for the chat page.
 * `whileListening` gets the words heard so far; `onHeard` gets the final sentence.
 */
export function useVoice({ whileListening, onHeard }: { whileListening: (text: string) => void; onHeard: (text: string) => void }) {
  // What the browser supports is only known in the browser: on the server both are "no".
  const canListen = useSyncExternalStore(neverChanges, () => recognitionMaker() !== null, () => false);
  const canSpeak = useSyncExternalStore(neverChanges, () => "speechSynthesis" in window, () => false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  // The latest callbacks, so a recognition that is already running calls the current ones.
  const callbacks = useRef({ whileListening, onHeard });
  useEffect(() => {
    callbacks.current = { whileListening, onHeard };
  });

  // Leaving the page: stop listening and stop talking.
  useEffect(() => {
    return () => {
      recognition.current?.abort();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const speak = useCallback((text: string) => {
    if (!("speechSynthesis" in window)) return;
    const words = speakableText(text);
    if (!words) return;
    window.speechSynthesis.cancel(); // a new reply replaces one still being read
    const utterance = new SpeechSynthesisUtterance(words);
    const voices = window.speechSynthesis.getVoices();
    // An Indian English voice says the dish and restaurant names best; otherwise the browser's default.
    const voice = voices.find((v) => v.lang === "en-IN") ?? voices.find((v) => v.lang.startsWith("en"));
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? "en-IN";
    window.speechSynthesis.speak(utterance);
  }, []);

  const startListening = useCallback(() => {
    const Maker = recognitionMaker();
    if (!Maker) return;
    stopSpeaking(); // do not let Genie's own voice be heard as the customer
    setProblem(null);
    const session = new Maker();
    session.lang = "en-IN"; // Indian English, which also copes with common Hinglish
    session.interimResults = true;
    session.continuous = false; // one sentence, then it stops by itself
    let finalText = "";
    session.onresult = (event) => {
      let heard = "";
      for (let i = 0; i < event.results.length; i++) heard += event.results[i][0].transcript;
      const last = event.results[event.results.length - 1];
      if (last?.isFinal) finalText = heard.trim();
      callbacks.current.whileListening(heard);
    };
    session.onerror = (event) => {
      if (event.error !== "aborted") setProblem(HEARING_PROBLEMS[event.error] ?? "I could not hear that. Try again.");
    };
    session.onend = () => {
      setListening(false);
      recognition.current = null;
      if (finalText) callbacks.current.onHeard(finalText);
    };
    recognition.current = session;
    setListening(true);
    session.start();
  }, [stopSpeaking]);

  const stopListening = useCallback(() => recognition.current?.stop(), []);

  return { canListen, canSpeak, listening, problem, startListening, stopListening, speak, stopSpeaking };
}
