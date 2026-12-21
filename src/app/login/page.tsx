"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      router.push("/profile");
    } else {
      setError(result.message);
    }
  }

  return (
    <div className="mx-auto max-w-md">
      <form onSubmit={submit} className="card flex flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Log in</h1>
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
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="notice-error">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </button>
        <p className="text-sm text-stone-600">
          New here?{" "}
          <Link href="/signup" className="font-medium text-orange-700 underline">
            Create an account
          </Link>
        </p>
      </form>
    </div>
  );
}
