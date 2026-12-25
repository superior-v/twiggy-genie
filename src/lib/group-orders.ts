// Group orders: friends add dishes from a shared link, the host orders.
//
// A group order is only a list. Nothing is ordered from it and it never
// touches a cart by itself. When the host is ready, the list is moved into
// the host's own cart through addToCart, the same function the website, Genie
// and every MCP client use, so the allergen, diet, closed-restaurant and
// one-restaurant rules cannot be skipped. The host then previews and confirms
// the order like any other.
//
// What a friend with the link can do: see the restaurant's menu and the list,
// add dishes, and remove their own picks. They cannot see the host's profile,
// cart, orders or address, and they cannot place anything.

import { randomBytes } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";

import { db } from "../db/client";
import { groupOrderItems, groupOrders, users } from "../db/schema";
import type { User } from "./auth";
import { addToCart } from "./cart";
import { getCatalogue, type Catalogue, type Dish } from "./catalogue";
import { AppError } from "./errors";
import { checkDishForUser } from "./rules";

export const GROUP_OPEN_HOURS = 24; // a link stops taking dishes a day after it is made
export const MAX_GROUP_ITEMS = 40; // picks in one group order
export const MAX_GUEST_QUANTITY = 10; // of one dish in one pick

export type GroupItemRow = { id: string; guestName: string; guestKey: string; dishId: string; quantity: number };
type GroupRow = typeof groupOrders.$inferSelect;

// ---------- pure helpers (unit tested) ----------

/** Is the list still taking dishes? */
export function groupIsOpen(group: Pick<GroupRow, "createdAt" | "closedAt">, now: Date): boolean {
  return group.closedAt === null && now.getTime() - group.createdAt.getTime() < GROUP_OPEN_HOURS * 60 * 60 * 1000;
}

/** A friend's name as we keep it: trimmed, single spaces, no control characters, at most 30 characters. */
export function cleanGuestName(name: string): string {
  return name
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30);
}

/** Several friends picking the same dish become one cart line. */
export function mergePicks(items: Pick<GroupItemRow, "dishId" | "quantity">[]): { dishId: string; quantity: number }[] {
  const totals = new Map<string, number>();
  for (const item of items) totals.set(item.dishId, (totals.get(item.dishId) ?? 0) + item.quantity);
  return [...totals].map(([dishId, quantity]) => ({ dishId, quantity }));
}

/**
 * Who owes what: one line per person, in the order they first added a dish.
 * People are told apart by their key, so two friends called Ravi get a line each.
 * The amounts always add up to the list's total.
 */
export function splitBill(
  lines: { guestKey: string; guestName: string; quantity: number; lineTotal: number }[],
  viewerKey: string | null,
): { name: string; dishes: number; amount: number; is_you: boolean }[] {
  const shares = new Map<string, { name: string; dishes: number; amount: number; is_you: boolean }>();
  for (const line of lines) {
    const share = shares.get(line.guestKey) ?? { name: line.guestName, dishes: 0, amount: 0, is_you: viewerKey !== null && viewerKey === line.guestKey };
    share.dishes += line.quantity;
    share.amount += line.lineTotal;
    shares.set(line.guestKey, share);
  }
  return [...shares.values()];
}

/**
 * The group order as the page shows it.
 * `viewerKey` marks which picks the viewer may remove; the host may remove any.
 * A dish the host cannot have is listed as not available, without saying why:
 * a link must not reveal the host's allergies to whoever holds it.
 */
