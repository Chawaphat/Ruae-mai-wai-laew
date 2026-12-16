# Feature: Transaction Treatment & Pass-through Money Management

Implement a complete **Transaction Treatment** feature in the existing personal finance application.

## 1. Context and Main Objective

This is a personal finance application built with Next.js, React, Supabase, and PostgreSQL.

The application already supports:

- Bank statement PDF imports.
- Transactions with income/expense types.
- Categories and merchant management.
- Dashboard with income, expenses, cash flow, and personal expense metrics.
- Shared Expenses, including contacts, expense splits, repayments, and linked bank transactions.

I want to add a new feature called **Transaction Treatment**.

The main purpose is to distinguish between:

1. Money that genuinely belongs to me and should count toward my personal income or expenses.
2. Money that passes through my bank account but is not my personal income or expense.
3. Transfers between my own accounts.
4. Transactions that are partially personal and partially pass-through.

The application should continue importing and preserving every original bank transaction. Transaction Treatment determines how each transaction contributes to financial reports.

**Important:** This is not a replacement for Category. Category and Transaction Treatment must be separate concepts.

- Category answers: What is this transaction about?
- Treatment answers: How should this transaction affect my personal financial reports?

Before implementation, inspect the existing codebase, database schema, migrations, transaction reporting views, Shared Expenses implementation, and Dashboard calculations.

Reuse existing architecture and conventions. Do not create duplicate tables, duplicate transaction records, or competing calculation systems.

Use the connected Supabase MCP to inspect the actual database schema and migration state before making changes.

## 2. Transaction Treatment Types

Implement the following treatment types.

### A. Personal

Default treatment for normal personal financial activity.

- Personal Income: included in personal income.
- Personal Expense: included in personal expenses.

Existing transactions should retain their current behavior unless explicitly reclassified.

### B. Pass-through

For money that enters or leaves my account but does not belong to my personal finances.

Examples:

- My mother transfers tuition money to me, and I pay the university.
- A friend asks me to buy something for them.
- I pay for something on behalf of another person and receive the money later.
- Someone transfers money to me for a specific purpose.

Pass-through transactions must not be counted as personal income or personal expenses.

However, they must remain visible in cash movement reports and in the Transaction Treatment management page.

### C. Transfer

For transfers between my own bank accounts.

Transfers must not be counted as personal income or expenses.

If both sides of a transfer are imported, allow linking the outgoing and incoming transactions to avoid double counting.

Do not assume every bank transfer is automatically a transfer between my own accounts.

### D. Shared Expense / Reimbursement Integration

The existing Shared Expenses feature already handles expense splits and repayments.

Do not duplicate its functionality.

- Existing linked reimbursements must continue to be excluded from personal income.
- Shared Expense repayments must not be treated as ordinary Pass-through repayments.
- Reuse existing transaction linking and allocation logic wherever appropriate.
- Prevent a transaction from being allocated twice across Shared Expenses and Transaction Treatment.

## 3. Transaction Treatment Management Page

Create a dedicated page named:

`Transaction Treatment`

This page should provide a clear overview of all money movements that are excluded from personal income or expenses.

Include the following sections:

### Overview Cards

- Total Pass-through Money Received
- Total Pass-through Money Paid
- Unallocated / Unmatched Amount
- Pending Treatments
- Completed Treatments

Allow filtering by date range and status.

### Treatment List

Display each treatment with:

- Treatment title
- Related person or organization (optional)
- Total incoming amount
- Total outgoing amount
- Remaining balance
- Status
- Related transactions
- Created date and last updated date

Support search, date filtering, and status filtering.

### Treatment Status

Use clear statuses:

- Pending: Money has been received or spent, but the related transaction flow is incomplete.
- Partially Completed: Some of the intended money movement has been completed.
- Completed: All expected incoming and outgoing amounts have been properly allocated.
- Unbalanced: Incoming and outgoing amounts do not reconcile and require review.
- Cancelled: The treatment has been cancelled.

Do not mark a treatment as Completed merely because incoming and outgoing totals happen to match. All required allocations and intended amounts must be satisfied.

## 4. Create a Treatment from a Transaction

Add an action to transaction rows and transaction details:

`Set Treatment`

When selected, allow the user to:

1. Choose Personal, Pass-through, or Transfer.
2. If Pass-through, create a new treatment or link to an existing one.
3. Enter a treatment title.
4. Optionally select a contact or enter a description.
5. Set the expected amount if known.
6. Add a note.
7. Save.

Example:

Transaction:
`TRANSFER FROM MOTHER +20,000 THB`

User selects:

