# Phase 1 — Supabase Database Setup

You are working on a personal finance tracking web application called "Personal Finance Tracker".

I have connected the official Supabase MCP server to this project. Use the connected Supabase MCP tools to inspect and manage the development Supabase project.

## Your tasks

### 1. Inspect the environment

- Verify that the Supabase MCP connection is available.
- Identify the connected Supabase project.
- Inspect existing tables and schema before making changes.
- Do not overwrite or delete existing data or tables.

### 2. Design the database

Design a normalized PostgreSQL schema for the following entities:

**profiles**

- id (UUID, references auth.users)
- display_name
- created_at
- updated_at

**categories**

- id (UUID)
- user_id
- name
- type (INCOME or EXPENSE)
- icon
- color
- created_at

**statement_imports**

- id (UUID)
- user_id
- bank_name
- account_holder_name
- statement_period_start
- statement_period_end
- file_name
- file_hash
- created_at

**transactions**

- id (UUID)
- user_id
- import_id
- transaction_date
- transaction_time (nullable)
- description
- transaction_type (INCOME or EXPENSE)
- amount (NUMERIC, not floating point)
- balance (nullable)
- category_id (nullable)
- created_at
- updated_at

### 3. Database requirements

- Use UUID primary keys.
- Use appropriate foreign keys and indexes.
- Add constraints to prevent invalid transaction types and negative transaction amounts.
- Ensure each category belongs to either INCOME or EXPENSE.
- A transaction's category type must match its transaction type. Enforce this through appropriate database design or validation.
- Support multiple transactions belonging to one statement import.
- Prevent duplicate statement imports using a combination of user_id and file_hash.
- Use TIMESTAMPTZ for timestamps and DATE for transaction dates where appropriate.
- Create updated_at triggers where necessary.

### 4. Security

- Enable Row Level Security on all user-owned tables.
- Create policies so authenticated users can only access their own records.
- Never expose the Supabase service role key to the frontend.
- Do not make tables publicly readable or writable.
- Do not disable RLS for convenience.

### 5. Migrations and TypeScript

- Create SQL migration files in the project's supabase/migrations directory.
- Apply migrations using Supabase MCP.
- Verify that the resulting schema matches the migration.
- Generate TypeScript database types if supported by the connected MCP tools.

### 6. Default categories

Prepare initial categories for each user.

INCOME:

- Salary
- Freelance
- Transfer Received
- Other Income

EXPENSE:

- Food
- Drinks
- Transportation
- Fuel
- Shopping
- Entertainment
- Bills
- Accommodation
- Healthcare
- Other Expenses

### 7. Final report

After completing the database setup, report:

- Tables created
- Relationships
- RLS policies
- Indexes and constraints
- Migration filenames
- Any issues or decisions requiring my approval

IMPORTANT:

- Do not build the frontend yet.
- Do not create AI categorization features.
- Do not store uploaded PDF files or PDF passwords in the database.
- Do not invent transaction data.
- Prefer database migrations over manually modifying the schema without migration history.
