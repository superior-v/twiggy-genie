// The one drawn icon the site uses: a small arrow for rows that open or lead
// somewhere. It takes the text colour of whatever it sits in.

import type { SVGProps } from "react";

export function ChevronRightIcon({ className = "h-4 w-4", ...rest }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
      {...rest}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
