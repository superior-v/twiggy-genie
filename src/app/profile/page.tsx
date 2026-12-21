"use client";

// The profile page: edit food preferences, create an API token, log out.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ProfileFields, type ProfileValues } from "@/components/profile-fields";
import { api, type Profile } from "@/lib/api-client";

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<ProfileValues | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  function show(loaded: Profile) {
    setUser(loaded);
    setName(loaded.name);
    setProfile({
      diet: loaded.diet,
      allergens: loaded.allergens,
      city: loaded.city,
      address: loaded.address,
      budget: loaded.budget,
    });
  }

  // Load the profile. Not signed in? Go to the login page.
  useEffect(() => {
    api<{ user: Profile }>("/api/me").then((result) => {
      if (result.ok) show(result.data.user);
      else router.replace("/login");
    });
  }, [router]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!profile || !user) return;
    setBusy(true);
    setNotice(null);
    // When the city changes and the address was left as it was, drop the old
    // address so the server sets the new city's centre.
    const addressUntouched = profile.address.trim() === user.address;
    const address = profile.city !== user.city && addressUntouched ? undefined : profile.address.trim() || undefined;
    const result = await api<{ user: Profile }>("/api/me", { method: "PATCH", body: { name, ...profile, address } });
    setBusy(false);
    if (result.ok) {
      show(result.data.user);
      setNotice({ kind: "ok", text: "Saved. New orders will follow these preferences." });
    } else {
      setNotice({ kind: "error", text: result.message });
    }
  }

  async function createToken() {
    const result = await api<{ token: string }>("/api/tokens", { method: "POST" });
    if (result.ok) setToken(result.data.token);
    else setNotice({ kind: "error", text: result.message });
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/");
  }

  if (!user || !profile) {
    return <p className="text-stone-500">Loading your profile…</p>;
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <form onSubmit={save} className="card flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your profile</h1>
          <p className="mt-1 text-sm text-stone-600">{user.email}</p>
        </div>
        <label className="field">
          <span>Name</span>
          <input type="text" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <ProfileFields value={profile} onChange={setProfile} />
        {notice && (
          <p role={notice.kind === "error" ? "alert" : "status"} className={notice.kind === "error" ? "notice-error" : "notice-ok"}>
            {notice.text}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </button>
      </form>

      <section className="card flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Connect an AI assistant</h2>
        <p className="text-sm text-stone-600">
          An API token lets an MCP client (Claude Desktop, Cursor, MCP Inspector) order for you. It carries your
          profile, so the same diet, allergen and budget rules apply. It is shown once.
        </p>
        {token ? (
          <div className="flex flex-col gap-2">
            <code className="rounded-lg bg-stone-100 px-3 py-2 font-mono text-sm break-all">{token}</code>
            <p className="text-xs text-stone-500">Copy it now. Send it as: Authorization: Bearer &lt;token&gt;</p>
          </div>
        ) : (
          <button type="button" className="btn btn-quiet self-start" onClick={createToken}>
            Create API token
          </button>
        )}
      </section>

      <button type="button" className="btn btn-quiet self-start" onClick={logout}>
        Log out
      </button>
    </div>
  );
}
