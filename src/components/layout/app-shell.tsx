"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRight, CalendarClock, LayoutDashboard, ListOrdered, LogOut, Menu, PanelLeftClose, PanelLeftOpen, PiggyBank, Settings, Split, Store, Tags, Upload, Users, X } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils/cn";

const links = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/import", label: "Import", icon: Upload },
  { href: "/transactions", label: "Transactions", icon: ListOrdered },
  { href: "/categories", label: "Categories", icon: Tags },
  { href: "/merchants", label: "Merchants", icon: Store },
  { href: "/shared-expenses", label: "Shared expenses", icon: Split },
  { href: "/treatment", label: "Treatment", icon: ArrowLeftRight },
  { href: "/recurring", label: "Monthly plans", icon: CalendarClock },
  { href: "/savings", label: "Savings", icon: PiggyBank },
  { href: "/contacts", label: "Contacts", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    // Restores the saved sidebar state after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(window.localStorage.getItem("sidebar-collapsed") === "1");
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDrawer(false);
  }, [pathname]);

  function toggleSidebar() {
    setCollapsed((c) => {
      window.localStorage.setItem("sidebar-collapsed", c ? "0" : "1");
      return !c;
    });
  }

  async function signOut() {
    await getSupabaseBrowserClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const items = (compact: boolean) =>
    links.map(({ href, label, icon: Icon }) => {
      const active = pathname === href || pathname.startsWith(`${href}/`);
      return (
        <Link
          key={href}
          href={href}
          title={label}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
            compact && "justify-center px-2",
            active ? "bg-primary-soft text-primary" : "text-muted hover:bg-background hover:text-foreground",
          )}
        >
          <Icon className="size-4 shrink-0" aria-hidden />
          {compact ? <span className="sr-only">{label}</span> : label}
        </Link>
      );
    });

  return (
    <div className="min-h-screen md:flex">
      <aside className={cn("hidden shrink-0 flex-col border-r border-border bg-surface p-3 md:flex", collapsed ? "w-16" : "w-60")}>
        <div className={cn("mb-4 flex items-center", collapsed ? "justify-center" : "justify-between px-2")}>
          {collapsed ? null : <span className="text-lg font-semibold text-primary">ruae mai wai laew</span>}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? "Show menu" : "Hide menu"}
            title={collapsed ? "Show menu" : "Hide menu"}
            className="rounded-lg p-1.5 text-muted hover:bg-background hover:text-foreground"
          >
            {collapsed ? <PanelLeftOpen className="size-5" aria-hidden /> : <PanelLeftClose className="size-5" aria-hidden />}
          </button>
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
          {items(collapsed)}
        </nav>
        <button
          type="button"
          onClick={signOut}
          title="Sign out"
          className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-background hover:text-foreground", collapsed && "justify-center px-2")}
        >
          <LogOut className="size-4 shrink-0" aria-hidden />
          {collapsed ? <span className="sr-only">Sign out</span> : "Sign out"}
        </button>
      </aside>

      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-surface px-4 py-2 md:hidden">
        <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" className="rounded-lg p-1.5 text-muted hover:bg-background">
          <Menu className="size-5" aria-hidden />
        </button>
        <span className="font-semibold text-primary">ruae mai wai laew</span>
      </header>

      {drawer ? (
        <div className="fixed inset-0 z-30 md:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
          <nav aria-label="Mobile" className="absolute inset-y-0 left-0 flex w-64 max-w-[80vw] flex-col gap-1 overflow-y-auto bg-surface p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between px-2">
              <span className="font-semibold text-primary">Menu</span>
              <button type="button" onClick={() => setDrawer(false)} aria-label="Hide menu" className="rounded-lg p-1.5 text-muted hover:bg-background">
                <X className="size-5" aria-hidden />
              </button>
            </div>
            {items(false)}
            <button type="button" onClick={signOut} className="mt-2 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-background">
              <LogOut className="size-4" aria-hidden />
              Sign out
            </button>
          </nav>
        </div>
      ) : null}

      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
