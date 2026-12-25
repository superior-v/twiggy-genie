// Shown for any address the site does not have.

import Link from "next/link";

import { GenieCharacter } from "@/components/genie/character";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <GenieCharacter mood="sorry" size={120} label="Genie looks sorry" />
      <div>
        <h1 className="text-2xl font-bold tracking-tight">This page is not on the menu</h1>
        <p className="mt-2 text-stone-600">The address may be mistyped, or a shared group order link may have been cut short.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/" className="btn btn-quiet">
          Go to the home page
        </Link>
        <Link href="/genie" className="btn btn-primary">
          Ask Genie
        </Link>
      </div>
    </div>
  );
}
