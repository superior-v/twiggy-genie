// The shapes of tool results the chat page draws. They mirror the MCP output schemas in src/mcp/schemas.ts.

export type OrderStatus = "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";

export type Line = { dish_id: string; name: string; unit_price: number; quantity: number; line_total: number };

export type Cart = {
  restaurant: { restaurant_id: string; name: string; is_open: boolean } | null;
  items: Line[];
  item_count: number;
  total: number;
  eta_minutes: number | null;
  budget: number;
  over_budget: boolean;
  high_value: boolean;
  warnings: string[];
};

export type Preview = {
  confirmation_id: string;
  restaurant: { restaurant_id: string; name: string };
  items: Line[];
  total: number;
  eta_minutes: number;
  delivery_address: string;
  budget: number;
  over_budget: boolean;
  high_value: boolean;
  needs_reconfirmation: boolean;
};

export type Order = {
  order_id: string;
  status: OrderStatus;
  can_cancel: boolean;
  restaurant: { restaurant_id: string; name: string };
  items: Line[];
  total: number;
  eta_minutes: number;
  delivery_address: string;
  placed_at: string;
  timeline: { status: OrderStatus; at: string }[];
};

/** One tool call inside an assistant message, as the chat stream delivers it. */
export type ToolCall = {
  toolCallId: string;
  toolName: string;
  state: string; // "input-streaming" | "input-available" | "output-available" | "output-error" | ...
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

/** Read a field from a tool input or output without trusting its shape. */
export function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** The refusal inside a tool result, if it was one. */
export function refusal(call: ToolCall): { code: string; message: string } | null {
  const error = field(call.output, "error");
  if (error === undefined) return null;
  return { code: String(field(error, "code") ?? "ERROR"), message: String(field(error, "message") ?? "") };
}

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

// What GET /api/preferences returns: memory worked out from past orders.
export type PastBasket = {
  restaurant_id: string;
  restaurant_name: string;
  items: { dish_id: string; name: string; quantity: number; unit_price: number; allowed_for_you: boolean; reason?: string }[];
  total: number;
  last_ordered_at: string;
  can_order_now: boolean;
  problem?: string;
};

export type Preferences = {
  order_count: number;
  usual: (PastBasket & { times_ordered: number }) | null;
  last_order: PastBasket | null;
  favourite_restaurants: { restaurant_id: string; name: string; cuisine: string; is_open: boolean; times_ordered: number }[];
  favourite_dishes: { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; times_ordered: number }[];
  typical_spend: number | null;
  usual_spice_level: number | null;
};

/** "2 × Paneer Biryani, 1 × Raita" */
export const basketText = (basket: PastBasket) => basket.items.map((item) => `${item.quantity} × ${item.name}`).join(", ");

// What GET /api/suggestions returns: dishes that suit the time of day and the weather.
export type WeatherKind = "rainy" | "hot" | "cold" | "mild";
export type Suggestions = {
  meal: { key: string; label: string };
  local_time: string;
  weather: { kind: WeatherKind; summary: string; temp_c: number | null; preview: boolean } | null; // null: the weather could not be read
  suggestions: { dish_id: string; name: string; veg_type: string; restaurant_id: string; restaurant_name: string; price: number; rating: number; eta_minutes: number; suits_the_time: boolean; suits_the_weather: boolean }[];
};
