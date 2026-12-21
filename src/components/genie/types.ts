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
