alter table public.profiles
  add column cycle_start_day smallint not null default 25 check (cycle_start_day between 1 and 28);
