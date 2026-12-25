// The group order as the API returns it.

export type GroupOrder = {
  code: string;
  is_open: boolean;
  is_host: boolean;
  host_name: string;
  restaurant: { restaurant_id: string; name: string; cuisine: string; is_open: boolean };
  items: {
    item_id: string;
    guest_name: string;
    dish_id: string;
    name: string;
    veg_type: "veg" | "egg" | "nonveg";
    quantity: number;
    line_total: number;
    can_remove: boolean;
  }[];
  shares: { name: string; dishes: number; amount: number; is_you: boolean }[];
  item_count: number;
  total: number;
  menu: { dish_id: string; name: string; price: number; veg_type: "veg" | "egg" | "nonveg"; available: boolean }[];
};

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
