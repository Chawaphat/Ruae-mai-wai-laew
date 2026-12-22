-- Savings categories: picking one on a transaction asks for a savings account and records the money
-- as a transfer to it (so it is not counted as spending). The Dashboard reports them separately.
alter table public.categories add column is_saving boolean not null default false;

insert into public.categories (user_id, name, type, icon, color, is_saving)
select u.user_id, 'Savings', 'EXPENSE', 'wallet', '#2f9e6f', true
from (select distinct user_id from public.categories) u
where not exists (select 1 from public.categories x where x.user_id = u.user_id and x.type = 'EXPENSE' and x.name = 'Savings');

insert into public.categories (user_id, name, type, icon, color, is_saving)
select u.user_id, 'Savings withdrawal', 'INCOME', 'wallet', '#2f9e6f', true
from (select distinct user_id from public.categories) u
where not exists (select 1 from public.categories x where x.user_id = u.user_id and x.type = 'INCOME' and x.name = 'Savings withdrawal');

update public.categories set is_saving = true
where (type = 'EXPENSE' and name = 'Savings') or (type = 'INCOME' and name = 'Savings withdrawal');
