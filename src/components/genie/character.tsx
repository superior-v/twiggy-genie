"use client";

// Genie, drawn: a small robot with a genie's wisp for legs.
//
// It is one SVG made of flat shapes. The face changes with `mood` (CSS in
// globals.css switches which eyes and mouth are shown), the eyes follow the
// pointer, and pressing it makes it wave. Nothing here talks to the server;
// the chat page decides the mood from what is really happening.

import { useEffect, useRef, useState } from "react";

import type { Mood } from "./mood";

const ORANGE = "#ea580c";
const DEEP = "#c2410c";
const INK = "#1c1917";
const CREAM = "#fff7ed";

type Props = {
  mood?: Mood;
  /** Height in pixels. */
  size?: number;
  /** "head" draws only the head, for small places such as the top of the chat. */
  part?: "full" | "head";
  /** Let the eyes follow the pointer. */
  follow?: boolean;
  /** When given, the character is a button: pressing it waves and calls this. */
  onPoke?: () => void;
  /** Make it a button that only waves. For pages that have nothing to do on a press. */
  wave?: boolean;
  /** What a screen reader says for the button. */
  label?: string;
  className?: string;
};

export function GenieCharacter({ mood = "idle", size = 96, part = "full", follow = true, onPoke, wave = false, label = "Genie", className = "" }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [waving, setWaving] = useState(false);
  const pressable = wave || Boolean(onPoke);

  // The eyes look toward the pointer. The position goes straight into two CSS
  // variables on the SVG, so moving the mouse never re-renders React.
  useEffect(() => {
    const element = svg.current;
    if (!follow || !element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const look = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = element.getBoundingClientRect();
        const dx = event.clientX - (box.left + box.width / 2);
        const dy = event.clientY - (box.top + box.height * 0.35);
        const reach = Math.max(120, box.width * 2); // how far away the pointer must be for a full sideways look
        const clamp = (value: number) => Math.max(-1, Math.min(1, value));
        element.style.setProperty("--look-x", (clamp(dx / reach) * 3.5).toFixed(2));
        element.style.setProperty("--look-y", (clamp(dy / reach) * 3).toFixed(2));
      });
    };
    window.addEventListener("pointermove", look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", look);
    };
  }, [follow]);

  function poke() {
    setWaving(true);
    window.setTimeout(() => setWaving(false), 1000);
    onPoke?.();
  }

  const head = part === "head";
  const drawing = (
    <svg
      ref={svg}
      className={`genie ${pressable ? "" : className}`}
      data-mood={mood}
      data-wave={waving ? "on" : undefined}
      viewBox={head ? "10 0 100 84" : "0 0 120 150"}
      height={size}
      width={head ? (size * 100) / 84 : (size * 120) / 150}
      role={pressable || !label ? undefined : "img"}
      aria-label={pressable || !label ? undefined : label}
      aria-hidden={pressable || !label ? true : undefined}
    >
      {!head && <ellipse className="genie-shadow" cx="56" cy="146" rx="17" ry="2.6" fill={INK} opacity="0.1" />}
      <g className="genie-float">
        {!head && (
          <>
            {/* The body narrows into a wisp, as a genie's does. */}
            <path
              className="genie-tail"
              d="M38 78 C38 100 46 108 50 118 C53 126 50 134 42 140 C57 142 69 134 71 120 C73 108 82 100 82 78 Z"
              fill={ORANGE}
            />
            {/* A waiter's bow tie. */}
            <path d="M60 89 L49.5 83.5 V94.5 Z M60 89 L70.5 83.5 V94.5 Z" fill={CREAM} />
            <circle cx="60" cy="89" r="2.4" fill={DEEP} />
          </>
        )}

        {/* Antenna: the rings show while Genie is listening. */}
        <rect x="58.5" y="11" width="3" height="13" rx="1.5" fill={DEEP} />
        <circle className="genie-ring" cx="60" cy="9" r="5" fill="none" stroke={ORANGE} strokeWidth="1.5" />
        <circle className="genie-ring genie-ring-late" cx="60" cy="9" r="5" fill="none" stroke={ORANGE} strokeWidth="1.5" />
        <circle className="genie-bulb" cx="60" cy="9" r="5" fill={ORANGE} />

        {/* Head, ears and the dark screen that is its face. */}
        <rect x="15" y="42" width="9" height="18" rx="4.5" fill={DEEP} />
        <rect x="96" y="42" width="9" height="18" rx="4.5" fill={DEEP} />
        <rect x="22" y="22" width="76" height="58" rx="24" fill={ORANGE} />
        <rect x="32" y="33" width="56" height="36" rx="15" fill={INK} />

        <g className="genie-eyes">
          <g className="genie-eyes-open">
            <rect className="genie-eye genie-eye-left" x="45" y="42" width="8" height="12" rx="4" fill={CREAM} />
            <rect className="genie-eye genie-eye-right" x="67" y="42" width="8" height="12" rx="4" fill={CREAM} />
          </g>
          <g className="genie-eyes-happy" fill="none" stroke={CREAM} strokeWidth="3" strokeLinecap="round">
            <path d="M44 51 Q49 43 54 51" />
            <path d="M66 51 Q71 43 76 51" />
          </g>
          <g className="genie-eyes-closed" fill="none" stroke={CREAM} strokeWidth="3" strokeLinecap="round">
            <path d="M44 49 H54" />
            <path d="M66 49 H76" />
          </g>
        </g>

        <path className="genie-mouth-smile" d="M54 60 Q60 65 66 60" fill="none" stroke={CREAM} strokeWidth="2.5" strokeLinecap="round" />
        <path className="genie-mouth-flat" d="M55 63 Q60 60 65 63" fill="none" stroke={CREAM} strokeWidth="2.5" strokeLinecap="round" />
        <g className="genie-mouth-talk" fill={CREAM}>
          <rect className="genie-bar" x="53" y="57" width="3" height="8" rx="1.5" />
          <rect className="genie-bar genie-bar-2" x="58.5" y="57" width="3" height="8" rx="1.5" />
          <rect className="genie-bar genie-bar-3" x="64" y="57" width="3" height="8" rx="1.5" />
        </g>
        <g className="genie-mouth-dots" fill={CREAM}>
          <circle className="genie-dot" cx="54" cy="61" r="1.7" />
          <circle className="genie-dot genie-dot-2" cx="60" cy="61" r="1.7" />
          <circle className="genie-dot genie-dot-3" cx="66" cy="61" r="1.7" />
        </g>

        {/* The hands float beside the body. They are drawn last so they can cover the face. */}
        {!head && (
          <>
            <circle className="genie-hand genie-hand-left" cx="27" cy="98" r="6.5" fill={ORANGE} stroke={DEEP} strokeWidth="1.5" />
            <circle className="genie-hand genie-hand-right" cx="93" cy="98" r="6.5" fill={ORANGE} stroke={DEEP} strokeWidth="1.5" />
          </>
        )}
      </g>
    </svg>
  );

  if (!pressable) return drawing;
  return (
    <button type="button" onClick={poke} aria-label={label} className={`genie-button ${className}`}>
      {drawing}
    </button>
  );
}