- Treatment: Pass-through
- Title: University Tuition
- Related person: Mother
- Expected amount: 20,000 THB

The transaction is now part of a Tuition treatment.

The original transaction amount, date, description, and type must remain unchanged.

## 5. Link Incoming and Outgoing Transactions

This is one of the most important parts of the feature.

A single treatment must support linking multiple incoming and outgoing bank transactions.

Example:

Mother transfers 20,000 THB for tuition.

Transactions:

- Incoming: +20,000 THB (Mother)
- Outgoing: -20,000 THB (University)

The user opens the Tuition treatment and links both transactions.

Expected result:

- Total received: 20,000 THB
- Total spent: 20,000 THB
- Remaining balance: 0 THB
- Status: Completed
- Personal Income impact: 0 THB
- Personal Expense impact: 0 THB

Support:

- One incoming transaction linked to multiple outgoing transactions.
- Multiple incoming transactions linked to one or multiple outgoing transactions.
- Partial allocations.
- Linking an existing transaction to a treatment.
- Unlinking an allocation.
- Editing allocation amounts.

Never allocate more than the original transaction amount.

Never allocate more than the available unallocated balance of a transaction.

Prevent duplicate allocations and double counting.

## 6. Partial and Excess Amount Handling

The system must support cases where incoming and outgoing amounts differ.

Example A: Friend asks me to buy something for 60 THB.

Transactions:

- Outgoing: -60 THB
- Incoming: +60 THB

Result:

- Pass-through received: 60 THB
- Pass-through spent: 60 THB
- Remaining balance: 0 THB
- Status: Completed

Example B: Friend asks me to buy something for 60 THB but transfers 100 THB.

Transactions:

- Outgoing: -60 THB
- Incoming: +100 THB

Result:

- 60 THB is allocated to the purchase.
- 40 THB remains unallocated.

The remaining 40 THB must NOT automatically become personal income.

Allow the user to decide what happens to the excess amount:

1. Keep as outstanding pass-through balance.
2. Return the excess to the friend by linking a later outgoing transaction.
3. Reclassify the excess as Personal Income, with a selected category (e.g. Gift).
4. Allocate the excess to another treatment.

Example C: I pay first and receive money later.

Transactions:

- Outgoing: -60 THB
- Incoming: +60 THB several days later.

The treatment must remain Pending until the repayment is linked.

Example D: Money received before spending.

Transactions:

- Incoming: +20,000 THB
- No outgoing transaction yet.

The treatment must remain Pending and show 20,000 THB available to spend.

Important:
The system must distinguish between:

- Unallocated received amount.
- Unreimbursed amount I have paid on behalf of someone else.
- Amount already settled.
- Excess amount that needs a decision.

Do not use a single ambiguous balance field for all these concepts.

## 7. Split a Single Transaction Across Multiple Treatments

A single bank transaction may contain more than one financial purpose.

Example:

I receive 1,000 THB from a friend:

- 600 THB is repayment for something I purchased.
- 400 THB is a personal gift.

Allow splitting the transaction into separate allocations:

- 600 THB -> Pass-through treatment.
- 400 THB -> Personal Income, category Gift.

Another example:

I pay 1,000 THB:

- 600 THB is a purchase for a friend.
- 400 THB is my personal purchase.

Allow:

- 600 THB -> Pass-through.
- 400 THB -> Personal Expense with an appropriate category.

The sum of allocations must never exceed the original transaction amount.

The remaining unallocated amount should be clearly visible.

Keep the original bank transaction intact. Do not duplicate it.

Implement this using a proper allocation model rather than duplicating transactions.

## 8. Dashboard Integration

Update all existing financial reporting calculations to respect Transaction Treatment.

The personal finance Dashboard must include only actual personal financial activity.

### Personal Finance Metrics

- Gross Income: actual personal income only.
- Gross Expenses: actual personal expenses only.
- Net Personal Expenses: my actual personal responsibility.
- Net Cash Flow: personal income minus personal cash expenses, with linked reimbursements handled consistently.
- Reimbursements: continue using existing Shared Expenses logic.
- Outstanding: continue using existing Shared Expenses balances.

Pass-through transactions must not affect personal income or personal expenses.

Transfer transactions must not affect personal income or personal expenses.

### Cash Movement Reporting

Add a separate cash movement view or section that includes:

- Total money entering the bank account.
- Total money leaving the bank account.
- Pass-through incoming amount.
- Pass-through outgoing amount.
- Own-account transfers.
- Unallocated or pending amounts.

Make sure this view does not double count transaction allocations.

### Category Charts

Personal category charts must exclude:

