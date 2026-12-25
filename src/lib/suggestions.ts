// Suggestions that fit the time of day and the weather.
//
// "What should I eat?" has a different good answer at 8 in the morning and at
// 9 at night, and on a rainy evening and a hot afternoon. This picks a few
// dishes that suit the meal time in India right now, keeps one place for a
// dish that suits the weather in the user's city, and only ever picks what
// this user can actually order: in their city, from an open restaurant, inside
// their diet, their allergens and their usual budget.
//
// suggestForNow is a pure function, so it is unit-tested against the dataset.
// The weather is handed to it; it never looks anything up itself.

import type { User } from "./auth";
import { getCatalogue, type Catalogue, type Dish, type Restaurant } from "./catalogue";
import { checkDishForUser, etaMinutes, travelMinutes } from "./rules";
import { getCityWeather, previewWeather, type Weather, type WeatherKind } from "./weather";

// Which dishes suit which part of the day. Hours are on the Indian clock.
// The names are the dataset's dish names without the size in brackets.
export const MEAL_TIMES = [
  {
    key: "breakfast",
    label: "Breakfast",
    fromHour: 5,
    dishes: ["Idli Sambar", "Medu Vada", "Masala Dosa", "Mysore Masala Dosa", "Rava Upma", "Aloo Paratha"],
  },
  {
    key: "lunch",
    label: "Lunch",
    fromHour: 11,
    dishes: [
      "Veg Thali", "Hyderabadi Chicken Biryani", "Veg Dum Biryani", "Paneer Biryani", "Egg Biryani", "Mutton Biryani", "Lemon Rice",
      "Dal Makhani", "Jeera Rice", "Chole Bhature", "Millet Khichdi", "Grilled Chicken Bowl", "Schezwan Fried Rice", "Egg Fried Rice",
    ],
  },
  {
    key: "snacks",
    label: "Evening snacks",
    fromHour: 15,
    dishes: ["Pav Bhaji", "Vada Pav", "Pani Puri", "Dabeli", "Bhel Puri", "Chicken Kathi Roll", "Sprouts Chaat", "Veg Manchurian", "Medu Vada"],
  },
  {
    key: "dinner",
    label: "Dinner",
    fromHour: 19,
    dishes: [
      "Butter Chicken", "Paneer Butter Masala", "Kadai Paneer", "Dal Makhani", "Rogan Josh", "Chettinad Chicken", "Hyderabadi Chicken Biryani",
      "Veg Dum Biryani", "Mutton Biryani", "Veg Hakka Noodles", "Kung Pao Chicken", "Chilli Paneer", "Fish Fry", "Prawn Curry", "Crab Masala", "Veg Thali",
    ],
  },
  {
    key: "late_night",
    label: "Late night",
    fromHour: 23,
    dishes: ["Chicken Kathi Roll", "Veg Hakka Noodles", "Egg Fried Rice", "Schezwan Fried Rice", "Vada Pav", "Gulab Jamun", "Rasmalai", "Chocolate Brownie", "Fruit Custard"],
  },
] as const;

export type MealTime = (typeof MEAL_TIMES)[number];

// Which dishes suit which weather. Mild weather changes nothing, so it has no list.
// The dataset has 46 dishes and no tea, soup, lassi or ice cream, so these are
// the closest it offers: hot and fried for rain, light and cool for heat, rich
// and warm for cold.
export const WEATHER_DISHES: Record<Exclude<WeatherKind, "mild">, readonly string[]> = {
  rainy: ["Medu Vada", "Vada Pav", "Pav Bhaji", "Aloo Paratha", "Chilli Paneer", "Veg Manchurian", "Millet Khichdi", "Veg Hakka Noodles", "Chicken Kathi Roll", "Fish Fry", "Masala Dosa"],
  hot: ["Fruit Custard", "Rasmalai", "Quinoa Salad", "Paneer Tikka Salad", "Sprouts Chaat", "Bhel Puri", "Lemon Rice", "Pani Puri", "Grilled Chicken Bowl"],
  cold: ["Dal Makhani", "Butter Chicken", "Rogan Josh", "Paneer Butter Masala", "Chole Bhature", "Aloo Paratha", "Millet Khichdi", "Gulab Jamun", "Kadai Paneer", "Mutton Biryani", "Chettinad Chicken"],
};

const IST_OFFSET_MINUTES = 330; // India is UTC+5:30 all year

/** The hour on the Indian clock, 0 to 23. */
export function hourInIndia(now: Date): number {
  return new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000).getUTCHours();
}

