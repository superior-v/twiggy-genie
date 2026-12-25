// A group order, opened from its link: /group/<code>.
//
// The address is only known when someone opens it, so the part that reads it
// sits inside Suspense, as Next.js asks for with Cache Components.

import { Suspense } from "react";

import { LoadingGenie } from "@/components/genie/loading";
import { GroupOrderView } from "@/components/group-order-view";

export default function GroupOrderPage() {
  return (
    <Suspense fallback={<LoadingGenie what="Opening the group order…" />}>
      <GroupOrderView />
    </Suspense>
  );
}
