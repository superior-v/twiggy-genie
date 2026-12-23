"use client";

// The food-preference inputs shared by the sign-up form and the profile page.

import { CITIES } from "@/lib/cities";
import { KNOWN_ALLERGENS } from "@/lib/rules";

import { DietMark } from "./diet-mark";

export type ProfileValues = {
  diet: string;
  allergens: string[];
  city: string;
  address: string;
  budget: number;
};

const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian", hint: "No meat, fish or egg" },
  { value: "jain", label: "Jain", hint: "Only Jain-friendly dishes" },
  { value: "eggetarian", label: "Eggetarian", hint: "Vegetarian plus egg" },
  { value: "nonveg", label: "Non-vegetarian", hint: "Everything" },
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
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-stone-700">Diet</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {DIET_OPTIONS.map((option) => {
            const chosen = value.diet === option.value;
            return (
              <label
                key={option.value}
                className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-stone-900 ${
                  chosen ? "border-stone-900 ring-1 ring-stone-900" : "border-stone-300 hover:border-stone-900"
                }`}
              >
                <input
                  type="radio"
                  name="diet"
                  className="sr-only"
                  value={option.value}
                  checked={chosen}
                  onChange={() => onChange({ ...value, diet: option.value })}
                />
                <span className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                  <DietMark kind={option.value} />
                  {option.label}
                </span>
                <span className="text-xs text-stone-500">{option.hint}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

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

      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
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
      </div>

      <label className="field sm:max-w-xs">
        <span>Usual budget for one order (₹)</span>
        <input
          type="number"
          min={1}
          max={100000}
          required
          value={value.budget}
          onChange={(e) => onChange({ ...value, budget: Number(e.target.value) })}
        />
        <span className="text-xs font-normal text-stone-500">An order above this needs a second yes.</span>
      </label>
    </>
  );
}
