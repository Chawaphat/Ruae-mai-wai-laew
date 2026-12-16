# Feature: Merchant Management & Automatic Transaction Categorization

## 1. Project Context

We are building a personal income and expense tracking web application using:

- Next.js
- React
- Supabase (PostgreSQL)
- Supabase Auth
- Existing PDF bank statement import functionality

Current functionality:

- Users can upload and import bank statement PDFs.
- Transactions are extracted and saved into the database.
- Users can manually assign categories to transactions.
- The application already has a dashboard, transactions page, and import page.

I want to implement a new feature called **Merchant Management & Automatic Categorization**.

Before making changes, inspect the existing project structure, database schema, migrations, transaction import logic, category assignment logic, and Supabase RLS policies.

Do not unnecessarily rewrite existing functionality.

## 2. Main Concept

The application should learn from previously imported transactions and help users categorize new transactions automatically.

For example:

A user imports these transactions:

| Description          | Category      |
| -------------------- | ------------- |
| 7-ELEVEN BRANCH 123  | Food & Drink  |
| 7-ELEVEN BRANCH 123  | Food & Drink  |
| 7-ELEVEN BRANCH 123  | Food & Drink  |
| SHOPEEFOOD ORDER     | Food & Drink  |
| SHOPEEFOOD ORDER     | Food & Drink  |
| NETFLIX SUBSCRIPTION | Entertainment |

The application should recognize recurring merchants based on transaction descriptions.

However, I do NOT want every unique transaction description to become a merchant record.

**A merchant should only be registered when at least 2 matching transactions exist.**

Transactions that appear only once should not create merchant records.

## 3. Merchant Recognition Logic

Implement a mechanism to identify recurring merchants based on transaction descriptions.

Requirements:

1. Use the existing transaction description field as the primary source.
2. Normalize descriptions before matching:
   - Trim leading and trailing spaces.
   - Normalize letter casing.
   - Normalize repeated whitespace.
   - Handle insignificant formatting differences where appropriate.
3. Avoid overly aggressive matching that could group unrelated merchants together.
4. Use the existing transaction data to identify recurring merchants.
5. A merchant becomes eligible for registration when at least 2 transactions match the same merchant pattern.
6. Do not create duplicate merchant records for the same user and merchant pattern.

Important:
Do not assume that similar-looking descriptions always belong to the same merchant. Prefer conservative matching and make the matching strategy easy to extend later.

If the existing bank statement format provides merchant names or recipient/account information, inspect whether those fields can improve matching accuracy.

## 4. New Page: Merchant Management

Add a new page to the application's navigation called:

**Merchants**

This page allows users to view and manage recurring merchants found in their transaction history.

Each merchant should display:

- Merchant name
- Original transaction description or representative description
- Number of matching transactions
- Assigned category
- Auto Categorization status
- Last transaction date (if available)

Example:

| Merchant   | Transactions | Category      | Auto Categorization |
| ---------- | -----------: | ------------- | ------------------- |
| 7-Eleven   |           15 | Food & Drink  | OFF                 |
| ShopeeFood |            8 | Food & Drink  | OFF                 |
| Netflix    |            5 | Entertainment | OFF                 |

Only display merchants with at least 2 matching transactions.

The page should support:

- Searching merchants.
- Filtering by category.
- Viewing merchant details and associated transactions.
- Assigning or changing a merchant's category.
- Enabling/disabling Auto Categorization.

Follow the existing application's UI design system and responsive layout.

## 5. Auto Categorization Settings

Each merchant must have an Auto Categorization setting.

**Default value MUST ALWAYS be FALSE (OFF).**

This is extremely important.

Even if a merchant already has a category assigned, the application must NOT automatically categorize new transactions until the user explicitly enables Auto Categorization.

Example:

Merchant: 7-Eleven

Category: Food & Drink

Auto Categorization: OFF

When a new 7-Eleven transaction is imported:

- Do not automatically assign Food & Drink.
- Leave the category unassigned so the user can select it manually.

If the user enables Auto Categorization:

Merchant: 7-Eleven

Category: Food & Drink

Auto Categorization: ON

When a new matching transaction is imported:

- Automatically assign Food & Drink.
- Do not ask the user to select the category again.

The category must exist and be valid before Auto Categorization can be enabled.

If the merchant has no category, the Auto Categorization toggle should be disabled.

## 6. Bulk Category Update

Users should be able to change the category of a merchant and optionally apply that change to all historical transactions belonging to that merchant.

Example:

Merchant: ShopeeFood

Current Category: Food & Drink

User changes category to: Shopping

Show a confirmation dialog:

"Would you like to apply this category to all existing transactions from ShopeeFood?"

Actions:

- Update Merchant Only
- Update Merchant and All Existing Transactions
- Cancel

Expected behavior:

**Update Merchant Only**

- Update the merchant's assigned category.
- Do not modify historical transactions.
- Keep the current Auto Categorization setting unchanged.

**Update Merchant and All Existing Transactions**

- Update the merchant's assigned category.
- Update the category of all existing transactions associated with that merchant.
- Keep the current Auto Categorization setting unchanged.

