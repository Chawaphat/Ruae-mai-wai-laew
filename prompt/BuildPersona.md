# Phase 2 — Build Personal Finance Tracker

You are a senior full-stack developer. Build a functional personal finance web application named "Personal Finance Tracker".

The project is for personal use. Prioritize usability, accuracy, clean architecture, maintainability, and data privacy.

The Supabase database has already been prepared using Supabase MCP. Inspect the existing database schema and generated TypeScript types before implementing the application. Do not invent a different schema.

# 1. Technology Stack

Use the following technologies:

- Next.js (App Router)
- React
- TypeScript (strict mode)
- Tailwind CSS
- Supabase PostgreSQL
- Supabase Auth
- Supabase JavaScript Client
- PDF.js (pdfjs-dist) for client-side PDF text extraction
- Apache ECharts for charts
- Zod for validation
- React Hook Form for forms

Use the latest stable compatible versions of dependencies.

Deploy target: Vercel.

Do not introduce a separate Spring Boot backend or external AI services.

# 2. Application Structure

Create these main pages:

- Dashboard
- Import Statement
- Transactions
- Categories
- Settings

Use a clean sidebar navigation on desktop and a responsive navigation layout on mobile.

# 3. Design Requirements

Create a modern, minimal, premium-looking personal finance dashboard.

Design direction:

- Clean and uncluttered interface.
- Neutral background with subtle green accents.
- Dark charcoal text.
- Soft borders and rounded cards.
- Clear typography and consistent spacing.
- Responsive layout for desktop, tablet, and mobile.
- Use Lucide icons.
- Use Thai Baht (THB) as the default currency.
- Display dates in a readable format.

Avoid excessive gradients, unnecessary animations, and overly decorative components.

# 4. Statement Import

This is the most important feature.

Create an Import Statement page that allows users to upload bank statement PDF files.

Requirements:

- Support PDF file uploads.
- Support password-protected PDFs.
- Display a password input when the PDF requires a password.
- Allow users to retry if the password is incorrect.
- Show loading and parsing progress.
- Support multi-page PDFs.
- Extract text directly in the browser using PDF.js.
- Do not upload PDF files to Supabase Storage or external servers.
- Do not store PDF passwords anywhere.
- Do not send PDF content to AI services.

Use PDF.js password handling to request a password when needed.

Keep the password in temporary memory only while processing the document.

After successful extraction, identify and extract:

- Bank name
- Account holder name
- Statement period
- Transaction date
- Transaction time, if available
- Transaction description
- Debit amount
- Credit amount
- Balance, if available

The account holder name must be extracted from the statement itself, not assumed from the application profile.

Display the detected account holder name and statement period before allowing the user to continue.

# 5. SCB Statement Parser

Initially support SCB Savings Account Statement format.

Create a dedicated parser module for SCB.

Important:

- Inspect the actual PDF text structure before implementing parsing rules.
- Use the extracted text and PDF text coordinates when necessary to reconstruct transaction rows.
- Do not assume that every PDF uses the same text order.
- Do not use fragile regular expressions as the only parsing strategy.
- Handle transactions across multiple pages.
- Handle descriptions that wrap across multiple lines.
- Distinguish debit and credit using the actual statement columns.
- Preserve the original transaction description.
- Do not guess missing transaction values.
- Report rows that cannot be parsed instead of silently discarding them.

Use an extensible parser architecture so other banks can be added later.

If no sample SCB statement is available in the repository, ask me to provide a sanitized sample before claiming that the SCB parser is fully implemented.

# 6. Transaction Review

After parsing, show all extracted transactions in a review interface before saving.

Each transaction must display:

- Checkbox for selection
- Date
- Description
- Transaction type (INCOME / EXPENSE)
- Amount
- Category

Provide TWO ways to assign categories:

A. Individual categorization:

- Allow the user to select a category for each transaction individually.
- Use a dropdown or searchable category selector.
- Category options must depend on transaction type.
- INCOME transactions can only use INCOME categories.
- EXPENSE transactions can only use EXPENSE categories.

B. Bulk categorization:

- Allow selecting multiple transactions using checkboxes.
- Provide Select All and Clear Selection.
- Provide a bulk category selector.
- Allow applying one category to all selected transactions.
- Do not allow applying an INCOME category to EXPENSE transactions or vice versa.
- Show the number of selected transactions.
- Clearly indicate which transactions have not yet been categorized.

Allow the user to edit transaction details before saving.

Provide actions:

- Confirm and Import
- Cancel Import

Do not automatically save transactions before user confirmation.

# 7. Duplicate Prevention and Import Validation

Implement duplicate prevention.

