# Feature: Shared Expenses, Contact Management & Financial Reporting

## 1. Project Context

We are extending an existing personal finance web application.

Current functionality:

- PDF bank statement import.
- Transaction management.
- Manual transaction categorization.
- Merchant Management.
- Automatic Transaction Categorization.
- Monthly financial dashboard.
- Supabase PostgreSQL database and Supabase Auth.

I want to add a new feature called **Shared Expenses**.

The goal is to allow users to:

- Save and manage frequently used contacts.
- Split expenses with friends.
- Track how much each person owes.
- Track partial and completed repayments.
- Link incoming bank transactions to repayments.
- Calculate actual personal expenses correctly.
- Display both Gross and Net financial statistics on the dashboard.

Before implementing, inspect the existing codebase, database schema, transaction model, import workflow, merchant functionality, and dashboard calculations.

Reuse the existing architecture and components wherever possible.

Do not rewrite working functionality unnecessarily.

---

# 2. Contact Management

Create a new Contact Management feature.

Users should be able to save frequently used contacts and reuse them when creating Shared Expenses.

### Contact fields

Suggested structure:

- id (UUID, primary key)
- user_id (UUID, references auth.users)
- name (TEXT, required)
- note (TEXT, nullable)
- is_archived (BOOLEAN, default FALSE)
- created_at
- updated_at

Phone number and email should be optional and should not be required for this feature.

### Contact Management UI

Create a page called Contacts.

Users should be able to:

1. Add a contact.
2. Edit a contact.
3. Search contacts by name.
4. Archive contacts.
5. View a contact's shared expense history.
6. View the total outstanding amount owed by each contact.

Example:

| Contact  | Outstanding | Status  |
| -------- | ----------: | ------- |
| Friend A |        ฿150 | Unpaid  |
| Friend B |          ฿0 | Settled |
| Friend C |         ฿50 | Unpaid  |

Important:

- Contacts belong to individual users.
- Two users can have contacts with the same name.
- Prevent accidental duplicate contacts for the same user where appropriate.
- Archiving a contact must not delete their historical shared expenses or settlement records.
- Archived contacts must remain accessible through historical expense records.

---

# 3. Shared Expense Creation

Users should be able to create a Shared Expense from an existing expense transaction.

Add a new action to the existing transaction interface:

**Split Expense**

Example:

Transaction:

- Description: BADMINTON COURT
- Amount: ฿300
- Date: 2026-12-16
- Type: Expense

When the user clicks Split Expense, open a form to create a Shared Expense.

### Shared Expense fields

- Title
- Original transaction
- Total amount
- Expense date
- Category (reuse the existing transaction category)
- Split method
- Participants
- Notes (optional)

The original transaction must remain linked to the Shared Expense.

Do not create a duplicate expense transaction.

One original transaction should not accidentally be split multiple times.

If a user wants to modify an existing split, allow editing the existing Shared Expense instead.

---

# 4. Split Methods

Support two split methods.

### A. Equally Split

Divide the total amount equally among all participants, including the user who initially paid.

Example:

Total: ฿300

Participants:

- Me
- Friend A
- Friend B
- Friend C
- Friend D
- Friend E

Each person owes ฿50.

### B. Custom Split

Allow users to manually specify each participant's share.

Example:

| Participant | Share |
| ----------- | ----: |
| Me          |  ฿100 |
| Friend A    |   ฿50 |
| Friend B    |   ฿75 |
| Friend C    |   ฿75 |

Total must equal ฿300.

Validation requirements:

- All shares must be non-negative.
- The sum of all shares must exactly equal the original transaction amount, subject to currency precision.
- Handle rounding correctly when dividing amounts.
- Display validation errors if the split does not balance.

### Participants

- The current user must be included as a participant.
- Other participants should be selected from the saved Contact List.
- Allow adding a new contact directly from the split form.
- Avoid requiring users to create contacts before using Shared Expenses.
- Each participant's share must be stored independently.

For the initial version, assume the current user paid the original expense transaction.

Design the data model so that support for expenses paid by other participants can be added later without requiring a complete redesign.

---

# 5. Repayment & Settlement Tracking

This is one of the most important parts of the feature.

After creating a Shared Expense, the application must track how much each participant has repaid.

Example:

Original expense: ฿300

Personal share: ฿50

Amount owed by friends: ฿250

Users should be able to see:

