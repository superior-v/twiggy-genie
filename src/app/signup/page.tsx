"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { GenieCharacter } from "@/components/genie/character";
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
  const [typingPassword, setTypingPassword] = useState(false);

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
      router.push("/genie");
    } else {
      setError(result.message);
    }
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 sm:pt-4">
      <div className="-mb-3 flex items-end justify-between gap-4">
        <div className="pb-3">
          <h1 className="text-2xl font-bold tracking-tight">Create your account</h1>
          <p className="mt-1 text-sm text-stone-600">Set your food rules once. They are applied to every order.</p>
        </div>
        <GenieCharacter mood={typingPassword ? "shy" : error ? "sorry" : "idle"} size={92} label="" className="mr-3 shrink-0" />
      </div>

      <form onSubmit={submit} className="card flex flex-col gap-6">
        <section className="flex flex-col gap-4">
          <h2 className="text-base font-bold">Your account</h2>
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
                onFocus={() => setTypingPassword(true)}
                onBlur={() => setTypingPassword(false)}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </div>
        </section>

        <section className="flex flex-col gap-4 border-t border-stone-200 pt-6">
          <h2 className="text-base font-bold">Your food rules</h2>
          <ProfileFields value={profile} onChange={setProfile} />
        </section>

        {error && (
          <p role="alert" className="notice-error">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? "Creating account…" : "Create account"}
        </button>
      </form>
      <p className="text-sm text-stone-600">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-stone-900 underline underline-offset-2">
          Log in
        </Link>
      </p>
    </div>
  );
}
