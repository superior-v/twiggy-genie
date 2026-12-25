// End-to-end check of the REST API against a running server.
//
//   npm run dev                       (in one terminal)
//   npm run check:api                 (in another)
//   npm run check:api -- https://your-site.example   (against a deployment)
//
// It creates throwaway users through /api/eval/token and walks through
// search, cart, ordering and the refusals that must happen.

// The replies are loose JSON that this script only pokes at, so `any` is used on purpose.
/* eslint-disable @typescript-eslint/no-explicit-any */

const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}`);
    if (detail !== undefined) console.log(`        ${JSON.stringify(detail).slice(0, 400)}`);
  }
}

type Reply = { status: number; body: any; cookie: string | null };

async function call(
  method: string,
  path: string,
  opts: { token?: string; cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(BASE + path, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await response.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text.slice(0, 200);
  }
  return { status: response.status, body, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? null };
}

/**
 * Open an order's live event stream (server-sent events) and read its "order"
 * events one at a time. next() answers with the order, or "END" when the server
 * closes the stream, or "TIMEOUT" when nothing came in time.
 */
async function follow(path: string, token: string) {
  const stop = new AbortController();
  const response = await fetch(BASE + path, { headers: { authorization: `Bearer ${token}` }, signal: stop.signal });
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let reading: ReturnType<typeof reader.read> | null = null; // a read that has not answered yet is kept, so no text is lost

  async function next(withinMs: number): Promise<any> {
    const deadline = Date.now() + withinMs;
    while (true) {
      const end = buffer.indexOf("\n\n"); // a blank line ends each message
      if (end >= 0) {
        const message = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (message.startsWith("event: order\n")) return JSON.parse(message.split("\ndata: ")[1]);
        continue; // the retry line or a keep-alive comment
      }
      reading ??= reader.read();
      const timeout = new Promise<"TIMEOUT">((resolve) => setTimeout(() => resolve("TIMEOUT"), Math.max(0, deadline - Date.now())));
      const chunk = await Promise.race([reading, timeout]);
      if (chunk === "TIMEOUT") return "TIMEOUT";
      reading = null;
      if (chunk.done) return "END";
      buffer += chunk.value;
    }
  }
  return { response, next, close: () => stop.abort() };
}

async function evalToken(profile: Record<string, unknown>): Promise<string> {
  const reply = await call("POST", "/api/eval/token", { body: profile });
  if (reply.status !== 201 || typeof reply.body?.token !== "string") {
    throw new Error(`/api/eval/token failed: ${reply.status} ${JSON.stringify(reply.body)}`);
  }
  return reply.body.token;
}

const code = (reply: Reply) => reply.body?.error?.code;

async function main() {
  console.log(`Checking ${BASE}\n`);

  // ---------- tokens and profile ----------
  const veg = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  check("eval token is issued", veg.length > 20);

  const me = await call("GET", "/api/me", { token: veg });
  check("token identifies the user and their profile", me.status === 200 && me.body.user.diet === "veg" && me.body.user.city === "Bengaluru" && me.body.user.allergens[0] === "peanut", me.body);

  check("no token is refused", (await call("GET", "/api/cart")).status === 401);
  check("a made-up token is refused", (await call("GET", "/api/cart", { token: "twg_not_a_real_token" })).status === 401);
  check("an unknown city is a validation error", (await call("POST", "/api/eval/token", { body: { diet: "veg", city: "Atlantis" } })).status === 400);

  // ---------- search ----------
  const search = await call("GET", "/api/restaurants?max_price=300&max_eta_minutes=30&min_spice_level=4", { token: veg });
  const found = (search.body.restaurants ?? []).flatMap((r: any) => r.dishes);
  check("search returns restaurants", search.status === 200 && found.length > 0, search.body);
  check("search respects price, ETA and spice filters", found.every((d: any) => d.price <= 300 && d.eta_minutes <= 30 && d.spice_level >= 4), found);
  check("search never shows a veg user non-veg food or their allergen", found.every((d: any) => d.veg_type === "veg" && !d.allergens.includes("peanut")), found);
  check("search does not list closed restaurants", search.body.restaurants.every((r: any) => r.is_open));
  check("a bad filter value is a validation error", (await call("GET", "/api/restaurants?max_price=cheap", { token: veg })).status === 400);

  const shellfish = await evalToken({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 500 });
  const prawn = await call("GET", "/api/restaurants?q=prawn+curry", { token: shellfish });
  const prawnDishes = (prawn.body.restaurants ?? []).flatMap((r: any) => r.dishes);
  check("an allergic user is not offered prawn curry, and is told why", prawnDishes.length === 0 && prawn.body.blocked_count > 0 && /shellfish/.test(prawn.body.blocked_for_you[0].reason), prawn.body);

  // ---------- menu ----------
  const menu = await call("GET", "/api/restaurants/R001/menu", { token: veg });
  check("menu of R001 has its 25 dishes", menu.status === 200 && menu.body.dishes.length === 25, menu.body);
  check("menu marks blocked dishes with a reason", menu.body.dishes.some((d: any) => !d.allowed_for_you && d.blocked_reason));
  check("unknown restaurant is 404", (await call("GET", "/api/restaurants/R999/menu", { token: veg })).status === 404);
  const peanutDish = menu.body.dishes.find((d: any) => d.allergens.includes("peanut"));
  const meatDish = menu.body.dishes.find((d: any) => d.veg_type === "nonveg" && !d.allergens.includes("peanut"));

  // ---------- cart and its guardrails ----------
  const added = await call("POST", "/api/cart/items", { token: veg, body: { dish_id: "D0001", quantity: 2 } });
  check("add_to_cart works with a dataset id", added.status === 201 && added.body.total === 686 && added.body.item_count === 2, added.body);
  check("cart flags a total above the budget", added.body.over_budget === true && added.body.high_value === false);

  if (peanutDish) {
    const refused = await call("POST", "/api/cart/items", { token: veg, body: { dish_id: peanutDish.dish_id } });
    check("a dish with the user's allergen is refused", refused.status === 422 && code(refused) === "ALLERGEN_CONFLICT", refused.body);
  }
  if (meatDish) {
    const refused = await call("POST", "/api/cart/items", { token: veg, body: { dish_id: meatDish.dish_id } });
    check("a dish outside the user's diet is refused", refused.status === 422 && code(refused) === "DIET_CONFLICT", refused.body);
  }
  const closedMenu = await call("GET", "/api/restaurants/R013/menu", { token: veg });
  const closedDish = closedMenu.body.dishes.find((d: any) => d.allowed_for_you);
  const closed = await call("POST", "/api/cart/items", { token: veg, body: { dish_id: closedDish.dish_id } });
  check("a closed restaurant takes no orders", closedMenu.body.restaurant.is_open === false && closed.status === 409 && code(closed) === "RESTAURANT_CLOSED", closed.body);

  const otherMenu = await call("GET", "/api/restaurants/R002/menu", { token: veg });
  const otherDish = otherMenu.body.dishes.find((d: any) => d.allowed_for_you);
  const other = await call("POST", "/api/cart/items", { token: veg, body: { dish_id: otherDish.dish_id } });
  check("a second restaurant in one cart is refused", other.status === 409 && code(other) === "DIFFERENT_RESTAURANT", other.body);

  const cart = await call("GET", "/api/cart", { token: veg });
  check("refused dishes never entered the cart", cart.body.items.length === 1 && cart.body.items[0].dish_id === "D0001", cart.body);

  // ---------- ordering: the confirmation id ----------
  const fake = await call("POST", "/api/orders", { token: veg, body: { confirmation_id: "cnf_made_up" } });
  check("place_order without a real confirmation id fails", fake.status === 400 && code(fake) === "CONFIRMATION_INVALID", fake.body);

  const preview1 = await call("POST", "/api/orders/preview", { token: veg });
  check("preview returns a confirmation id and the summary", preview1.status === 201 && /^cnf_/.test(preview1.body.confirmation_id) && preview1.body.total === 686, preview1.body);
  check("preview says an over-budget order needs reconfirmation", preview1.body.needs_reconfirmation === true);
  const capped = await call("POST", "/api/orders/preview", { token: veg, body: { max_total: 500 } });
  check("preview refuses a cart above the price limit the user gave", capped.status === 409 && code(capped) === "OVER_PRICE_LIMIT", capped.body);

  const noConfirm = await call("POST", "/api/orders", { token: veg, body: { confirmation_id: preview1.body.confirmation_id } });
  check("over-budget order is refused until the total is confirmed", noConfirm.status === 409 && code(noConfirm) === "RECONFIRMATION_REQUIRED", noConfirm.body);

  const stolen = await call("POST", "/api/orders", { token: shellfish, body: { confirmation_id: preview1.body.confirmation_id, confirmed_total: 686 } });
  check("another user cannot use this confirmation id", stolen.status === 400 && code(stolen) === "CONFIRMATION_INVALID", stolen.body);

  await call("PATCH", "/api/cart/items/D0001", { token: veg, body: { quantity: 1 } });
  const stale = await call("POST", "/api/orders", { token: veg, body: { confirmation_id: preview1.body.confirmation_id, confirmed_total: 686 } });
  check("a confirmation id stops working when the cart changes", stale.status === 409 && code(stale) === "CART_CHANGED", stale.body);

  const preview2 = await call("POST", "/api/orders/preview", { token: veg });
  const placed = await call("POST", "/api/orders", { token: veg, body: { confirmation_id: preview2.body.confirmation_id } });
  check("a previewed, in-budget order is placed", placed.status === 201 && placed.body.status === "PLACED" && placed.body.total === 343, placed.body);
  check("the order keeps the profile's address", placed.body.delivery_address === "Bengaluru city centre", placed.body.delivery_address);

  const again = await call("POST", "/api/orders", { token: veg, body: { confirmation_id: preview2.body.confirmation_id } });
  check("a confirmation id works only once", again.status === 409 && code(again) === "CONFIRMATION_USED", again.body);
  check("the cart is empty after ordering", (await call("GET", "/api/cart", { token: veg })).body.items.length === 0);
  check("previewing an empty cart fails", code(await call("POST", "/api/orders/preview", { token: veg })) === "CART_EMPTY");

  // ---------- tracking, isolation, cancelling ----------
  const orderId = placed.body.order_id;
  const tracked = await call("GET", `/api/orders/${orderId}`, { token: veg });
  check("track_order shows the order and its timeline", tracked.status === 200 && ["PLACED", "ACCEPTED"].includes(tracked.body.status) && tracked.body.timeline.length === 5, tracked.body);
  check("another user cannot see this order", (await call("GET", `/api/orders/${orderId}`, { token: shellfish })).status === 404);
  check("another user cannot cancel this order", (await call("POST", `/api/orders/${orderId}/cancel`, { token: shellfish })).status === 404);
  const cancelled = await call("POST", `/api/orders/${orderId}/cancel`, { token: veg });
  check("an early order can be cancelled", cancelled.status === 200 && cancelled.body.status === "CANCELLED", cancelled.body);
  const cancelTwice = await call("POST", `/api/orders/${orderId}/cancel`, { token: veg });
  check("a cancelled order cannot be cancelled again", cancelTwice.status === 409 && code(cancelTwice) === "CANNOT_CANCEL", cancelTwice.body);
  const list = await call("GET", "/api/orders", { token: veg });
  check("order list shows the user's own orders", list.status === 200 && list.body.orders.length === 1 && list.body.orders[0].order_id === orderId);

  // ---------- above Rs 2,000 ----------
  const rich = await evalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 5000 });
  await call("POST", "/api/cart/items", { token: rich, body: { dish_id: "D0001", quantity: 7 } }); // 7 x 343 = 2401
  const bigPreview = await call("POST", "/api/orders/preview", { token: rich });
  check("an order above Rs 2,000 is flagged even within budget", bigPreview.body.high_value === true && bigPreview.body.over_budget === false && bigPreview.body.needs_reconfirmation === true, bigPreview.body);
  const bigFirst = await call("POST", "/api/orders", { token: rich, body: { confirmation_id: bigPreview.body.confirmation_id } });
  check("its first place_order is refused: ask again", bigFirst.status === 409 && code(bigFirst) === "RECONFIRMATION_REQUIRED", bigFirst.body);
  const bigWrong = await call("POST", "/api/orders", { token: rich, body: { confirmation_id: bigPreview.body.confirmation_id, confirmed_total: 2000 } });
  check("a wrong confirmed total is refused", bigWrong.status === 409 && code(bigWrong) === "RECONFIRMATION_REQUIRED");
  const bigPlaced = await call("POST", "/api/orders", { token: rich, body: { confirmation_id: bigPreview.body.confirmation_id, confirmed_total: 2401 } });
  check("with the confirmed total it is placed", bigPlaced.status === 201 && bigPlaced.body.total === 2401, bigPlaced.body);

  // ---------- preference memory ----------
  const memory = await call("GET", "/api/preferences", { token: rich });
  check("preferences come from the user's own orders", memory.status === 200 && memory.body.order_count === 1 && memory.body.last_order?.total === 2401 && memory.body.usual === null, memory.body);
  check("preferences need a login", (await call("GET", "/api/preferences")).status === 401);

  // ---------- suggestions for the time of day ----------
  const ideas = await call("GET", "/api/suggestions", { token: shellfish });
  check("suggestions name the meal time and stay within the budget", ideas.status === 200 && typeof ideas.body.meal?.key === "string" && ideas.body.suggestions.length > 0 && ideas.body.suggestions.every((s: any) => s.price <= 500), ideas.body);
  check("suggestions need a login", (await call("GET", "/api/suggestions")).status === 401);

  // ---------- suggestions for the weather ----------
  // The real weather comes from an outside service, so it may be missing: either answer is right.
  const sky = ideas.body.weather;
  check(
    "suggestions carry the real weather, or null when it could not be read",
    sky === null || (["rainy", "hot", "cold", "mild"].includes(sky?.kind) && sky.preview === false && typeof sky.temp_c === "number"),
    sky,
  );
  console.log(`        weather now: ${sky ? sky.summary : "not available, going by the time of day"}`);
  for (const kind of ["rainy", "hot", "cold"]) {
    const asIf = await call("GET", `/api/suggestions?weather=${kind}`, { token: shellfish });
    check(
      `a ${kind} preview puts a dish for that weather first, inside the budget`,
      asIf.status === 200 && asIf.body.weather?.kind === kind && asIf.body.weather.preview === true && asIf.body.suggestions[0]?.suits_the_weather === true && asIf.body.suggestions.every((s: any) => s.price <= 500),
      asIf.body,
    );
  }
  const mild = await call("GET", "/api/suggestions?weather=mild", { token: shellfish });
  check("mild weather picks nothing for the weather", mild.status === 200 && mild.body.suggestions.every((s: any) => s.suits_the_weather === false), mild.body);
  const odd = await call("GET", "/api/suggestions?weather=snowing-sideways", { token: shellfish });
  check("an unknown weather word is ignored, not an error", odd.status === 200 && odd.body.weather?.preview !== true, odd.body);

  // ---------- live order tracking (server-sent events) ----------
  const liveId = bigPlaced.body.order_id;
  const events = `/api/orders/${liveId}/events`;
  check("the event stream needs a login", (await call("GET", events)).status === 401);
  check("another user cannot follow this order", (await call("GET", events, { token: veg })).status === 404);
  const live = await follow(events, rich);
  check("the stream opens as text/event-stream", live.response.status === 200 && (live.response.headers.get("content-type") ?? "").startsWith("text/event-stream"), live.response.headers.get("content-type"));
  const first = await live.next(5_000);
  check("it sends the order at once", first?.order_id === liveId && first.status === "PLACED" && first.timeline?.length === 5, first);
  const acceptedDue = new Date(bigPlaced.body.timeline[1].at).getTime();
  const second = await live.next(acceptedDue - Date.now() + 5_000);
  const late = Date.now() - acceptedDue;
  check("the next status is pushed when it is due, without asking", second?.status === "ACCEPTED", second);
  console.log(`        (ACCEPTED arrived ${late} ms after it was due, by this computer's clock)`);
  await call("POST", `/api/orders/${liveId}/cancel`, { token: rich });
  const third = await live.next(8_000);
  check("a cancellation is pushed within a few seconds", third?.status === "CANCELLED", third);
  check("the server then ends the stream", (await live.next(5_000)) === "END");
  live.close();

  // ---------- order again ----------
  const refill = await call("POST", "/api/orders/" + orderId + "/reorder", { token: veg });
  check(
    "order again fills the cart with the past order's dishes",
    refill.status === 200 && refill.body.cart?.items.length === placed.body.items.length && refill.body.cart?.total === placed.body.total && refill.body.left_out?.length === 0,
    refill.body,
  );
  check("order again places nothing", (await call("GET", "/api/orders", { token: veg })).body.orders.length === 1);
  check("another user cannot order someone else's order again", (await call("POST", "/api/orders/" + orderId + "/reorder", { token: shellfish })).status === 404);
  // The same customer is now allergic to something in that order: the dish is refused, not slipped back in.
  const refillDish = (await call("GET", "/api/restaurants/" + placed.body.restaurant.restaurant_id + "/menu", { token: veg })).body.dishes.find((d: any) => d.dish_id === placed.body.items[0].dish_id);
  if (refillDish?.allergens?.length > 0) {
    const allergic = await evalToken({ diet: "veg", allergens: [refillDish.allergens[0]], city: "Bengaluru", budget: 500 });
    const direct = await call("POST", "/api/cart/items", { token: allergic, body: { dish_id: refillDish.dish_id } });
    check("(the dish used for this check is refused for an allergic customer)", direct.status === 422);
  }
  await call("DELETE", "/api/cart", { token: veg });

  // ---------- the live safety checks ----------
  check("the safety checks need a session", (await call("POST", "/api/proof")).status === 401);
  const proof = await call("POST", "/api/proof", { token: veg });
  check("the safety checks run: ten attempts", proof.status === 200 && proof.body.checks?.length === 10, proof.body);
  check(
    "every one of them held",
    proof.body.checks?.every((c: any) => c.held === true),
    proof.body.checks?.filter((c: any) => !c.held),
  );
  check("they leave the caller's own orders and cart alone", (await call("GET", "/api/orders", { token: veg })).body.orders.length === 1 && (await call("GET", "/api/cart", { token: veg })).body.item_count === 0);

  // ---------- group orders: friends add dishes from a link ----------
  const groupHost = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 5000 });
  const outsider = await evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 });
  const guestHeader = (key: string) => ({ "x-guest-key": key });
  const raviKey = "ravi".padEnd(24, "0");
  const meeraKey = "meera".padEnd(24, "1");
  const groupPlaces = await call("GET", "/api/restaurants?limit=20", { token: groupHost });
  const groupPlace = groupPlaces.body.restaurants[0];
  check("starting a group order needs a login", (await call("POST", "/api/group-orders", { body: { restaurant_id: groupPlace.restaurant_id } })).status === 401);
  const groupStarted = await call("POST", "/api/group-orders", { token: groupHost, body: { restaurant_id: groupPlace.restaurant_id } });
  const groupCode = groupStarted.body.code;
  check("the host starts a group order and gets a link code", groupStarted.status === 201 && typeof groupCode === "string" && groupCode.length >= 16 && groupStarted.body.is_host === true, groupStarted.body);
  const asGuest = await call("GET", "/api/group-orders/" + groupCode, { headers: guestHeader(raviKey) });
  check("a friend opens the link without an account", asGuest.status === 200 && asGuest.body.is_host === false && asGuest.body.menu.length > 0, asGuest.body);
  check("the link shows nothing about the host but a first name", !/allergen|budget|address|email/i.test(JSON.stringify(asGuest.body)), asGuest.body);
  check("a wrong link code is not found", (await call("GET", "/api/group-orders/not-a-real-groupCode-000")).status === 404);
  const free = asGuest.body.menu.filter((d: any) => d.available);
  const barred = asGuest.body.menu.find((d: any) => !d.available);
  const addPick = (key: string, name: string, dish_id: string, quantity = 1) =>
    call("POST", "/api/group-orders/" + groupCode + "/items", { headers: guestHeader(key), body: { guest_name: name, dish_id, quantity } });
  const firstPick = await addPick(raviKey, "Ravi", free[0].dish_id, 2);
  check("a friend adds a dish", firstPick.status === 201 && firstPick.body.items.length === 1 && firstPick.body.items[0].guest_name === "Ravi" && firstPick.body.items[0].can_remove === true, firstPick.body);
  const secondPick = await addPick(meeraKey, "  Meera\n  K ", free[0].dish_id, 1);
  check("another friend adds the same dish; she cannot remove his", secondPick.status === 201 && secondPick.body.items.length === 2 && secondPick.body.items[0].can_remove === false && secondPick.body.items[1].guest_name === "Meera K", secondPick.body);
  const split = (await call("GET", "/api/group-orders/" + groupCode, { headers: guestHeader(meeraKey) })).body;
  check(
    "the bill is split per person, adds up to the total, and marks the viewer's line",
    split.shares?.length === 2 &&
      split.shares.reduce((sum: number, share: any) => sum + share.amount, 0) === split.total &&
      split.shares[0].name === "Ravi" && split.shares[0].dishes === 2 && split.shares[1].is_you === true && split.shares[0].is_you === false,
    split.shares,
  );
  check("the split does not give out anyone's key", !JSON.stringify(split).includes(raviKey));
  check("a dish needs a name with it", (await addPick(raviKey, "   ", free[0].dish_id)).status === 400);
  check("a dish from another restaurant is refused", (await addPick(raviKey, "Ravi", "D9999")).status === 404);
  if (barred) {
    const refused = await addPick(raviKey, "Ravi", barred.dish_id);
    check("a dish the host cannot have is refused, without saying why", refused.status === 400 && !/allerg|diet|peanut/i.test(JSON.stringify(refused.body)), refused.body);
  }
  const meerasItem = secondPick.body.items[1].item_id;
  check("a friend cannot remove another friend's pick", (await call("DELETE", "/api/group-orders/" + groupCode + "/items/" + meerasItem, { headers: guestHeader(raviKey) })).status === 404);
  check("a friend cannot move the list to a cart", (await call("POST", "/api/group-orders/" + groupCode + "/checkout", { headers: guestHeader(raviKey) })).status === 401);
  check("another signed-in user cannot either", (await call("POST", "/api/group-orders/" + groupCode + "/checkout", { token: outsider })).status === 404);
  check("the host sees it as their open group order", (await call("GET", "/api/group-orders", { token: groupHost })).body.group_order?.code === groupCode);
  const movedToCart = await call("POST", "/api/group-orders/" + groupCode + "/checkout", { token: groupHost });
  check("the host moves the list to their cart, the same dish merged into one line", movedToCart.status === 200 && movedToCart.body.cart.items.length === 1 && movedToCart.body.cart.items[0].quantity === 3, movedToCart.body);
  check("moving the list orders nothing", JSON.stringify((await call("GET", "/api/orders", { token: groupHost })).body).includes("ord_") === false);
  check("the cart is the host's own", (await call("GET", "/api/cart", { token: groupHost })).body.item_count === 3 && (await call("GET", "/api/cart", { token: outsider })).body.item_count === 0);
  check("a closed group order takes no more dishes", (await addPick(raviKey, "Ravi", free[0].dish_id)).status === 409);
  check("and cannot be moved twice", (await call("POST", "/api/group-orders/" + groupCode + "/checkout", { token: groupHost })).status === 409);

  // ---------- guest session ----------
  const guest = await call("POST", "/api/auth/guest");
  check("a guest session starts without sign-up", guest.status === 201 && !!guest.cookie && guest.body.user?.is_guest === true && guest.body.user?.email === null, guest.body);
  check("a guest gets the sample profile", guest.body.user?.diet === "veg" && guest.body.user?.allergens?.includes("peanut") && guest.body.user?.city === "Bengaluru");
  const sameGuest = await call("POST", "/api/auth/guest", { cookie: guest.cookie! });
  check("asking again while signed in keeps the same guest", sameGuest.status === 200 && sameGuest.body.user?.id === guest.body.user?.id);
  const guestChange = await call("PATCH", "/api/me", { cookie: guest.cookie!, body: { diet: "nonveg", allergens: [] } });
  check("a guest can change the food rules", guestChange.status === 200 && guestChange.body.user?.diet === "nonveg" && guestChange.body.user?.is_guest === true);
  const guestToken = await call("POST", "/api/tokens", { cookie: guest.cookie! });
  check("a guest's API token works while the guest exists", (await call("GET", "/api/me", { token: guestToken.body.token })).status === 200);
  await call("POST", "/api/auth/logout", { cookie: guest.cookie! });
  check("logging out ends the guest session", (await call("GET", "/api/me", { cookie: guest.cookie! })).status === 401);
  check("and deletes the guest account: its other token stops working too", (await call("GET", "/api/me", { token: guestToken.body.token })).status === 401);

  // ---------- sign-up, login, logout ----------
  const email = `check-${Date.now()}@example.com`;
  const account = { name: "Check User", email, password: "correct horse battery", diet: "Jain", allergens: ["Milk"], city: "bombay" };
  const signup = await call("POST", "/api/auth/signup", { body: account });
  check("sign-up creates an account and a session cookie", signup.status === 201 && !!signup.cookie && signup.body.user.diet === "jain" && signup.body.user.city === "Mumbai" && signup.body.user.allergens[0] === "dairy", signup.body);
  check("an account is not marked as a guest", signup.body.user.is_guest === false);
  check("sign-up never returns the password hash", !JSON.stringify(signup.body).includes("scrypt"));
  check("the same email cannot sign up twice", (await call("POST", "/api/auth/signup", { body: account })).status === 409);
  check("a short password is rejected", (await call("POST", "/api/auth/signup", { body: { ...account, email: `x-${email}`, password: "short" } })).status === 400);
  check("the session cookie signs the user in", (await call("GET", "/api/me", { cookie: signup.cookie! })).body.user?.email === email);
  check("a wrong password is refused", (await call("POST", "/api/auth/login", { body: { email, password: "wrong password" } })).status === 401);
  const login = await call("POST", "/api/auth/login", { body: { email, password: account.password } });
  check("the right password logs in", login.status === 200 && !!login.cookie, login.body);
  const patched = await call("PATCH", "/api/me", { cookie: login.cookie!, body: { budget: 800, city: "Pune" } });
  check("profile can be updated, and a new city moves the address", patched.status === 200 && patched.body.user.budget === 800 && patched.body.user.address === "Pune city centre", patched.body);
  const apiToken = await call("POST", "/api/tokens", { cookie: login.cookie! });
  check("a signed-in user can create an API token that works", apiToken.status === 201 && (await call("GET", "/api/me", { token: apiToken.body.token })).body.user?.email === email);
  await call("POST", "/api/auth/logout", { cookie: login.cookie! });
  check("after logout the old session stops working", (await call("GET", "/api/me", { cookie: login.cookie! })).status === 401);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