| Participant | Owed | Paid | Remaining |
| ----------- | ---: | ---: | --------: |
| Me          |  ฿50 |   ฿0 |        ฿0 |
| Friend A    |  ฿50 |  ฿50 |        ฿0 |
| Friend B    |  ฿50 |  ฿25 |       ฿25 |
| Friend C    |  ฿50 |   ฿0 |       ฿50 |
| Friend D    |  ฿50 |  ฿50 |        ฿0 |
| Friend E    |  ฿50 |   ฿0 |       ฿50 |

Total:

- Original amount: ฿300
- Friends' total responsibility: ฿250
- Repaid: ฿125
- Outstanding: ฿125
- Personal expense: ฿50

### Partial Repayment

Support partial repayments.

Example:

Friend B owes ฿50.

They transfer ฿25 first.

The application should update:

- Total owed: ฿50
- Repaid: ฿25
- Remaining: ฿25
- Status: Partially Paid

When they transfer the remaining ฿25, the status becomes Paid.

### Settlement actions

For each participant, support:

1. Record Repayment.
2. View Repayment History.
3. Link Bank Transaction.
4. View Outstanding Amount.

Allow multiple repayments for the same participant.

Do not assume that one participant can only repay once.

### Manual Repayment

Users can manually record a repayment when they receive money.

Fields:

- Amount
- Payment date
- Note
- Optional linked bank transaction

If the repayment is recorded manually first, users should be able to link the corresponding imported bank transaction later.

Avoid counting the same repayment twice when a manually recorded repayment is subsequently linked to an imported transaction.

---

# 6. Link Repayments to Imported Transactions

Integrate Shared Expenses with the existing PDF bank statement import functionality.

Example:

A friend transfers ฿50 to the user.

The bank statement contains:

- Description: TRANSFER FROM FRIEND A
- Amount: +฿50
- Type: Income

The user should be able to select this transaction and link it to:

- Shared Expense: BADMINTON COURT
- Participant: Friend A
- Repayment amount: ฿50

After linking:

- Update Friend A's settled amount.
- Update their outstanding balance.
- Update the Shared Expense repayment status.
- Record the relationship between the incoming transaction and settlement.

### Important Accounting Rules

A repayment from a friend is NOT actual income.

When an incoming transaction is linked to a Shared Expense repayment:

- Do not count it as normal Income.
- Do not include it in income category statistics.
- Treat it as a reimbursement / expense recovery.
- Preserve the original bank transaction.
- Do not delete or modify the raw imported statement data unnecessarily.

The application should support partial allocation of an incoming transaction where appropriate, but the total amount allocated to settlements must never exceed the transaction amount.

Prevent linking the same incoming transaction multiple times in a way that causes double counting.

A transaction may only be linked to the amount that is actually available for allocation.

---

# 7. Shared Expenses Management Page

Add a new navigation item:

**Shared Expenses**

This page should provide an overview of all shared expenses.

Display:

- Expense title
- Original amount
- Personal share
- Total repaid
- Outstanding amount
- Number of participants
- Settlement status
- Expense date

Support:

- Search by title.
- Filter by status.
- Filter by date.
- Filter by contact.
- View expense details.
- Edit split details.
- Record repayments.
- View repayment history.

Suggested status values:

- Pending
- Partially Settled
- Settled

A Shared Expense should be Settled only when all external participants have fully repaid their outstanding balances.

Do not count the user's own share as an outstanding receivable.

---

# 8. Dashboard: Gross & Net Financial Reporting

This section is critical.

The existing dashboard must be updated to correctly distinguish between:

1. Gross Expenses
2. Reimbursements Received
3. Net Cash Outflow
4. Net Personal Expenses
5. Outstanding Receivables

These metrics have different meanings and must not be mixed.

### Example

The user pays ฿300 for a badminton court.

Six people participate, including the user.

Each person's share is ฿50.

Friends owe a total of ฿250.

So far, friends have repaid ฿150.

Remaining amount owed: ฿100.

Expected financial breakdown:

| Metric                  | Amount |
| ----------------------- | -----: |
| Gross Expenses          |   ฿300 |
| Personal Expense        |    ฿50 |
| Reimbursements Received |   ฿150 |
| Outstanding Receivables |   ฿100 |
| Net Cash Outflow        |   ฿150 |

### Important: Understand the Difference

**Gross Expenses**

The total actual expense transaction amount.

