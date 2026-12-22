// Ordering: preview, place, track, cancel.
//
// The two-step flow is the main safety rule. preview_order freezes the cart
// into a row and hands back its id as a confirmation id. place_order needs
// that id, and checks it six ways before creating an order.

import { randomBytes } from "node:crypto";

import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { db } from "../db/client";
import { cartItems, orderItems, orderPreviews, orders } from "../db/schema";
import type { User } from "./auth";
import { loadCartRows, summariseCart } from "./cart";
import { getCatalogue, type Catalogue } from "./catalogue";
import { cartFingerprint, CONFIRMATION_MINUTES } from "./confirmation";
import { AppError } from "./errors";
import {
  canCancel,
  checkDishForUser,
  etaMinutes,
  HIGH_VALUE_LIMIT,
  orderStatusAt,
  orderTimeline,
  spendFlags,
} from "./rules";

type Order = typeof orders.$inferSelect;
type OrderItem = typeof orderItems.$inferSelect;

// ---------- preview ----------

export async function previewOrder(user: User, options: { maxTotal?: number } = {}) {
  const [catalogue, rows] = await Promise.all([getCatalogue(), loadCartRows(user.id)]);
  const cart = summariseCart(user, rows, catalogue);

  if (!cart.restaurant) {
    throw new AppError("CART_EMPTY", "The cart is empty. Add a dish before previewing an order.");
  }
  if (!cart.restaurant.isOpen) {
    throw new AppError("RESTAURANT_CLOSED", `${cart.restaurant.name} is closed and is not taking orders.`);
  }
  // Checked again here, not only in add_to_cart: the profile may have changed since.
  for (const line of cart.lines) {
    const verdict = checkDishForUser(user, line.dish);
    if (!verdict.allowed) {
      throw new AppError(verdict.code, `${verdict.reason} Remove it from the cart before ordering.`);
    }
  }

  // A limit the user gave for this order ("under 300"). No summary is made above it.
  if (options.maxTotal !== undefined && cart.total > options.maxTotal) {
    throw new AppError(
      "OVER_PRICE_LIMIT",
      `The cart comes to Rs ${cart.total}, above the limit of Rs ${options.maxTotal} the user gave. Change the cart, or tell the user and ask whether they want to raise the limit.`,
      { total: cart.total, max_total: options.maxTotal },
    );
  }

  const confirmationId = `cnf_${randomBytes(16).toString("hex")}`;
  const expiresAt = new Date(Date.now() + CONFIRMATION_MINUTES * 60_000);
  const items = cart.lines.map((line) => ({
    dishId: line.dish.id,
    name: line.dish.name,
    unitPrice: line.dish.price,
    quantity: line.quantity,
  }));
  await db.insert(orderPreviews).values({
    id: confirmationId,
    userId: user.id,
    restaurantId: cart.restaurant.id,
    items,
    total: cart.total,
    prepMinutes: cart.prepMinutes,
    travelMinutes: cart.travelMinutes,
    cartHash: cartFingerprint(rows, user),
    expiresAt,
  });

  const flags = spendFlags(cart.total, user.budget);
  const needsReconfirmation = flags.overBudget || flags.highValue;
  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: { restaurant_id: cart.restaurant.id, name: cart.restaurant.name },
    items: items.map(lineOut),
    total: cart.total,
    eta_minutes: etaMinutes(cart.prepMinutes, cart.travelMinutes),
    delivery_address: user.address,
    budget: user.budget,
    over_budget: flags.overBudget,
    high_value: flags.highValue,
    needs_reconfirmation: needsReconfirmation,
    next_step: needsReconfirmation
      ? `${spendReason(cart.total, user.budget)} Show this summary to the user and ask them to confirm the total of Rs ${cart.total} explicitly. Only after they agree, call place_order with this confirmation_id and confirmed_total: ${cart.total}.`
      : "Show this summary to the user and wait for them to say yes. Only then call place_order with this confirmation_id.",
  };
}

function spendReason(total: number, budget: number): string {
  return total > HIGH_VALUE_LIMIT
    ? `This order is Rs ${total}, above Rs ${HIGH_VALUE_LIMIT}.`
    : `This order is Rs ${total}, above the user's usual budget of Rs ${budget}.`;
}

// ---------- place ----------

