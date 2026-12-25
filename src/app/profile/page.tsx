"use client";

// The profile page: edit food preferences, create an API token, log out.

import Link from "next/link";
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
  const [copied, setCopied] = useState(false);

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
    if (result.ok) {
      setToken(result.data.token);
      setCopied(false);
    } else {
      setNotice({ kind: "error", text: result.message });
    }
  }

  async function copyToken() {
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopied(true);
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/");
  }

  if (!user || !profile) {
    return <p className="text-stone-500">Loading your profile…</p>;
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Your profile</h1>
        {user.is_guest ? (
          <p className="mt-1 text-sm text-stone-600">
            Guest account, with no email or password. Logging out deletes it, with its cart and orders. Change the food
            rules below and watch Genie follow them.
          </p>
        ) : (
          <p className="mt-1 truncate text-sm text-stone-600">{user.email}</p>
        )}
      </div>

      <form onSubmit={save} className="card flex flex-col gap-5">
        <div>
          <h2 className="text-base font-bold">Your food rules</h2>
          <p className="mt-1 text-sm text-stone-600">Checked by the server on every order, whoever places it.</p>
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
        <button type="submit" className="btn btn-primary self-start" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </button>
      </form>

      <section className="card flex flex-col gap-4">
        <div>
          <h2 className="text-base font-bold">Connect an AI assistant</h2>
          <p className="mt-1 text-sm text-stone-600">
            An API token lets an MCP client (Claude Desktop, Cursor, MCP Inspector) order for you. It carries your
            profile, so the same diet, allergen and budget rules apply.
          </p>
        </div>

        <dl className="text-sm">
          <dt className="text-stone-500">MCP server address</dt>
          <dd className="mt-0.5 font-mono break-all">{window.location.origin}/mcp</dd>
        </dl>

        {token ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-stretch gap-2">
              <code className="min-w-0 flex-1 rounded-lg bg-stone-950 px-3 py-2.5 font-mono text-sm break-all text-stone-100">{token}</code>
              <button type="button" className="btn btn-quiet h-auto" onClick={copyToken}>
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="text-xs text-stone-500">
              Shown once, so copy it now. Send it as: <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>
            </p>
          </div>
        ) : (
          <button type="button" className="btn btn-quiet self-start" onClick={createToken}>
            Create API token
          </button>
        )}
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/orders" className="btn btn-quiet">
          Your orders
        </Link>
        <Link href="/proof" className="btn btn-quiet">
          Run the safety checks
        </Link>
        <button type="button" className="btn btn-quiet" onClick={logout}>
          Log out
        </button>
      </div>
    </div>
  );
}