In this example: ฿300.

**Net Personal Expenses**

The amount the user is personally responsible for.

Formula:

Personal Expense = Total Shared Expense × User's Allocated Share

In this example: ฿50.

This amount does not depend on whether friends have repaid yet.

**Reimbursements Received**

The amount actually received from other participants.

In this example: ฿150.

This is not Income.

**Outstanding Receivables**

The amount other participants still owe.

Formula:

Outstanding = Total External Participants' Shares - Total Confirmed Repayments

In this example: ฿100.

**Net Cash Outflow**

The actual amount of cash that has left the user's account after received repayments.

Formula:

Net Cash Outflow = Gross Expenses - Reimbursements Received

In this example: ฿150.

### Dashboard Display

Show both Gross and Net statistics.

Suggested dashboard cards:

- Gross Income
- Gross Expenses
- Reimbursements Received
- Net Cash Flow
- Net Personal Expenses
- Outstanding Receivables

Avoid treating reimbursements as income.

Allow users to switch between:

- Gross View
- Net Personal View

If appropriate, show both views simultaneously.

### Date Handling

Financial reporting must use correct date attribution.

- Gross expenses and personal expenses should be attributed to the original expense date.
- Reimbursements should be attributed to the actual repayment date.
- Outstanding receivables should reflect the current unpaid balance.
- Net cash flow should reflect actual cash movements within the selected reporting period.

For example, if a shared expense occurs in December but a friend repays in January:

- The expense belongs to December.
- The reimbursement belongs to January.
- Do not artificially move the reimbursement into December.

Do not simply subtract all repayments from expenses in the same month.

---

# 9. Database Design

Inspect the existing Supabase schema before implementing migrations.

Proposed tables:

### A. contacts

Suggested fields:

- id UUID PRIMARY KEY
- user_id UUID NOT NULL REFERENCES auth.users(id)
- name TEXT NOT NULL
- note TEXT NULL
- is_archived BOOLEAN NOT NULL DEFAULT FALSE
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

### B. shared_expenses

Suggested fields:

- id UUID PRIMARY KEY
- user_id UUID NOT NULL REFERENCES auth.users(id)
- transaction_id UUID NOT NULL REFERENCES transactions(id)
- title TEXT NOT NULL
- total_amount NUMERIC(12,2) NOT NULL
- split_method TEXT NOT NULL
- expense_date DATE NOT NULL
- note TEXT NULL
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Ensure transaction_id cannot be used to create multiple active Shared Expenses for the same original transaction.

### C. expense_splits

Suggested fields:

- id UUID PRIMARY KEY
- shared_expense_id UUID NOT NULL REFERENCES shared_expenses(id)
- contact_id UUID NULL REFERENCES contacts(id)
- participant_name_snapshot TEXT NOT NULL
- is_owner BOOLEAN NOT NULL DEFAULT FALSE
- share_amount NUMERIC(12,2) NOT NULL
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

The user should be represented as a participant with is_owner = TRUE and contact_id = NULL.

Store a participant name snapshot to preserve historical information if a contact is renamed or archived.

Ensure each Shared Expense has exactly one owner participant.

### D. expense_settlements

Suggested fields:

- id UUID PRIMARY KEY
- user_id UUID NOT NULL REFERENCES auth.users(id)
- expense_split_id UUID NOT NULL REFERENCES expense_splits(id)
- transaction_id UUID NULL REFERENCES transactions(id)
- amount NUMERIC(12,2) NOT NULL
- settled_at TIMESTAMPTZ NOT NULL
- note TEXT NULL
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Allow multiple settlement records for a single participant.

A settlement may initially have no transaction_id if recorded manually.

Later, the user can link an imported transaction to that existing settlement.

### Database Integrity

Implement appropriate:

- Foreign keys.
- Unique constraints.
- Indexes.
- Check constraints.
- RLS policies.

Ensure:

- Split amounts sum to the Shared Expense total.
- Settlement amounts never exceed a participant's share.
- All linked records belong to the same authenticated user.
- Only incoming transactions can be linked as repayments.
- Linked transaction allocations never exceed the incoming transaction amount.
- No duplicate or invalid settlements.

Some of these rules require database functions or triggers because they involve multiple rows.

Prefer atomic operations through Supabase RPC functions or another secure transactional approach.

Do not rely exclusively on frontend validation.

If the existing schema requires a different design, adapt it while preserving the same business rules.