export async function placeOrder(user: User, confirmationId: string, confirmedTotal?: number) {
  // 1. The confirmation id must exist and belong to this user.
  const [preview] = await db
    .select()
    .from(orderPreviews)
    .where(and(eq(orderPreviews.id, confirmationId.trim()), eq(orderPreviews.userId, user.id)))
    .limit(1);
  if (!preview) {
    throw new AppError("CONFIRMATION_INVALID", "That confirmation id is not valid. Call preview_order to get one.");
  }

  const [catalogue, rows, used] = await Promise.all([
    getCatalogue(),
    loadCartRows(user.id),
    db.select({ id: orders.id }).from(orders).where(eq(orders.previewId, preview.id)).limit(1),
  ]);

  // 2. It can be used once.
  if (used.length > 0) {
    throw new AppError("CONFIRMATION_USED", "This confirmation id was already used to place an order.", {
      order_id: used[0].id,
    });
  }
  // 3. It must not have expired.
  if (preview.expiresAt.getTime() < Date.now()) {
    throw new AppError("CONFIRMATION_EXPIRED", `This confirmation id expired (they last ${CONFIRMATION_MINUTES} minutes). Call preview_order again.`);
  }
  // 4. The cart and profile must be exactly what was previewed.
  if (cartFingerprint(rows, user) !== preview.cartHash) {
    throw new AppError("CART_CHANGED", "The cart or profile changed after the preview. Call preview_order again and show the user the new summary.");
  }
  // 5. The restaurant must still be open.
  const restaurant = catalogue.restaurants.get(preview.restaurantId);
  if (!restaurant?.isOpen) {
    throw new AppError("RESTAURANT_CLOSED", "The restaurant is closed and is not taking orders.");
  }
  // 6. A total above the user's budget or above Rs 2,000 needs the amount
  //    confirmed explicitly: the first call without it is always refused.
  const flags = spendFlags(preview.total, user.budget);
  if ((flags.overBudget || flags.highValue) && confirmedTotal !== preview.total) {
    throw new AppError(
      "RECONFIRMATION_REQUIRED",
      `${spendReason(preview.total, user.budget)} Ask the user to confirm this amount again. If they agree, call place_order again with confirmed_total: ${preview.total}.`,
      { total: preview.total, budget: user.budget },
    );
  }

  const orderId = `ord_${randomBytes(8).toString("hex")}`;
  try {
    // One transaction: the order, its items, and emptying the cart all happen or none do.
    await db.batch([
      db.insert(orders).values({
        id: orderId,
        userId: user.id,
        restaurantId: preview.restaurantId,
        previewId: preview.id,
        total: preview.total,
        prepMinutes: preview.prepMinutes,
        travelMinutes: preview.travelMinutes,
        deliveryAddress: user.address, // always from the profile, never from a tool argument
      }),
      db.insert(orderItems).values(preview.items.map((item) => ({ orderId, ...item }))),
      db.delete(cartItems).where(eq(cartItems.userId, user.id)),
    ]);
  } catch (error) {
    // Two place_order calls raced past check 2: the UNIQUE constraint on
    // orders.preview_id lets only one of them through.
    if (isUniqueViolation(error)) {
      throw new AppError("CONFIRMATION_USED", "This confirmation id was already used to place an order.");
    }
    throw error;
  }
  return trackOrder(user, orderId);
}

function isUniqueViolation(error: unknown): boolean {
  const code = (value: unknown) => (value as { code?: string } | null)?.code;
  return code(error) === "23505" || code((error as { cause?: unknown } | null)?.cause) === "23505";
}

// ---------- track, cancel, list ----------

function lineOut(item: { dishId: string; name: string; unitPrice: number; quantity: number }) {
  return {
    dish_id: item.dishId,
    name: item.name,
    unit_price: item.unitPrice,
    quantity: item.quantity,
    line_total: item.unitPrice * item.quantity,
  };
}

function orderView(order: Order, items: OrderItem[], catalogue: Catalogue, now = new Date()) {
  const status = orderStatusAt(order, now);
  return {
    order_id: order.id,
    status,
    can_cancel: canCancel(status),
    restaurant: {
      restaurant_id: order.restaurantId,
      name: catalogue.restaurants.get(order.restaurantId)?.name ?? order.restaurantId,
    },
    items: items.map(lineOut),
    total: order.total,
    eta_minutes: etaMinutes(order.prepMinutes, order.travelMinutes),
    delivery_address: order.deliveryAddress,
    placed_at: order.placedAt.toISOString(),
    cancelled_at: order.cancelledAt?.toISOString() ?? null,
    // The simulator's schedule, so a client can show progress without polling blindly.
    timeline: order.cancelledAt
      ? []
      : orderTimeline(order).map((stage) => ({ status: stage.status, at: stage.at.toISOString() })),
  };
}

async function loadOrder(user: User, orderId: string): Promise<Order> {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
    .limit(1);
  // An order that exists but belongs to someone else also answers "not found".
  if (!order) throw new AppError("NOT_FOUND", `There is no order with id ${orderId}.`);
  return order;
}

export async function trackOrder(user: User, orderId: string) {
  const [catalogue, order] = await Promise.all([getCatalogue(), loadOrder(user, orderId)]);
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  return orderView(order, items, catalogue);
}

export async function cancelOrder(user: User, orderId: string) {
  const order = await loadOrder(user, orderId);
  const status = orderStatusAt(order, new Date());
  if (!canCancel(status)) {
    throw new AppError(
      "CANNOT_CANCEL",
      status === "CANCELLED"
        ? "This order is already cancelled."
        : `This order is ${status.toLowerCase().replaceAll("_", " ")} and can no longer be cancelled.`,
      { status },
    );
  }
  await db
    .update(orders)
    .set({ cancelledAt: new Date() })
    .where(and(eq(orders.id, order.id), eq(orders.userId, user.id), isNull(orders.cancelledAt)));
  return trackOrder(user, order.id);
}

export async function listOrders(user: User) {
  const [catalogue, recent] = await Promise.all([
    getCatalogue(),
    db.select().from(orders).where(eq(orders.userId, user.id)).orderBy(desc(orders.placedAt)).limit(20),
  ]);
  if (recent.length === 0) return { orders: [] };
  const items = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, recent.map((order) => order.id)));
  return {
    orders: recent.map((order) =>
      orderView(order, items.filter((item) => item.orderId === order.id), catalogue),
    ),
  };
}
