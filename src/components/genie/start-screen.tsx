// What the chat shows before the first message: a greeting, the usual order,
// dishes that suit this time of day, and a few example requests. Every row
// only sends a chat message; Genie and the server do the rest.

import type { Profile } from "@/lib/api-client";

import { DietMark } from "../diet-mark";
import { ChevronRightIcon } from "../icons";
import { basketText, rupees, type Preferences, type Suggestions } from "./types";

function examplesFor(user: Profile): string[] {
  return [
    "Something spicy under ₹300 that arrives in 30 minutes",
    user.diet === "nonveg" ? "Chicken biryani for two" : "A light lunch for one",
    "Kuch meetha khana hai",
    "What's in my cart?",
  ];
}

const ROW = "flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-stone-50";

type Props = { user: Profile; memory: Preferences | null; ideas: Suggestions | null; onSend: (text: string) => void };

export function StartScreen({ user, memory, ideas, onSend }: Props) {
  const usual = memory?.usual;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-2">
      <div>
        <p className="text-2xl font-bold tracking-tight">What would you like to eat, {user.name.split(" ")[0]}?</p>
        <p className="mt-1 text-sm text-stone-600">
          Type it in your own words, in English or Hinglish. You see the order and its total before anything is placed.
        </p>
      </div>

      {usual && (
        <section>
          <h2 className="text-sm font-bold">Your usual</h2>
          <button type="button" className={`${ROW} mt-2 rounded-xl border border-stone-200`} onClick={() => onSend("My usual, please")}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{basketText(usual)}</span>
              <span className="block truncate text-xs text-stone-500">
                {usual.restaurant_name} · ordered {usual.times_ordered} times
                {usual.can_order_now ? "" : " · not available right now"}
              </span>
            </span>
            <span className="shrink-0 text-sm font-semibold tabular-nums">{rupees(usual.total)}</span>
            <ChevronRightIcon className="h-4 w-4 shrink-0 text-stone-400" />
          </button>
        </section>
      )}

      {ideas && ideas.suggestions.length > 0 && (
        <section>
          <h2 className="flex items-baseline justify-between gap-3 text-sm font-bold">
            {ideas.suggestions.some((dish) => dish.suits_the_time) ? `${ideas.meal.label} ideas` : "Ideas for you"}
            <span className="text-xs font-normal text-stone-500">{ideas.local_time} in India</span>
          </h2>
          <ul className="mt-2 divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200">
            {ideas.suggestions.map((dish) => (
              <li key={dish.dish_id}>
                <button type="button" className={ROW} onClick={() => onSend(`I'd like ${dish.name} from ${dish.restaurant_name}`)}>
                  <DietMark kind={dish.veg_type} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{dish.name}</span>
                    <span className="block truncate text-xs text-stone-500">
                      {dish.restaurant_name} · {dish.eta_minutes} min · rated {dish.rating.toFixed(1)}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{rupees(dish.price)}</span>
                  <ChevronRightIcon className="h-4 w-4 shrink-0 text-stone-400" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-sm font-bold">Or try</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {memory?.last_order && !usual && (
            <button type="button" className="chip" onClick={() => onSend("Same as last time")}>
              Same as last time
            </button>
          )}
          {examplesFor(user).map((example) => (
            <button key={example} type="button" className="chip" onClick={() => onSend(example)}>
              {example}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
