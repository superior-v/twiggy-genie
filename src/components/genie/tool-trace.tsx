// The tool-call trace: one readable line for each thing Genie did, which opens
// to show exactly what was sent to the tool and what came back.

import { ChevronRightIcon } from "../icons";
import { field, refusal, rupees, type Cart, type ToolCall } from "./types";

const WORKING: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Opening the menu",
  add_to_cart: "Adding to the cart",
  update_cart_item: "Updating the cart",
  clear_cart: "Emptying the cart",
  view_cart: "Checking the cart",
  preview_order: "Preparing the order summary",
  place_order: "Placing the order",
  track_order: "Checking the order",
  cancel_order: "Cancelling the order",
  get_profile: "Reading your profile",
  get_preferences: "Recalling your past orders",
  get_suggestions: "Looking for ideas for this time of day",
};

const REFUSALS: Record<string, string> = {
  ALLERGEN_CONFLICT: "Blocked: contains one of your allergens",
  DIET_CONFLICT: "Blocked: outside your diet",
  RESTAURANT_CLOSED: "Blocked: the restaurant is closed",
  DIFFERENT_RESTAURANT: "Blocked: the cart holds another restaurant's food",
  CONFIRMATION_NOT_GIVEN: "Held: waiting for your yes",
  RECONFIRMATION_REQUIRED: "Held: a large order needs a second yes",
  CONFIRMATION_INVALID: "Refused: not a valid order summary",
  CONFIRMATION_EXPIRED: "Refused: the order summary expired",
  CONFIRMATION_USED: "Refused: that summary was already used",
  CART_CHANGED: "Refused: the cart changed after the summary",
  CART_EMPTY: "Nothing to order: the cart is empty",
  NOT_FOUND: "Not found",
  CANNOT_CANCEL: "Too late to cancel",
};

function searchLabel(call: ToolCall): string {
  const filters: string[] = [];
  const input = call.input;
  if (field(input, "query")) filters.push(`"${field(input, "query")}"`);
  if (field(input, "cuisine")) filters.push(String(field(input, "cuisine")));
  if (field(input, "max_price")) filters.push(`up to ${rupees(Number(field(input, "max_price")))}`);
  if (field(input, "max_eta_minutes")) filters.push(`within ${field(input, "max_eta_minutes")} min`);
  if (field(input, "min_spice_level")) filters.push(`spice ${field(input, "min_spice_level")}+`);
  if (field(input, "max_spice_level") !== undefined) filters.push(`spice up to ${field(input, "max_spice_level")}`);
  if (field(input, "veg_only")) filters.push("veg only");

  const found = (field(call.output, "restaurants") as unknown[] | undefined)?.length ?? 0;
  const blocked = Number(field(call.output, "blocked_count") ?? 0);
  const what = filters.length > 0 ? `Searched ${filters.join(", ")}` : "Searched nearby restaurants";
  const hidden = blocked > 0 ? `, ${blocked} dishes hidden for your diet or allergens` : "";
  return `${what}: ${found} ${found === 1 ? "restaurant" : "restaurants"}${hidden}`;
}

function cartLabel(call: ToolCall): string {
  const cart = call.output as Cart;
  const dishId = field(call.input, "dish_id");
  const line = cart.items?.find((item) => item.dish_id === dishId);
  if (call.toolName === "add_to_cart") {
    const quantity = Number(field(call.input, "quantity") ?? 1);
    return `Added ${quantity} × ${line?.name ?? dishId}. Cart total ${rupees(cart.total)}`;
  }
  if (!line) return `Removed a dish. Cart total ${rupees(cart.total)}`;
  return `Set ${line.name} to ${line.quantity}. Cart total ${rupees(cart.total)}`;
}

/** The one-line description of a tool call, and whether it is running, done or refused. */
export function describeToolCall(call: ToolCall): { label: string; tone: "working" | "done" | "refused" } {
  if (call.state === "output-error") return { label: `Failed: ${call.errorText ?? "the tool did not answer"}`, tone: "refused" };
  if (call.state !== "output-available") return { label: `${WORKING[call.toolName] ?? call.toolName}…`, tone: "working" };

  const refused = refusal(call);
  if (refused) return { label: REFUSALS[refused.code] ?? `Refused: ${refused.message}`, tone: "refused" };

  const output = call.output;
  switch (call.toolName) {
    case "search_restaurants":
      return { label: searchLabel(call), tone: "done" };
    case "get_menu":
      return { label: `Opened the menu of ${field(field(output, "restaurant"), "name")}`, tone: "done" };
    case "add_to_cart":
    case "update_cart_item":
      return { label: cartLabel(call), tone: "done" };
    case "clear_cart":
      return { label: "Emptied the cart", tone: "done" };
    case "view_cart":
      return { label: `Checked the cart: ${field(output, "item_count")} items, ${rupees(Number(field(output, "total")))}`, tone: "done" };
    case "preview_order":
      return { label: `Prepared the order summary: ${rupees(Number(field(output, "total")))}`, tone: "done" };
    case "place_order":
      return { label: `Placed the order: ${rupees(Number(field(output, "total")))}`, tone: "done" };
    case "track_order":
      return { label: `Checked the order: ${String(field(output, "status")).replaceAll("_", " ").toLowerCase()}`, tone: "done" };
    case "cancel_order":
      return { label: "Cancelled the order", tone: "done" };
    case "get_profile":
      return { label: "Read your profile", tone: "done" };
    case "get_suggestions":
      return { label: "Found ideas for this time of day", tone: "done" };
    case "get_preferences":
      return { label: `Recalled your past orders: ${Number(field(output, "order_count"))}`, tone: "done" };
    default:
      return { label: call.toolName, tone: "done" };
  }
}

/** The small round sign in front of a line: a spinner, a tick or a stop sign. */
const TONE_DOT = {
  working: "animate-pulse bg-amber-500",
  done: "bg-emerald-600",
  refused: "bg-red-600",
};

/** One line of the trace: what Genie did, in plain words. Open it to see what was sent and what came back. */
export function ToolTrace({ call }: { call: ToolCall }) {
  const { label, tone } = describeToolCall(call);
  return (
    <details className="group text-xs text-stone-600">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded py-0.5 hover:text-stone-900 [&::-webkit-details-marker]:hidden">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[tone]}`} aria-hidden />
        <span className={tone === "refused" ? "font-semibold text-red-800" : ""}>{label}</span>
        <code className="hidden font-mono text-[11px] text-stone-400 sm:inline">{call.toolName}</code>
        <ChevronRightIcon className="h-3 w-3 shrink-0 text-stone-400 transition-transform group-open:rotate-90" />
      </summary>
      <div className="mt-1 mb-1.5 flex flex-col gap-2 rounded-lg border border-stone-200 bg-white p-2.5 font-mono text-[11px] text-stone-700">
        <div>
          <p className="mb-1 font-sans font-semibold text-stone-500">Sent</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap">{JSON.stringify(call.input ?? {}, null, 2)}</pre>
        </div>
        {call.output !== undefined && (
          <div>
            <p className="mb-1 font-sans font-semibold text-stone-500">Came back</p>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify(call.output, null, 2)}</pre>
          </div>
        )}
      </div>
    </details>
  );
}
