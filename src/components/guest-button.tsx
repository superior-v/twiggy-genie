"use client";

// "Try it without an account": one click makes a guest account with a sample
// profile and opens the chat.

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api-client";

export function GuestButton({ className, label = "Try it without an account" }: { className: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const result = await api("/api/auth/guest", { method: "POST" });
    if (result.ok) {
      router.push("/genie");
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
