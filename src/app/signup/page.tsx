"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ProfileFields, type ProfileValues } from "@/components/profile-fields";
import { api } from "@/lib/api-client";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState<ProfileValues>({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    address: "",
    budget: 500,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await api("/api/auth/signup", {
      // An empty address is left out, so the server fills in the city centre.
      body: { name, email, password, ...profile, address: profile.address.trim() || undefined },
    });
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
    <div className="mx-auto max-w-xl">
      <form onSubmit={submit} className="card flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
          <p className="mt-1 text-sm text-stone-600">
            Your food preferences are saved once and applied to every order.
          </p>
        </div>

        <label className="field">
          <span>Name</span>
          <input type="text" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field">
            <span>Email</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Password (8+ characters)</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        </div>

        <ProfileFields value={profile} onChange={setProfile} />

        {error && (
          <p role="alert" className="notice-error">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Creating account…" : "Create account"}
        </button>
        <p className="text-sm text-stone-600">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-orange-700 underline">
            Log in
          </Link>
        </p>
      </form>
    </div>
  );
}
