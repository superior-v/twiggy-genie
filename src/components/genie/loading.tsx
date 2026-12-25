// What a page shows while it asks the server who is signed in or reads its data.

import { GenieCharacter } from "./character";

export function LoadingGenie({ what = "Getting things ready…" }: { what?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-sm text-stone-500" role="status">
      <GenieCharacter mood="thinking" size={88} follow={false} label="" />
      {what}
    </div>
  );
}
