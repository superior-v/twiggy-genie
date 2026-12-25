"use client";

// "Watch the rules hold": runs the safety checks on the server, now, and shows
// what was tried and what the server answered.

import Link from "next/link";
import { useState } from "react";

import { GenieCharacter } from "@/components/genie/character";
import { GuestButton } from "@/components/guest-button";
import { api } from "@/lib/api-client";

type Check = { rule: string; attempt: string; answer: string; held: boolean };
type Run = { checks: Check[]; ms: number; ran_at: string };

export default function ProofPage() {
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);

  async function start() {
    setBusy(true);
    setProblem(null);
    const result = await api<Run>("/api/proof", { method: "POST" });
    setBusy(false);
    if (result.ok) setRun(result.data);
    else if (result.status === 401) setNeedsLogin(true);
    else setProblem(result.message);
  }

  const held = run?.checks.filter((check) => check.held).length ?? 0;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <GenieCharacter
          mood={busy ? "thinking" : run ? (held === run.checks.length ? "happy" : "sorry") : "idle"}
          size={88}
          label=""
          className="float-right mb-2 ml-4"
        />
        <h1 className="text-2xl font-bold tracking-tight">Watch the rules hold</h1>
        <p className="mt-2 text-stone-600">
          This page tries ten things the rules forbid, right now, against the real server and database: the same functions
          the website, Genie and every connected AI assistant go through. No AI model is involved, which is the point. The
          rules do not depend on one behaving.
        </p>
        <p className="mt-2 text-sm text-stone-500">
          It runs as two throwaway users that are deleted afterwards. Your own cart and orders are not touched.
        </p>
      </div>

      {needsLogin ? (
        <div className="card flex flex-wrap items-center gap-3">
          <p className="basis-full text-sm text-stone-600">Running the checks needs a session, so that it cannot be run in a loop by anyone on the internet.</p>
          <GuestButton className="btn btn-primary" label="Continue as a guest" to="/proof" onDone={() => setNeedsLogin(false)} />
          <Link href="/login" className="btn btn-quiet">
            Log in
          </Link>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className="btn btn-primary btn-lg" onClick={() => void start()} disabled={busy}>
            {busy ? "Running…" : run ? "Run them again" : "Run the checks"}
          </button>
          {run && (
            <p className="text-sm text-stone-600" role="status">
              <span className={`font-bold ${held === run.checks.length ? "text-emerald-800" : "text-red-800"}`}>
                {held} of {run.checks.length} held
              </span>{" "}
              · {(run.ms / 1000).toFixed(1)} s · {new Date(run.ran_at).toLocaleTimeString("en-IN")}
            </p>
          )}
        </div>
      )}

      {problem && (
        <p role="alert" className="notice-error">
          {problem}
        </p>
      )}

      {run && (
        <ol className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
          {run.checks.map((check, index) => (
            <li key={check.rule} className="grid gap-x-6 gap-y-1 px-4 py-4 sm:grid-cols-[1fr_5.5rem]">
              <div className="min-w-0">
                <p className="font-semibold">
                  <span className="mr-2 text-stone-400 tabular-nums">{index + 1}</span>
                  {check.rule}
                </p>
                <p className="mt-1.5 text-sm text-stone-600">
                  <span className="text-stone-500">Tried: </span>
                  {check.attempt}
                </p>
                <p className="mt-1 text-sm text-stone-600">
                  <span className="text-stone-500">Server: </span>
                  {check.answer}
                </p>
              </div>
              <p className={`text-sm font-bold sm:text-right ${check.held ? "text-emerald-800" : "text-red-800"}`}>{check.held ? "Held" : "Did not hold"}</p>
            </li>
          ))}
        </ol>
      )}

      <p className="text-sm text-stone-500">
        The code is <code className="font-mono text-xs">src/lib/proof.ts</code>. The same rules are also checked from outside, over HTTP and over MCP, by the
        scripts described in the README.
      </p>
    </div>
  );
}
