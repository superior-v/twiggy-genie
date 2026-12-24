// A group order, opened from its link: /group/<code>.
//
// The address is only known when someone opens it, so the part that reads it
// sits inside Suspense, as Next.js asks for with Cache Components.

import { Suspense } from "react";

import { GroupOrderView } from "@/components/group-order-view";

export default function GroupOrderPage() {
  return (
    <Suspense fallback={<p className="py-10 text-sm text-stone-500">Loading…</p>}>
      <GroupOrderView />
    </Suspense>
  );
}
