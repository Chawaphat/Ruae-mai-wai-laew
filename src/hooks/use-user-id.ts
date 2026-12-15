"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

/** Authenticated user's id and email (verified against the Auth server). */
export function useUser() {
  const [user, setUser] = useState<{ id: string; email: string | null } | null>(null);
  useEffect(() => {
    let active = true;
    getSupabaseBrowserClient()
      .auth.getUser()
      .then(({ data }) => {
        if (active && data.user) setUser({ id: data.user.id, email: data.user.email ?? null });
      });
    return () => {
      active = false;
    };
  }, []);
  return user;
}
