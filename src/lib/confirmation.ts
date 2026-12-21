// The fingerprint that ties a confirmation id to one exact cart.

import { createHash } from "node:crypto";

import type { EaterProfile } from "./rules";

/**
 * A fingerprint of everything a preview promised: the cart lines, and the parts
 * of the profile the checks depend on. place_order compares the fingerprint
 * stored with the confirmation id to a fresh one, so a preview stops being
 * valid the moment the cart or the profile changes.
 */
export function cartFingerprint(
  lines: { dishId: string; quantity: number }[],
  profile: EaterProfile & { address: string },
): string {
  const canonical = JSON.stringify({
    lines: lines.map((line) => [line.dishId, line.quantity]).sort(),
    diet: profile.diet,
    allergens: [...profile.allergens].sort(),
    address: profile.address,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** How long a confirmation id from preview_order stays valid. */
export const CONFIRMATION_MINUTES = 10;