/** Which meal time it is in India at this moment. Late night runs from 11 pm to 5 am. */
export function mealTimeAt(now: Date): MealTime {
  const hour = hourInIndia(now);
  const started = MEAL_TIMES.filter((meal) => meal.fromHour <= hour);
  return started.at(-1) ?? MEAL_TIMES[MEAL_TIMES.length - 1]; // before 5 am it is still last night
}

/** "Masala Dosa (Combo)" and "Masala Dosa (Regular)" are both a Masala Dosa. */
export function dishBaseName(name: string): string {
  return name.replace(/ \(.*$/, "");
}

/** The parts of a user that decide what can be suggested to them. */
export type Eater = Pick<User, "diet" | "allergens" | "city" | "budget" | "lat" | "lng">;

const HOW_MANY = 3;

/**
 * A few dishes for this user at this time of day. Dishes that suit the meal
 * time come first; if there are not enough, the best-rated other dishes fill
 * the list, marked suits_the_time: false.
 *
 * When the weather is known and is not mild, the first place goes to the best
 * dish that suits it (one that also suits the meal time, if there is one).
 * With no weather, or mild weather, the answer is the time of day alone.
 */
export function suggestForNow(user: Eater, catalogue: Catalogue, now: Date, weather: Weather | null = null) {
  const meal = mealTimeAt(now);
  const mealDishes: readonly string[] = meal.dishes;
  const weatherDishes: readonly string[] = weather && weather.kind !== "mild" ? WEATHER_DISHES[weather.kind] : [];

  // Everything this user could order right now.
  const options: { dish: Dish; restaurant: Restaurant; suits: boolean; suitsWeather: boolean }[] = [];
  for (const restaurant of catalogue.restaurants.values()) {
    if (restaurant.city !== user.city || !restaurant.isOpen) continue;
    for (const dish of catalogue.dishesByRestaurant.get(restaurant.id) ?? []) {
      if (dish.price > user.budget || !checkDishForUser(user, dish).allowed) continue;
      const name = dishBaseName(dish.name);
      options.push({ dish, restaurant, suits: mealDishes.includes(name), suitsWeather: weatherDishes.includes(name) });
    }
  }

  // Best first: suits the time, then the higher rating, then the lower price. The id settles ties, so the answer is stable.
  options.sort(
    (a, b) => Number(b.suits) - Number(a.suits) || b.dish.rating - a.dish.rating || a.dish.price - b.dish.price || a.dish.id.localeCompare(b.dish.id),
  );

  // One place is kept for the weather. The list is already best-first, so this
  // is the best weather dish that also suits the meal time, if there is one.
  const picked: typeof options = [];
  const forTheWeather = options.find((option) => option.suitsWeather);
  if (forTheWeather) picked.push(forTheWeather);

  // Take the rest from the top, but never the same dish twice or the same restaurant twice.
  for (const option of options) {
    if (picked.length === HOW_MANY) break;
    const repeats = picked.some((p) => p.restaurant.id === option.restaurant.id || dishBaseName(p.dish.name) === dishBaseName(option.dish.name));
    if (!repeats) picked.push(option);
  }

  return {
    meal: { key: meal.key, label: meal.label },
    local_time: now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }),
    weather, // null when the weather could not be read
    suggestions: picked.map(({ dish, restaurant, suits, suitsWeather }) => ({
      dish_id: dish.id,
      name: dish.name,
      veg_type: dish.vegType, // for the green or red mark beside the name
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      price: dish.price,
      rating: dish.rating,
      eta_minutes: etaMinutes(dish.prepMinutes, travelMinutes(restaurant, user)),
      suits_the_time: suits,
      suits_the_weather: suitsWeather,
    })),
  };
}

export type Suggestions = ReturnType<typeof suggestForNow>;

type Asking = {
  now?: Date;
  asIf?: WeatherKind | null; // a preview: "what if it rained?". No weather is looked up for it.
  weatherWaitMs?: number; // how long this caller can wait for the weather before going by the time of day alone
};

/** Suggestions for this user at this moment, with the real weather in their city when it can be had in time. */
export async function getSuggestions(user: User, { now = new Date(), asIf = null, weatherWaitMs }: Asking = {}): Promise<Suggestions> {
  const [catalogue, weather] = await Promise.all([
    getCatalogue(),
    asIf ? previewWeather(asIf) : getCityWeather(user.city, { waitMs: weatherWaitMs }),
  ]);
  return suggestForNow(user, catalogue, now, weather);
}
