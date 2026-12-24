"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { useUser } from "@/hooks/use-user-id";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getProfile, updateCycleStartDay, updateDisplayName } from "@/lib/db/profile";

export function SettingsView() {
  const router = useRouter();
  const user = useUser();
  const [name, setName] = useState("");
  const [startDay, setStartDay] = useState(25);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  useEffect(() => {
    getProfile(getSupabaseBrowserClient())
      .then((p) => {
        setName(p?.display_name ?? "");
        setStartDay(p?.cycle_start_day ?? 25);
      })
      .catch((e) => setMessage({ tone: "danger", text: e.message }));
  }, []);

  async function save() {
    if (!user) return;
    if (name.length > 100) {
      setMessage({ tone: "danger", text: "Display name must be 100 characters or fewer." });
      return;
    }
    try {
      await updateDisplayName(getSupabaseBrowserClient(), user.id, name);
      await updateCycleStartDay(getSupabaseBrowserClient(), user.id, startDay);
      setMessage({ tone: "success", text: "Saved." });
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : "Could not save." });
    }
  }

  async function signOut() {
    await getSupabaseBrowserClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      <PageHeader title="Settings" />
      <div className="max-w-lg space-y-4">
        <Card className="space-y-3">
          <h2 className="font-medium">Account</h2>
          <Field label="Email">
            <Input value={user?.email ?? ""} disabled readOnly />
          </Field>
          <Field label="Display name" htmlFor="display-name">
            <Input id="display-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Month starts on day" htmlFor="cycle-start-day">
            <Select id="cycle-start-day" value={startDay} onChange={(e) => setStartDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "1 (calendar month)" : d}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-muted">
              With day 25, January covers 25 Dec to 24 Jan, so a salary paid at month-end counts toward the month you spend it in.
            </p>
          </Field>
          {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
          <Button onClick={save} disabled={!user}>
            Save
          </Button>
        </Card>
        <Card className="space-y-2">
          <h2 className="font-medium">Privacy</h2>
          <p className="text-sm text-muted">
            Statement PDFs and their passwords are read only in your browser and are never uploaded or stored. Only the parsed
            transactions you confirm are saved to your account, and they are visible only to you.
          </p>
        </Card>
        <Button variant="secondary" onClick={signOut}>
          Sign out
        </Button>
      </div>
    </>
  );
}
