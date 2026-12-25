"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { GenieCharacter } from "@/components/genie/character";
import { GuestButton } from "@/components/guest-button";
import { api } from "@/lib/api-client";
import { REPO_URL } from "@/lib/site";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [typingPassword, setTypingPassword] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await api("/api/auth/login", { body: { email, password } });
    setBusy(false);
    if (result.ok) {
      // Next.js keeps the previous page mounted (hidden) after navigating, so
      // wipe the password from this form before leaving it.
      setPassword("");
      router.push("/genie");
    } else {
      setError(result.message);
    }
  }

  return (
    <div className="mx-auto flex max-w-sm flex-col gap-5 sm:pt-10">
      <div className="-mb-3 flex items-end justify-between gap-4">
        <h1 className="pb-3 text-2xl font-bold tracking-tight">Log in</h1>
        <GenieCharacter mood={typingPassword ? "shy" : error ? "sorry" : "idle"} size={92} label="" className="mr-3" />
      </div>
      <form onSubmit={submit} className="card flex flex-col gap-4">
        <label className="field">
          <span>Email</span>
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            onFocus={() => setTypingPassword(true)}
            onBlur={() => setTypingPassword(false)}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="notice-error">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </button>
      </form>
      <div className="flex flex-col gap-2">
        <GuestButton className="btn btn-quiet btn-lg w-full" label="Continue as a guest" />
        <p className="text-xs text-stone-500">No sign-up. A guest account ends when you log out.</p>
      </div>
      <p className="text-sm text-stone-600">
        New here?{" "}
        <Link href="/signup" className="font-semibold text-stone-900 underline underline-offset-2">
          Create an account
        </Link>
        . Just looking around? The README has three{" "}
        <a href={`${REPO_URL}#test-logins`} className="font-semibold text-stone-900 underline underline-offset-2">
          test logins
        </a>
        , two of them with past orders.
      </p>
    </div>
  );
}
