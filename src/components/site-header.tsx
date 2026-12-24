"use client";

// The top bar. It asks the API who is signed in and shows the matching links.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { api, type Profile } from "@/lib/api-client";

import { Wordmark } from "./brand";

export function SiteHeader() {
  const pathname = usePathname();
  // undefined: not asked yet. null: nobody is signed in. Otherwise: their name.
  const [name, setName] = useState<string | null | undefined>(undefined);

  // Re-check on every page change, so the bar updates after login and logout.
  useEffect(() => {
    let current = true;
    api<{ user: Profile }>("/api/me").then((result) => {
      if (current) setName(result.ok ? result.data.user.name : null);
    });
    return () => {
      current = false;
    };
  }, [pathname]);

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" aria-label="Twiggy Genie, home">
          <Wordmark />
        </Link>

        {/* Until we know who is signed in the links stay empty, so the wrong ones never flash. */}
        <nav className="flex items-center gap-2 text-sm">
          {name === undefined ? null : name ? (
            <>
              {!pathname.startsWith("/group") && (
                <Link href="/group" className="btn btn-quiet hidden sm:inline-flex">
                  Order with friends
                </Link>
              )}
              {pathname !== "/genie" && (
                <Link href="/genie" className="btn btn-primary">
                  Ask Genie
                </Link>
              )}
              <Link
                href="/profile"
                className="flex items-center gap-2 rounded-full border border-stone-300 bg-white p-1 font-medium text-stone-900 transition-colors hover:border-stone-900 sm:pr-3.5"
                title="Your profile"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-stone-900 text-xs font-semibold text-white">
                  {name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="hidden sm:inline">{name.split(" ")[0]}</span>
                <span className="sr-only sm:hidden">Your profile</span>
              </Link>
            </>
          ) : (
            <>
              <Link href="/login" className="btn btn-quiet">
                Log in
              </Link>
              <Link href="/signup" className="btn btn-primary">
                Sign up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