---

# 10. Supabase Security & Migrations

Use the connected Supabase MCP to inspect the current database.

Create proper timestamped SQL migrations using the existing project migration conventions.

Requirements:

- Enable RLS on all new tables.
- Users can only access their own contacts.
- Users can only access their own shared expenses.
- Users can only access their own splits and settlements.
- Validate ownership when linking transactions.
- Prevent cross-user relationships through foreign keys or secure database functions.
- Do not disable existing RLS policies.
- Do not expose service-role credentials to the frontend.

Inspect existing indexes and avoid unnecessary duplicates.

After applying migrations, verify the resulting schema and RLS policies.

Do not perform destructive changes to existing data.

---

# 11. User Experience & Design

Follow the existing application's visual style.

Keep the interface:

- Minimal.
- Clean.
- Responsive.
- Easy to understand.
- Consistent with existing dashboard and transaction pages.

Avoid adding unnecessary complexity.

Important user flows should require as few clicks as possible.

Examples:

Flow A:
Transaction → Split Expense → Select Contacts → Choose Split Method → Save.

Flow B:
Import Statement → Find Incoming Transfer → Link Repayment → Select Contact → Confirm.

Flow C:
Contacts → Select Friend → View Shared Expenses → View Outstanding Balance.

Use clear confirmation dialogs for operations that modify historical financial records.

---

# 12. Testing Requirements

Add tests for the following:

### Contacts

1. Create a contact.
2. Edit a contact.
3. Archive a contact.
4. Prevent users from accessing another user's contacts.
5. Preserve historical records when a contact is archived or renamed.

### Shared Expenses

6. Create an equally split expense.
7. Create a custom split expense.
8. Correctly handle decimal rounding.
9. Reject invalid split totals.
10. Prevent duplicate splitting of the same transaction.
11. Preserve the original transaction.

### Repayments

12. Record a full repayment.
13. Record partial repayments.
14. Update outstanding balances correctly.
15. Prevent repayments exceeding the participant's share.
16. Link an incoming transaction to a settlement.
17. Link a manually recorded settlement to an imported transaction later.
18. Prevent double counting.
19. Prevent cross-user transaction linking.

### Financial Calculations

20. Calculate Gross Expenses correctly.
21. Calculate Net Personal Expenses correctly.
22. Calculate Reimbursements Received correctly.
23. Calculate Outstanding Receivables correctly.
24. Calculate Net Cash Outflow correctly.
25. Ensure reimbursements are excluded from normal Income.
26. Ensure reimbursements are not included in income category statistics.
27. Correctly attribute expenses and repayments to different months.

### Regression

28. Existing PDF imports must continue working.
29. Existing transaction categorization must continue working.
30. Existing Merchant Management must continue working.
31. Existing dashboard functionality must not break.

Run all existing tests and project checks.

---

# 13. Implementation Phases

Please implement the feature in the following order:

Phase 1: Inspect existing project architecture, database schema, and dashboard calculations.

Phase 2: Design and implement database migrations, RLS, indexes, and integrity constraints.

Phase 3: Implement Contact Management.

Phase 4: Implement Shared Expense creation and split calculations.

Phase 5: Implement Repayment and Settlement Tracking.

Phase 6: Integrate settlements with imported incoming transactions.

Phase 7: Implement the Shared Expenses Management page.

Phase 8: Update dashboard calculations to support Gross and Net reporting.

Phase 9: Add tests, run checks, and verify existing functionality.

Do not stop after providing a proposal. Implement the feature.

---

# 14. Final Implementation Report

When finished, provide:

1. Summary of implemented features.
2. New pages and UI components.
3. Database tables created or modified.
4. Migrations created and applied.
5. RLS policies and indexes added.
6. How split calculations work.
7. How partial repayments work.
8. How imported bank transactions are linked to repayments.
9. How Gross and Net calculations work.
10. Tests executed and their results.
11. Any remaining issues or manual steps.

Important: Do not claim browser testing has passed unless the application has actually been tested in a browser.

Preserve all existing application functionality and data.

หลังจาก เสร็จ แล้วเขียน readme วิธีใช้ feature นี้ให้ด้วย เป็นภาษาไทย
Gross Expenses, Net Personal Expenses, Reimbursements และ Outstanding วงเล็บแปลเป็นไทยให้ด้วยว่าแต่ละอันคืออะไร
