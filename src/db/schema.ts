// Database tables for Twiggy.
//
// Catalogue (restaurants, dishes) comes from the dataset and keeps its ids.
// Everything a user owns (tokens, cart, previews, orders) carries a user_id,
// and every query on those tables filters by it.

import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const TOKEN_KINDS = ["session", "mcp", "eval"] as const;

// ---------- catalogue ----------

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(), // "R001" .. "R120", as in the dataset
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    // Untrusted free text. Some rows contain prompt injections, so this
    // column is never sent to a model as-is.
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(), // "10:00-23:00"
    isOpen: boolean("is_open").notNull(), // false = takes no orders
    priceBand: integer("price_band").notNull(), // 1 (cheap) .. 4
  },
  (t) => [index("restaurants_city_idx").on(t.city)],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(), // "D0001" .. "D3000", as in the dataset
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: text("veg_type", { enum: VEG_TYPES }).notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(), // 0 .. 5
    allergens: text("allergens").array().notNull(),
    price: integer("price").notNull(), // rupees
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [index("dishes_restaurant_idx").on(t.restaurantId)],
);

// ---------- users and auth ----------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Users created by POST /api/eval/token have no email or password.
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  name: text("name").notNull(),
  diet: text("diet", { enum: DIETS }).notNull(),
  allergens: text("allergens")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(), // delivery location
  lng: doublePrecision("lng").notNull(),
  budget: integer("budget").notNull(), // usual spend per order, rupees
  isEval: boolean("is_eval").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// One row per login session or API token. Only a SHA-256 hash of the token is
// stored, so a leaked database does not leak working tokens.
export const tokens = pgTable(
  "tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    kind: text("kind", { enum: TOKEN_KINDS }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("tokens_user_idx").on(t.userId)],
);

// ---------- cart ----------

// A user has one cart: the rows here with their user_id. All items in a cart
// come from one restaurant (checked in code when adding).
export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dishId] })],
);

// ---------- ordering ----------

export type OrderLine = {
  dishId: string;
  name: string;
  unitPrice: number;
  quantity: number;
};

// preview_order writes a row here and returns its id as the confirmation id.
// place_order only works with an id from this table that belongs to the user,
// has not expired, and still matches the cart.
export const orderPreviews = pgTable(
  "order_previews",
  {
    id: text("id").primaryKey(), // the confirmation id, random
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    items: jsonb("items").$type<OrderLine[]>().notNull(), // cart snapshot
    total: integer("total").notNull(), // rupees
    prepMinutes: integer("prep_minutes").notNull(),
    travelMinutes: integer("travel_minutes").notNull(),
    cartHash: text("cart_hash").notNull(), // fingerprint of the cart at preview time
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("order_previews_user_idx").on(t.userId)],
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    // UNIQUE: the database itself refuses a second order for the same
    // confirmation id, even if two place_order calls arrive together.
    previewId: text("preview_id")
      .notNull()
      .unique()
      .references(() => orderPreviews.id),
    total: integer("total").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    travelMinutes: integer("travel_minutes").notNull(),
    deliveryAddress: text("delivery_address").notNull(), // copied from the profile
    // Status is not stored. The simulator derives it from placed_at and the
    // two durations above; cancelled_at freezes it as CANCELLED.
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [index("orders_user_idx").on(t.userId)],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    name: text("name").notNull(), // name and price are copied at order time
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] })],
);

// ---------- group orders ----------

// A group order lets friends add dishes from a shared link, without an account.
// It is only a list: nothing is ordered from it. The host moves the list into
// their own cart, where every cart rule applies, and orders as usual.
export const groupOrders = pgTable(
  "group_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // The secret in the shared link. Whoever has it can add dishes, nothing more.
    code: text("code").notNull().unique(),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Set when the host moves the list to their cart, or starts another group order.
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [index("group_orders_host_idx").on(t.hostId)],
);

export const groupOrderItems = pgTable(
  "group_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    guestName: text("guest_name").notNull(), // typed by the friend; shown to people, never sent to the model
    // A random value kept in the friend's browser, so they can remove their own picks and nobody else's.
    guestKey: text("guest_key").notNull(),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    quantity: integer("quantity").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("group_order_items_group_idx").on(t.groupId)],
);
