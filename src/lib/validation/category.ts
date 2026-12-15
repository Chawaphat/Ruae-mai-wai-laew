import { z } from "zod";

export const CATEGORY_ICONS = ["tag", "utensils", "coffee", "car", "fuel", "shopping-bag", "film", "receipt", "home", "heart-pulse", "briefcase", "wallet", "gift"] as const;

export const CATEGORY_COLORS = ["#2f9e5f", "#5aa9a1", "#8bbf6a", "#c9a24a", "#d98a5b", "#c4453b", "#7a8fc4", "#a07bb5", "#8a948e"] as const;

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(50, "Name must be 50 characters or fewer"),
  icon: z.enum(CATEGORY_ICONS).nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must be a hex value like #2f9e5f").nullable(),
});

export type CategoryFormValues = z.infer<typeof categorySchema>;
