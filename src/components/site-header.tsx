"use client";

// The top bar. It asks the API who is signed in and shows the matching links.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { api, type Profile } from "@/lib/api-client";

export function SiteHeader() {
  const pathname = usePathname();
  const [name, setName] = useState<string | null>(null);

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
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-orange-600 text-white">T</span>
          Twiggy Genie
        </Link>
        <nav className="flex items-center gap-2 text-sm">
          {name ? (
            <>
              <Link href="/genie" className="btn btn-primary">
                Ask Genie
              </Link>
              <Link href="/profile" className="btn btn-quiet">
                {name}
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
