# ruae mai wai laew

A personal-use web app for tracking income and expenses. You import a bank statement PDF (SCB savings
statements are supported), review and categorize the transactions, and see them on a dashboard.

- **Stack:** Next.js 16 (App Router, `src/`), React 19, TypeScript, Tailwind CSS 4, Supabase (Auth + Postgres with RLS), PDF.js, ECharts, Vitest.
- **Privacy:** the PDF is read **in your browser**. The file and its password are never uploaded or stored. Only the transactions you confirm are saved, and Row Level Security makes them visible only to you.

## Prerequisites

- **Node.js 20.9 or newer** (required by Next.js 16). Developed and tested on Node 24 with npm 11.
- **npm** (a `package-lock.json` is committed; use `npm ci` or `npm install`).
- A **Supabase project** (free tier is fine).
- A **Vercel** account for deployment (optional).

## Local setup

```bash
git clone https://github.com/Chawaphat/Ruae-mai-wai-laew.git
cd Ruae-mai-wai-laew
npm install
cp .env.example .env.local   # then fill in the two values below
npm run dev                  # http://localhost:3000
```

`npm install` also runs the `postinstall` script, which copies the PDF.js worker into `public/` (see [PDF.js worker](#pdfjs-worker)).

## Environment variables

Set these in `.env.local` (local) or in your Vercel project settings (deployment):

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Your project URL, e.g. `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The project's **publishable** key (Dashboard → Project Settings → API Keys) |

> **Security:** `NEXT_PUBLIC_*` variables are sent to the browser, so only the URL and the *publishable* key belong here.
> **Never** use the `service_role` / secret key in this app. `.env.local` is git-ignored; never commit it.

## Supabase configuration

1. Create a project at [supabase.com](https://supabase.com).
2. Copy the project URL and publishable key into `.env.local`.
3. Apply the database migrations (next section).
4. In **Authentication → Providers**, keep **Email** enabled. Decide whether to require email confirmation:
   - If confirmation is **on**, sign-up shows "check your email", and you must confirm before signing in.
   - If it is **off**, sign-up logs you in immediately.
5. In **Authentication → URL Configuration**, set the **Site URL** to your deployed URL (and add `http://localhost:3000` as a redirect URL for local development).

## Database migrations

The schema lives in `supabase/migrations/`, applied in filename order:

| Migration | Purpose |
| --- | --- |
| `…_create_core_tables.sql` | `profiles`, `categories`, `statement_imports`, `transactions`, constraints and indexes |
| `…_new_user_defaults.sql` | Trigger that creates a profile and the default categories for every new user (`SECURITY DEFINER`, fixed `search_path`) |
| `…_enable_rls_and_policies.sql` | Row Level Security and per-user policies on every table |
| `…_revoke_rls_auto_enable_execute.sql` | Removes API access to a helper function |
| `…_fk_indexes_and_import_rpc.sql` | Composite foreign-key indexes and the atomic `import_statement` function |
| `…_merchants_and_auto_categorization.sql` | `merchants` table, `transactions.merchant_id`, `merchant_summaries` view, merchant-aware `import_statement`, `refresh_merchants`, `update_merchant_category` |
| `…_shared_expenses.sql` | `contacts`, `shared_expenses`, `expense_splits`, `expense_settlements`, balance/report views, `save_shared_expense` / `delete_shared_expense`, integrity triggers, RLS |
| `…_shared_expenses_user_index.sql` | Index on `expense_splits.user_id` |
| `20261216171951_transaction_treatment.sql` | `treatments`, `transaction_allocations`, capacity triggers, `set_transaction_allocations` / `set_treatment_cancelled`, `treatment_summaries`, `treatment_allocation_report`, treatment-aware `transaction_report`, RLS |
| `20261216172046_treatment_summaries_completed_rule.sql` | Status rule: COMPLETED once paid ≥ received |
| `20261217151129_merchant_transfer_treatment.sql` | Merchant → own-account transfer treatment (auto-link on import) and `is_acknowledged` (Mark as completed) |
| `20261217152935_savings_accounts_and_merchant_rename.sql` | Savings accounts + balance snapshots, `treatments.savings_account_id`, `savings_account_summaries` view, merchant rename grant |
| `20261217153305_savings_balances_fk_index.sql` | Covering index for the savings balances foreign key |

Apply them to a **new** Supabase project with either method:

- **Supabase CLI:** `supabase link --project-ref <project-ref>` then `supabase db push`.
- **SQL editor:** run each file's contents in order in the Supabase dashboard.

After changing the schema, regenerate the TypeScript types into `src/types/database.types.ts`
(`supabase gen types typescript --project-id <project-ref>`), and run the Supabase security and performance advisors.

## PDF.js worker

PDF.js needs its worker file served from your own origin. `scripts/copy-pdf-worker.mjs` copies
`node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs` to `public/pdf.worker.min.mjs`.

- It runs automatically through the `postinstall` script in `package.json`, so a normal `npm install` / `npm ci` is enough locally.
- The copied file is git-ignored (it is regenerated on every install).
- **Vercel:** Vercel runs `npm install` during the build, which triggers `postinstall`, so no extra configuration is needed. Do not disable install scripts (for example with `--ignore-scripts` or `npm_config_ignore_scripts`) in the Vercel project, or the worker will be missing and imports will fail. If you must, set the Vercel **Install Command** to `npm install && node scripts/copy-pdf-worker.mjs`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest) |

Tests that parse a real bank statement run only if a private fixture exists at `test/pdf/` (a PDF plus a `password.txt`
file). `test/pdf/` is git-ignored; do not commit statements or passwords. Without it those tests are skipped and
the synthetic-fixture tests still run.

Before opening a PR or deploying, run: `npm run typecheck && npm run lint && npm test && npm run build`.

## Deploying to Vercel

1. Push the repository to GitHub.
2. In Vercel, **Add New → Project** and import the repository. The Next.js preset is detected automatically.
3. Under **Environment Variables**, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for Production (and Preview if wanted).
4. Deploy. Build command `npm run build` and install command `npm install` are the defaults.
5. In Supabase **Authentication → URL Configuration**, set the Site URL to the Vercel URL and add it to the redirect URLs.
6. Open the deployed site, create an account, and import a statement.

## Merchants and Auto Categorization

- A **merchant** is a description that appears on **at least 2 transactions** of the same type (income/expense).
  Matching uses `public.merchant_key()` (SQL) / `merchantKey()` (`src/lib/merchants/normalize.ts`): Unicode normalisation,
  trimmed and collapsed whitespace, lower case. Nothing else is stripped, so different branches, account numbers or
  recipients stay separate merchants. Merchants are registered during import (and linked to their transactions).
- **Auto Categorization is OFF for every new merchant.** It can only be turned ON once the merchant has a category.
  When ON, new imported rows of that merchant get its category; categories you already chose are never overwritten.
  Removing/deleting the merchant's category turns Auto OFF.
- Changing a merchant's category asks whether to also update its existing transactions (atomic `update_merchant_category`).
- Editing a transaction's description or type unlinks it from its merchant.
- `supabase/tests/merchants.test.sql` is a rollback-only database test (RLS, auto rules, bulk update, duplicates).

## Shared Expenses

Split an expense with other people, track their repayments, and see both gross and net-personal numbers on the
dashboard. Thai usage guide: [docs/shared-expenses.th.md](docs/shared-expenses.th.md).

- Rules live in the database (constraints, triggers, RPCs), so every write path obeys them: shares sum to the
  transaction amount, exactly one owner row, repayments never exceed a share, incoming-transaction allocations never
  exceed its amount, and a split/linked transaction cannot change amount, date or type.
- Dashboard definitions: Gross expenses = full amounts; Net personal expenses = your share; Reimbursements =
  repayments by repayment date; Outstanding = what is still owed to you (all time). Linked repayments are not income.
- `supabase/tests/shared_expenses.test.sql` is a rollback-only database test (RLS isolation, over-allocation, partial
  repayments, linking, guards).

## Transaction Treatment

Mark money that only passes through your account (e.g. tuition paid on behalf of others) or moves between your own
accounts, so it is not counted as income or spending. Thai usage guide:
[docs/transaction-treatment.th.md](docs/transaction-treatment.th.md).

- Kinds: `PASS_THROUGH` and `TRANSFER`. A transaction without allocations stays normal personal money.
- A transaction can be split between treatments and personal parts (with their own category); allocated amounts plus
  Shared Expenses commitments can never exceed the transaction amount (enforced by triggers).
- Cancelling a treatment keeps its allocations but excludes them from every report; it can be restored.
- Dashboard income/expense figures exclude treatment amounts; a separate **Cash movement** section shows all money in/out.
- Pages: `/treatment` (overview and detail), plus **Set treatment** and badges on `/transactions`.
- `supabase/tests/transaction_treatment.test.sql` is a rollback-only database test.

## Project structure

```
src/
  app/            Routes: login, and (app)/ group → dashboard, import, transactions, categories, merchants, shared-expenses, treatment, contacts, settings
  components/     UI by feature (import, dashboard, transactions, categories, shared, treatment, contacts, layout, ui)
  hooks/          Client hooks (categories, current user)
  lib/
    db/           Supabase queries (categories, transactions, imports, merchants, shared, treatments, profile)
    shared/       Split maths and gross/net report maths (pure, unit-tested)
    treatment/    Allocation validation, cash-movement maths, status labels (pure, unit-tested)
    merchants/    Merchant matching key and import-time auto-categorize preview
    pdf/          PDF.js extraction, password handling, SCB parser, parser registry
    supabase/     Browser client, session refresh for the proxy, env config
    utils/        Money (integer satang), dates, summaries, bulk categorization, duplicate detection
    validation/   Zod schemas and statement balance/total consistency checks
  proxy.ts        Protects private routes (redirects to /login)
  types/          App types and generated database types
supabase/migrations/   Database schema, RLS, functions
supabase/tests/        Rollback-only SQL tests
scripts/               PDF.js worker copy
```

## Supported statements and limitations

- Only **SCB savings account statements** are parsed today. Other banks can be added by implementing `BankStatementParser` and registering it in `src/lib/pdf/parser-registry.ts`.
- Rows the parser cannot read are listed as warnings and excluded; you must acknowledge them before importing.
- Transaction date and amount are not editable after import (they come from the statement); description, type and category are.
- A category's type (income/expense) cannot be changed after creation.
