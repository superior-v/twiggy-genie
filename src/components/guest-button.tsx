"use client";

// "Try it without an account": one click makes a guest account with a sample
// profile and opens the chat.

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api-client";

import { SESSION_CHANGED } from "./site-header";

export function GuestButton({
  className,
  label = "Try it without an account",
  to = "/genie",
  onDone,
}: {
  className: string;
  label?: string;
  /** Where to go once the guest session exists. */
  to?: string;
  /** Called once the guest session exists, for a page that stays where it is. */
  onDone?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const result = await api("/api/auth/guest", { method: "POST" });
    if (result.ok) {
      window.dispatchEvent(new Event(SESSION_CHANGED)); // the top bar re-reads who is signed in
      onDone?.();
      router.push(to);
      if (onDone) setBusy(false);
    } else {
      setBusy(false);
      setError(result.message);
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={() => void start()} disabled={busy}>
        {busy ? "Starting…" : label}
      </button>
      {error && (
        <p role="alert" className="notice-error basis-full">
          {error}
        </p>
      )}
    </>
  );
}
