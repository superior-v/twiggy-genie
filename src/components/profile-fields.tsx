"use client";

// The food-preference inputs shared by the sign-up form and the profile page.

import { CITIES } from "@/lib/cities";
import { KNOWN_ALLERGENS } from "@/lib/rules";

export type ProfileValues = {
  diet: string;
  allergens: string[];
  city: string;
  address: string;
  budget: number;
};

const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian (veg + egg)" },
  { value: "nonveg", label: "Non-vegetarian" },
];

const ALLERGEN_LABELS: Record<string, string> = {
  dairy: "Dairy",
  egg: "Egg",
  gluten: "Gluten",
  peanut: "Peanut",
  shellfish: "Shellfish",
  soy: "Soy",
  tree_nut: "Tree nuts",
};

export function ProfileFields({
  value,
  onChange,
}: {
  value: ProfileValues;
  onChange: (next: ProfileValues) => void;
}) {
  const toggleAllergen = (allergen: string) =>
    onChange({
      ...value,
      allergens: value.allergens.includes(allergen)
        ? value.allergens.filter((a) => a !== allergen)
        : [...value.allergens, allergen],
    });

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field">
          <span>Diet</span>
          <select value={value.diet} onChange={(e) => onChange({ ...value, diet: e.target.value })}>
            {DIET_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>City</span>
          <select value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value })}>
            {CITIES.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </label>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-stone-700">Allergens to avoid</legend>
        <div className="flex flex-wrap gap-2">
          {KNOWN_ALLERGENS.map((allergen) => {
            const checked = value.allergens.includes(allergen);
            return (
              <label key={allergen} className={`chip ${checked ? "chip-on" : ""}`}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={checked}
                  onChange={() => toggleAllergen(allergen)}
                />
                {ALLERGEN_LABELS[allergen]}
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-stone-500">
          Dishes containing these can never be added to your cart, by you or by any AI assistant.
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <label className="field">
          <span>Delivery address</span>
          <input
            type="text"
            maxLength={200}
            placeholder={`${value.city} city centre`}
            value={value.address}
            onChange={(e) => onChange({ ...value, address: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Usual budget (₹)</span>
          <input
            type="number"
            min={1}
            max={100000}
            required
            value={value.budget}
            onChange={(e) => onChange({ ...value, budget: Number(e.target.value) })}
          />
        </label>
      </div>
    </>
  );
}