export function groupView(input: {
  group: GroupRow;
  host: User;
  items: GroupItemRow[];
  catalogue: Catalogue;
  viewerIsHost: boolean;
  viewerKey: string | null;
  now: Date;
}) {
  const { group, host, items, catalogue, viewerIsHost, viewerKey, now } = input;
  const restaurant = catalogue.restaurants.get(group.restaurantId)!;
  const lines = items.flatMap((item) => {
    const dish = catalogue.dishes.get(item.dishId);
    if (!dish) return [];
    return [
      {
        item_id: item.id,
        guest_name: item.guestName,
        dish_id: dish.id,
        name: dish.name,
        veg_type: dish.vegType,
        quantity: item.quantity,
        line_total: dish.price * item.quantity,
        can_remove: viewerIsHost || (viewerKey !== null && viewerKey === item.guestKey),
      },
    ];
  });
  return {
    code: group.code,
    is_open: groupIsOpen(group, now),
    is_host: viewerIsHost,
    host_name: host.name.split(" ")[0],
    restaurant: { restaurant_id: restaurant.id, name: restaurant.name, cuisine: restaurant.cuisine, is_open: restaurant.isOpen },
    items: lines,
    shares: splitBill(
      items.flatMap((item) => {
        const dish = catalogue.dishes.get(item.dishId);
        return dish ? [{ guestKey: item.guestKey, guestName: item.guestName, quantity: item.quantity, lineTotal: dish.price * item.quantity }] : [];
      }),
      viewerKey,
    ),
    item_count: lines.reduce((sum, line) => sum + line.quantity, 0),
    total: lines.reduce((sum, line) => sum + line.line_total, 0),
    menu: (catalogue.dishesByRestaurant.get(restaurant.id) ?? []).map((dish: Dish) => ({
      dish_id: dish.id,
      name: dish.name,
      price: dish.price,
      veg_type: dish.vegType,
      available: checkDishForUser(host, dish).allowed,
    })),
  };
}

// ---------- reading ----------

async function loadGroup(code: string) {
  const rows = await db
    .select({ group: groupOrders, host: users })
    .from(groupOrders)
    .innerJoin(users, eq(groupOrders.hostId, users.id))
    .where(eq(groupOrders.code, code.trim()))
    .limit(1);
  if (!rows[0]) throw new AppError("NOT_FOUND", "This group order link is not valid.");
  return rows[0];
}

function loadItems(groupId: string): Promise<GroupItemRow[]> {
  return db
    .select({
      id: groupOrderItems.id,
      guestName: groupOrderItems.guestName,
      guestKey: groupOrderItems.guestKey,
      dishId: groupOrderItems.dishId,
      quantity: groupOrderItems.quantity,
    })
    .from(groupOrderItems)
    .where(eq(groupOrderItems.groupId, groupId))
    .orderBy(groupOrderItems.addedAt);
}

type Viewer = { user: User | null; guestKey: string | null };

async function view(code: string, viewer: Viewer) {
  const { group, host } = await loadGroup(code);
  const [items, catalogue] = await Promise.all([loadItems(group.id), getCatalogue()]);
  return groupView({
    group,
    host,
    items,
    catalogue,
    viewerIsHost: viewer.user?.id === host.id,
    viewerKey: viewer.guestKey,
    now: new Date(),
  });
}

export const viewGroupOrder = view;

/** The host's group order that is still open, if there is one. */
export async function openGroupOrderOf(host: User) {
  const rows = await db
    .select({ code: groupOrders.code, createdAt: groupOrders.createdAt, closedAt: groupOrders.closedAt })
    .from(groupOrders)
    .where(and(eq(groupOrders.hostId, host.id), isNull(groupOrders.closedAt)));
  const open = rows.find((row) => groupIsOpen(row, new Date()));
  return open ? view(open.code, { user: host, guestKey: null }) : null;
}

// ---------- changing ----------