- Pass-through amounts.
- Transfers.
- Shared Expense reimbursements.

For split transactions, only the personal portion should appear in the appropriate category.

## 9. Transaction UI

In the Transactions page, make the treatment status easy to understand.

For example:

- Personal
- Pass-through
- Transfer
- Shared Expense Repayment
- Partially Allocated
- Unclassified

Add a visible indicator or badge to transactions with a non-default treatment.

Provide a quick action to:

- Set Treatment
- View Treatment
- Link to Existing Treatment
- Remove Treatment (only when safe)

Do not clutter the transaction list.

The user should be able to understand at a glance why a transaction is excluded from personal reports.

## 10. Database Design and Data Integrity

Inspect the existing schema first.

Design the smallest normalized database changes that fit the current architecture.

Potential concepts:

- pass_through_treatments
- transaction_allocations
- treatment participants or contacts (reuse existing contacts where appropriate)

Do not blindly create these exact tables if existing structures can support the feature.

Requirements:

- Every record must be scoped to the authenticated user.
- RLS must protect all new tables.
- Foreign keys and indexes must be appropriate.
- Prevent allocations from exceeding original transaction amounts.
- Prevent allocations across different users.
- Prevent conflicting allocations between Shared Expenses and Transaction Treatment.
- Use atomic database operations for multi-record updates.
- Preserve original imported transactions.
- Support safe edit, unlink, cancellation, and deletion rules.
- Avoid destructive migrations.

If the existing transaction reporting view needs modification, preserve its existing Shared Expenses behavior.

Review all database functions and views that calculate income, expenses, reimbursements, and balances.

## 11. Existing Data and Backward Compatibility

This feature must not silently reclassify existing transactions.

- Existing transactions should remain Personal by default unless they are already classified by Shared Expenses or another existing system.
- Existing Shared Expense repayments must retain their current behavior.
- Existing Dashboard calculations must remain correct.
- Do not reset or delete any existing transaction, category, merchant, contact, or Shared Expense data.

Create safe migrations and update existing reporting logic carefully.

## 12. Testing Requirements

Add unit tests and database tests covering at least:

1. Mother transfers tuition money and I pay the tuition.
2. Incoming money exists but has not been spent.
3. I pay first and receive repayment later.
4. Friend asks me to buy something for 60 THB and repays 60 THB.
5. Friend asks me to buy something for 60 THB but transfers 100 THB.
6. Excess money is reclassified as personal income.
7. Excess money is returned to the friend.
8. One transaction is split between Personal and Pass-through.
9. One transaction is allocated to multiple treatments.
10. Partial allocations.
11. Unlinking a transaction.
12. Editing an allocation.
13. Preventing allocations beyond the transaction amount.
14. Preventing duplicate allocation.
15. Preventing cross-user access.
16. Shared Expenses reimbursement compatibility.
17. Dashboard calculations exclude Pass-through and Transfer amounts.
18. Category charts include only personal portions.
19. Existing transactions remain unchanged after migration.
20. Cancelled treatments do not distort reports.

Run:

- Typecheck
- Lint
- Unit tests
- Database tests
- Production build

## 13. Documentation

Create a Thai usage guide:

`docs/transaction-treatment.th.md`

Explain:

- What Transaction Treatment is.
- Difference between Category and Treatment.
- How to create a treatment.
- How to link incoming and outgoing transactions.
- How to handle excess money.
- How to split transactions.
- How this affects the Dashboard.
- How this works alongside Shared Expenses.

Update README.md with the new feature and migration information.

## 14. Important Implementation Instructions

- Inspect the current codebase and Supabase database before implementation.
- Use Supabase MCP for schema inspection and migrations.
- Reuse existing Shared Expenses architecture where appropriate.
- Do not duplicate transaction records.
- Do not overwrite original bank statement data.
- Do not automatically classify ambiguous transactions.
- Do not automatically turn excess pass-through money into personal income.
- Preserve all existing features and behavior.
- Do not create test data in the live database without asking me first.
- Prefer Local Supabase or a separate test environment for browser testing.
- Do not claim browser testing passed unless the UI was actually tested.
- Do not commit or push changes unless I explicitly ask.

After implementation, provide:

1. Summary of features implemented.
2. Database changes and migrations.
3. Dashboard calculation changes.
4. Tests and results.
5. Remaining limitations.
6. Browser testing status.
7. Any decisions that require my approval.

The primary goal is accurate personal financial analysis, not simply recording every movement of money in the bank account.

**The application must clearly distinguish money that passes through my account from money that genuinely belongs to me or represents my personal financial responsibility.**
