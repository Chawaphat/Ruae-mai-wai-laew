"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { CategoryIcon } from "./category-icon";
import { useCategories } from "@/hooks/use-categories";
import { useUser } from "@/hooks/use-user-id";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { countCategoryUsage, createCategory, deleteCategory, updateCategory } from "@/lib/db/categories";
import { categoryLabel } from "@/lib/utils/category-label";
import { CATEGORY_COLORS, CATEGORY_ICONS, categorySchema } from "@/lib/validation/category";
import type { Category, TransactionType } from "@/types";

type Editor = { mode: "create"; type: TransactionType } | { mode: "edit"; category: Category };

export function CategoriesView() {
  const user = useUser();
  const { categories, loading, error, reload } = useCategories();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [usage, setUsage] = useState<number | null>(null);

  async function askDelete(category: Category) {
    setUsage(null);
    setDeleting(category);
    try {
      setUsage(await countCategoryUsage(getSupabaseBrowserClient(), category.id));
    } catch {
      setUsage(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteCategory(getSupabaseBrowserClient(), deleting.id);
      setNotice(null);
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not delete the category.");
    }
    setDeleting(null);
  }

  const section = (type: TransactionType, title: string) => (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-medium">{title}</h2>
        <Button variant="secondary" onClick={() => setEditor({ mode: "create", type })} disabled={!user}>
          <Plus className="size-4" aria-hidden /> Add
        </Button>
      </div>
      <ul className="divide-y divide-border">
        {categories
          .filter((c) => c.type === type)
          .map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2">
              <CategoryIcon name={c.icon} color={c.color} />
              <span className="min-w-0 flex-1 truncate text-sm">
                {categoryLabel(c.name)}
                {c.is_saving ? <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">Savings</span> : null}
                {c.is_monthly ? <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">Monthly</span> : null}
              </span>
              <Button variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setEditor({ mode: "edit", category: c })}>
                <Pencil className="size-4" aria-hidden />
              </Button>
              <Button variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => void askDelete(c)}>
                <Trash2 className="size-4 text-danger" aria-hidden />
              </Button>
            </li>
          ))}
      </ul>
    </Card>
  );

  return (
    <>
      <PageHeader title="Categories" description="Income and expense categories are separate. A category's type cannot be changed after it is created." />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="warning">{notice}</Alert> : null}
      {loading ? <Spinner /> : null}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {section("EXPENSE", "Expense categories")}
        {section("INCOME", "Income categories")}
      </div>

      {editor && (editor.mode === "edit" || user) ? (
        <CategoryDialog
          editor={editor}
          usedColors={categories.filter((c) => c.color && c.id !== (editor.mode === "edit" ? editor.category.id : "")).map((c) => c.color as string)}
          userId={user?.id ?? ""}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setNotice(null);
            reload();
          }}
        />
      ) : null}

      {deleting ? (
        <Dialog title="Delete category?" onClose={() => setDeleting(null)}>
          <p className="text-sm">“{deleting.name}” will be deleted.</p>
          <p className="mt-2 text-sm text-muted">
            {usage === null
              ? "Checking how many transactions use it…"
              : usage === 0
                ? "No transactions use this category."
                : `${usage} transaction${usage === 1 ? "" : "s"} use it and will become Uncategorized. They are not deleted.`}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDelete} disabled={usage === null}>
              Delete
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

function CategoryDialog({ editor, usedColors, userId, onClose, onSaved }: { editor: Editor; usedColors: string[]; userId: string; onClose: () => void; onSaved: () => void }) {
  const existing = editor.mode === "edit" ? editor.category : null;
  const type = existing ? existing.type : (editor as { type: TransactionType }).type;
  const [name, setName] = useState(existing?.name ?? "");
  const [icon, setIcon] = useState<string>(existing?.icon ?? "tag");
  const [color, setColor] = useState<string>(existing?.color ?? CATEGORY_COLORS.find((c) => !usedColors.includes(c)) ?? CATEGORY_COLORS[0]);
  const freeColors = CATEGORY_COLORS.filter((c) => !usedColors.includes(c) || c === color);
  const [isMonthly, setIsMonthly] = useState(existing?.is_monthly ?? false);
  const [isSaving, setIsSaving] = useState(existing?.is_saving ?? false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    const parsed = categorySchema.safeParse({ name, icon, color });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      if (existing) await updateCategory(supabase, existing.id, { ...parsed.data, isMonthly: type === "EXPENSE" ? isMonthly : undefined, isSaving });
      else await createCategory(supabase, userId, type, { ...parsed.data, isMonthly, isSaving });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the category.");
      setSaving(false);
    }
  }

  return (
    <Dialog title={existing ? "Edit category" : "New category"} onClose={onClose}>
      <div className="space-y-3">
        <Field label="Type">
          <Input value={type === "INCOME" ? "Income" : "Expense"} disabled readOnly />
        </Field>
        <Field label="Name" htmlFor="cat-name">
          <Input id="cat-name" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Icon" htmlFor="cat-icon">
          <Select id="cat-icon" value={icon} onChange={(e) => setIcon(e.target.value)}>
            {CATEGORY_ICONS.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Color">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
            {freeColors.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                onClick={() => setColor(c)}
                className="size-7 rounded-full border-2"
                style={{ background: c, borderColor: color === c ? "#1f2421" : "transparent" }}
              />
            ))}
          </div>
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={isSaving} onChange={(e) => setIsSaving(e.target.checked)} />
          <span>
            Savings category
            <span className="block text-xs text-muted">Choosing it on a transaction asks for a savings account. It is reported under Savings on the Dashboard, not as spending.</span>
          </span>
        </label>
        {type === "EXPENSE" ? (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={isMonthly} onChange={(e) => setIsMonthly(e.target.checked)} />
            <span>
              Monthly fixed cost
              <span className="block text-xs text-muted">Spending in this category counts as a monthly commitment on the Dashboard (e.g. bills, instalments).</span>
            </span>
          </label>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