Requirements:

- Calculate a SHA-256 hash of the original PDF in the browser.
- Check whether the same statement has already been imported by the current user.
- Prevent accidental duplicate imports.
- Show a friendly duplicate warning.
- Validate required transaction fields before saving.
- Validate transaction amounts.
- Do not silently skip parsing errors.
- Use database transactions or an appropriate atomic strategy when saving a batch, so partially imported statements can be handled safely.
- Check statement balance consistency when opening balance, closing balance, and all required transactions are available.

Never count internal transfers as income or expenses automatically unless their nature has been verified. For the initial version, preserve the statement's debit/credit classification and allow manual correction.

# 8. Dashboard

Create a useful monthly financial dashboard.

Include:

A. Summary Cards:

- Total Income
- Total Expenses
- Net Cash Flow
- Number of Transactions

B. Expense Breakdown:

- Pie or Donut Chart showing expenses by category.
- Display category names and percentages.
- Show category totals.

C. Income Breakdown:

- Display income by category.

D. Monthly Trend:

- Line or bar chart showing income and expenses over time.

E. Recent Transactions:

- Show the latest transactions with dates, descriptions, categories, and amounts.

Provide a month and year selector.

All dashboard data must come from Supabase transactions. Do not use hardcoded demo data in production.

# 9. Transactions Page

Create a transaction history page.

Features:

- List all transactions.
- Filter by month and year.
- Filter by INCOME or EXPENSE.
- Filter by category.
- Search by description.
- Sort by date and amount.
- Edit transaction details and category.
- Delete transactions with confirmation.

# 10. Categories Page

Allow the user to:

- View income and expense categories separately.
- Create custom categories.
- Edit category names, icons, and colors.
- Delete categories only when safe to do so.
- Prevent category type mismatches.

Use the existing Supabase categories table.

# 11. Authentication and Security

Use Supabase Auth.

Requirements:

- Provide a login page.
- Protect private application routes.
- Use the authenticated user's ID for all database operations.
- Follow existing RLS policies.
- Never expose service_role keys in browser code.
- Use only the Supabase publishable key in the client.
- Keep environment variables in .env.local.
- Never commit secrets.

# 12. Code Architecture

Organize the code into reusable modules.

Suggested structure:

src/
app/
dashboard/
import/
transactions/
categories/
settings/
login/
components/
layout/
dashboard/
transactions/
import/
categories/
ui/
lib/
supabase/
pdf/
pdf-extractor.ts
pdf-password-handler.ts
scb-parser.ts
parser-types.ts
validation/
utils/
hooks/
types/

Keep PDF extraction, SCB parsing, transaction validation, and database operations separate.

Use clear TypeScript types.

Avoid giant components and duplicated business logic.

# 13. Testing

Add tests for:

- PDF text extraction.
- Password-protected PDF handling.
- SCB transaction parsing.
- Debit and credit classification.
- Multi-page statement parsing.
- Bulk category assignment.
- Duplicate import detection.
- Monthly income and expense calculations.

If a real sanitized SCB PDF fixture is available, use it for parser tests. Otherwise, create clearly labeled synthetic test fixtures and do not claim they prove compatibility with real SCB statements.

# 14. Implementation Strategy

Work in manageable phases.

Phase 1:

- Initialize Next.js.
- Install dependencies.
- Configure Tailwind.
- Connect Supabase.
- Create application layout and navigation.
- Implement authentication.

Phase 2:

- Implement PDF upload.
- Implement password handling.
- Implement PDF.js extraction.
- Build SCB parser.
- Build transaction review interface.

Phase 3:

- Implement individual and bulk categorization.
- Implement import confirmation.
- Save transactions to Supabase.
- Implement duplicate detection.

Phase 4:

- Implement dashboard.
- Implement monthly summaries and charts.
- Implement transaction history and category management.

Phase 5:

- Add tests.
- Review security and RLS.
- Fix bugs.
- Prepare Vercel deployment.

Do not try to implement everything in one giant file.

After each phase:

- Run TypeScript checks.
- Run linting.
- Run relevant tests.
- Fix errors before moving forward.

# 15. Important Constraints

- No AI categorization in this version.
- No automatic bank API integration.
- No automatic gallery scanning.
- No OCR unless a PDF is image-based and text extraction is impossible.
- No unnecessary backend services.
- No storing original statement PDFs or passwords.
- No fabricated transaction data.
- Prioritize correct financial calculations and data integrity over visual effects.

Start by inspecting the repository and Supabase schema. Then implement Phase 1 and continue through the phases, reporting progress and blockers clearly. Do not claim a feature is complete unless it has been implemented and tested.
