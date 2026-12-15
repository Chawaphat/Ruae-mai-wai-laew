import { Briefcase, Car, Coffee, Film, Fuel, Gift, HeartPulse, Home, Receipt, ShoppingBag, Tag, Utensils, Wallet, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  tag: Tag,
  utensils: Utensils,
  coffee: Coffee,
  car: Car,
  fuel: Fuel,
  "shopping-bag": ShoppingBag,
  film: Film,
  receipt: Receipt,
  home: Home,
  "heart-pulse": HeartPulse,
  briefcase: Briefcase,
  wallet: Wallet,
  gift: Gift,
};

export function CategoryIcon({ name, color }: { name: string | null; color: string | null }) {
  const Icon = (name && ICONS[name]) || Tag;
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${color ?? "#8a948e"}22`, color: color ?? "#8a948e" }}>
      <Icon className="size-4" aria-hidden />
    </span>
  );
}
