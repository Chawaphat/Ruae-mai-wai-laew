"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getProfile } from "@/lib/db/profile";
import { DEFAULT_CYCLE_START_DAY, formatMonth, formatRangeLabel, periodRange, type DateRange } from "@/lib/utils/date";

/** Selected month/year (or custom dates) resolved to a date range using the user's month start day. */
export function usePeriod() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState<number | null>(now.getMonth() + 1);
  const [custom, setCustom] = useState<DateRange | null>(null);
  const [startDay, setStartDay] = useState<number | null>(null);

  useEffect(() => {
    getProfile(getSupabaseBrowserClient())
      .then((p) => setStartDay(p?.cycle_start_day ?? DEFAULT_CYCLE_START_DAY))
      .catch(() => setStartDay(DEFAULT_CYCLE_START_DAY));
  }, []);

  const day = startDay ?? DEFAULT_CYCLE_START_DAY;
  const range = useMemo(() => custom ?? periodRange(year, month, day), [custom, year, month, day]);
  const title = custom ? "Custom range" : month ? formatMonth(year, month) : String(year);
  return { year, setYear, month, setMonth, custom, setCustom, startDay: day, ready: startDay !== null, range, title, rangeLabel: formatRangeLabel(range) };
}
