-- Covers the user_id foreign key of expense_splits (used by account deletion cascades).
create index expense_splits_user_idx on public.expense_splits (user_id);
