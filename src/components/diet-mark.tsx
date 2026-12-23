// The mark Indian menus print beside a dish: a square with a dot, green for
// vegetarian, amber for egg and brown-red for non-vegetarian. It is used for
// a dish (by its veg type) and for a person's diet.

const COLOUR: Record<string, string> = {
  veg: "border-emerald-600 text-emerald-600",
  jain: "border-emerald-600 text-emerald-600",
  egg: "border-amber-500 text-amber-500",
  eggetarian: "border-amber-500 text-amber-500",
  nonveg: "border-red-700 text-red-700",
};

const MEANING: Record<string, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  egg: "Contains egg",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

export function DietMark({ kind }: { kind: string }) {
  return (
    <span
      className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[3px] border-[1.5px] bg-white ${COLOUR[kind] ?? COLOUR.veg}`}
      title={MEANING[kind]}
      role="img"
      aria-label={MEANING[kind] ?? "Vegetarian"}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
    </span>
  );
}