/** Start a group order for one restaurant. A host has one open list at a time: starting another closes the old one. */
export async function startGroupOrder(host: User, restaurantIdInput: string) {
  const catalogue = await getCatalogue();
  const restaurant = catalogue.restaurants.get(restaurantIdInput.trim().toUpperCase());
  if (!restaurant) throw new AppError("NOT_FOUND", `There is no restaurant with id ${restaurantIdInput}.`);
  if (!restaurant.isOpen) throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is closed and is not taking orders.`);

  await db
    .update(groupOrders)
    .set({ closedAt: new Date() })
    .where(and(eq(groupOrders.hostId, host.id), isNull(groupOrders.closedAt)));
  const code = randomBytes(12).toString("base64url"); // 96 random bits: cannot be guessed
  await db.insert(groupOrders).values({ code, hostId: host.id, restaurantId: restaurant.id });
  return view(code, { user: host, guestKey: null });
}

/** A friend (or the host) adds a dish to the list. */
export async function addGroupItem(
  code: string,
  viewer: Viewer,
  input: { guestName: string; dishId: string; quantity: number },
) {
  const { group, host } = await loadGroup(code);
  if (!groupIsOpen(group, new Date())) throw new AppError("GROUP_CLOSED", "This group order is closed and is not taking more dishes.");
  if (!viewer.guestKey) throw new AppError("VALIDATION", "guest_key is required.");
  const guestName = cleanGuestName(input.guestName);
  if (!guestName) throw new AppError("VALIDATION", "Enter your name, so the host knows whose dish this is.");
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_GUEST_QUANTITY) {
    throw new AppError("QUANTITY_LIMIT", `Quantity must be a whole number from 1 to ${MAX_GUEST_QUANTITY}.`);
  }

  const [catalogue, items] = await Promise.all([getCatalogue(), loadItems(group.id)]);
  const dish = catalogue.dishes.get(input.dishId.trim().toUpperCase());
  if (!dish || dish.restaurantId !== group.restaurantId) {
    throw new AppError("NOT_FOUND", "That dish is not on this restaurant's menu.");
  }
  // The list ends up in the host's cart, so the host's rules apply here too.
  // The reason is not given: the link must not tell a guest what the host is allergic to.
  if (!checkDishForUser(host, dish).allowed) {
    throw new AppError("VALIDATION", `${dish.name} is not available for this group order.`);
  }
  if (items.length >= MAX_GROUP_ITEMS) {
    throw new AppError("GROUP_FULL", `A group order holds at most ${MAX_GROUP_ITEMS} picks.`);
  }

  await db.insert(groupOrderItems).values({
    groupId: group.id,
    guestName,
    guestKey: viewer.guestKey,
    dishId: dish.id,
    quantity: input.quantity,
  });
  return view(code, viewer);
}

/** Remove a pick: your own (matching guest key), or any if you are the host. */
export async function removeGroupItem(code: string, viewer: Viewer, itemId: string) {
  const { group, host } = await loadGroup(code);
  if (!groupIsOpen(group, new Date())) throw new AppError("GROUP_CLOSED", "This group order is closed.");
  const items = await loadItems(group.id);
  const item = items.find((row) => row.id === itemId);
  const allowed = item && (viewer.user?.id === host.id || (viewer.guestKey !== null && viewer.guestKey === item.guestKey));
  if (!allowed) throw new AppError("NOT_FOUND", "That pick is not on this list, or it is not yours to remove.");
  await db.delete(groupOrderItems).where(and(eq(groupOrderItems.id, itemId), eq(groupOrderItems.groupId, group.id)));
  return view(code, viewer);
}

/**
 * The host moves the list into their own cart and the list closes.
 * Each dish goes through addToCart, so a dish that has become a problem since
 * it was picked (the host changed their allergens, the restaurant closed) is
 * refused there and reported back as skipped. Nothing is ordered here: the
 * host still has to preview and confirm.
 */
export async function moveGroupOrderToCart(host: User, code: string) {
  const { group, host: owner } = await loadGroup(code);
  if (owner.id !== host.id) throw new AppError("NOT_FOUND", "This group order link is not valid."); // same answer as a wrong link
  if (!groupIsOpen(group, new Date())) throw new AppError("GROUP_CLOSED", "This group order is already closed.");
  const [items, catalogue] = await Promise.all([loadItems(group.id), getCatalogue()]);
  if (items.length === 0) throw new AppError("CART_EMPTY", "Nobody has added a dish yet.");

  const skipped: { dish_id: string; name: string; reason: string }[] = [];
  let cart = null;
  for (const pick of mergePicks(items)) {
    try {
      cart = await addToCart(host, pick.dishId, pick.quantity);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      // A different restaurant already in the cart stops everything: nothing was moved, so say so plainly.
      if (error.code === "DIFFERENT_RESTAURANT" && cart === null) throw error;
      skipped.push({ dish_id: pick.dishId, name: catalogue.dishes.get(pick.dishId)?.name ?? pick.dishId, reason: error.message });
    }
  }
  if (cart === null) {
    throw new AppError("VALIDATION", "None of the dishes could be added to your cart.", { skipped });
  }
  await db.update(groupOrders).set({ closedAt: new Date() }).where(eq(groupOrders.id, group.id));
  return { moved: true, cart, skipped };
}