Make this operation safe and preferably atomic using a database transaction or an appropriate Supabase RPC function.

Do not modify transactions belonging to other merchants.

## 7. Import Integration

Integrate Merchant Recognition and Auto Categorization into the existing PDF import workflow.

For each newly imported transaction:

1. Extract the transaction description using the existing parser.
2. Normalize the description and identify its matching merchant pattern.
3. Check whether a corresponding merchant record exists.
4. If the merchant exists:
   - If Auto Categorization = TRUE and a valid category is assigned, automatically assign that category.
   - If Auto Categorization = FALSE, leave the category unassigned for manual selection.
5. If the merchant does not exist:
   - Leave the category unassigned.
   - Record the transaction normally.
   - Check whether the merchant pattern has now reached at least 2 matching transactions.
   - If it has, register the merchant so that it appears in Merchant Management.
   - Set Auto Categorization = FALSE.

Important:

- Auto Categorization must only happen when explicitly enabled by the user.
- Do not automatically infer a category just because previous transactions have one.
- Do not overwrite manually assigned categories.
- Preserve existing duplicate transaction detection and import behavior.
- Ensure that importing the same statement again does not create duplicate transactions or merchants.

## 8. Database Changes

Inspect the existing Supabase database schema first.

Determine whether new tables or modifications to existing tables are required.

Potential database design:

### merchants

Suggested fields:

- id (UUID, primary key)
- user_id (UUID, references auth.users)
- merchant_name (TEXT)
- normalized_name (TEXT)
- representative_description (TEXT)
- category_id (UUID, nullable, references categories)
- auto_categorize (BOOLEAN, NOT NULL, DEFAULT FALSE)
- transaction_count (INTEGER or derived from transactions)
- created_at
- updated_at

### Transaction relationship

Determine the best way to associate existing transactions with merchants.

Possible approaches:

- Add nullable merchant_id to transactions.
- Or use a reliable matching mechanism based on normalized descriptions.

Prefer an explicit merchant_id relationship if it fits the existing architecture and provides reliable matching.

Requirements:

- Prevent duplicate merchants for the same user and normalized merchant identifier.
- Add appropriate indexes for lookup performance.
- Add foreign keys and appropriate delete/update behavior.
- Ensure transaction_count stays accurate or calculate it dynamically when appropriate.
- Do not store redundant data unnecessarily.

If additional columns or tables are needed, implement them through proper Supabase migrations.

**Do not modify the live database manually without understanding the existing schema and migration workflow.**

Use the connected Supabase MCP to inspect the current database, apply migrations if appropriate, and verify the resulting schema.

Follow existing database conventions.

## 9. Security & RLS

This application is multi-user, even though it is currently designed for personal use.

Ensure:

- Users can only view their own merchants.
- Users can only modify their own merchants.
- Users cannot access another user's transactions through merchant relationships.
- RLS policies are implemented correctly.
- Foreign key relationships cannot be used to access another user's data.
- Any RPC functions must validate the authenticated user.

Do not disable existing RLS protections.

## 10. Testing Requirements

Add tests for the following scenarios:

1. A merchant with only 1 transaction should not appear in Merchant Management.
2. A merchant with 2 matching transactions should appear.
3. A merchant with 10 matching transactions should appear only once.
4. New merchants must have auto_categorize = FALSE.
5. Existing merchants with Auto OFF must not automatically categorize new transactions.
6. Existing merchants with Auto ON must categorize matching new transactions.
7. Changing a merchant's category without bulk update must not modify historical transactions.
8. Bulk category update must update all associated transactions.
9. Bulk update must not affect other merchants.
10. Manually assigned transaction categories must not be overwritten during import.
11. Duplicate statement imports must not create duplicate merchants or transactions.
12. Users must not access merchants or transactions belonging to other users.

Also test edge cases involving slightly different transaction descriptions.

## 11. Implementation Approach

Please implement this feature in a structured way:

Phase 1: Inspect the existing application, transaction model, import workflow, categories, and Supabase schema.

Phase 2: Design and implement the necessary database migrations, indexes, constraints, and RLS policies.

Phase 3: Implement merchant recognition and registration logic.

Phase 4: Integrate Auto Categorization into the existing transaction import process.

Phase 5: Build the Merchant Management page and its interactions.

Phase 6: Implement bulk category updates.

Phase 7: Add automated tests and run existing project checks.

## 12. Important Constraints

- Keep the current application architecture.
- Reuse existing categories and transaction models.
- Do not introduce AI or external categorization APIs.
- Do not introduce unnecessary dependencies.
- Keep the existing PDF import functionality working.
- Auto Categorization must default to OFF for every new merchant.
- Do not automatically change historical transaction categories unless the user explicitly confirms a bulk update.
- Preserve existing authentication and RLS security.
- Do not make destructive database changes.
- Use Supabase MCP for database inspection and migration verification.

At the end, provide a summary of:

1. What was implemented.
2. Database tables and columns added or modified.
3. Migrations created and applied.
4. RLS policies and indexes added.
5. How merchant matching works.
6. How Auto Categorization works.
7. Tests executed and their results.
8. Any remaining issues or manual steps required.

Please implement the feature, not just provide a proposal.
