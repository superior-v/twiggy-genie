"use client";

// The line at the bottom of every page except the chat, which fills the screen.

import { usePathname } from "next/navigation";

import { REPO_URL } from "@/lib/site";

export function SiteFooter() {
  const pathname = usePathname();
  if (pathname === "/genie") return null;

  return (
    <footer className="border-t border-stone-200">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-stone-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>Twiggy Genie is a demo built for the India AI Open. No real food is delivered.</p>
        <p className="flex gap-5">
          <a href={`${REPO_URL}#test-logins`} className="underline-offset-2 hover:text-stone-900 hover:underline">
            Test logins
          </a>
          <a href={REPO_URL} className="underline-offset-2 hover:text-stone-900 hover:underline">
            Source on GitHub
          </a>
        </p>
      </div>
    </footer>
  );
}
