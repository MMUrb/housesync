-- ============================================================================
-- Four holes in the live database (found by the review of 26/12/2026).
-- Safe to run twice. Nothing here depends on HouseSync Plus.
--
-- 1. The "too many tries" counter could be called by anybody, signed in or
--    not, so any limit could be wiped or used up for somebody else.
-- 2. Its rows (which hold internet addresses) were kept for ever.
-- 3. A cost could be pointed at another house's bill, which stopped that
--    bill being sent.
-- 4. The Simplified "everyone is square" tidy-up also ran in other houses.
-- ============================================================================

-- 1 and 2. Only the server may count tries, and old rows clear themselves.
create or replace function public.rate_limit_hit(
  p_key text,
  p_max integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_start timestamptz;
begin
  -- One call in a hundred clears out a few old counters (the longest limit is
  -- a day). Rows somebody else is using are skipped, so it never waits.
  if random() < 0.01 then
    delete from public.rate_limits
     where key in (select r.key from public.rate_limits r
                    where r.window_start < now() - interval '2 days' and r.key <> p_key
                    order by r.window_start limit 500 for update skip locked);
  end if;

  select count, window_start into v_count, v_start
  from public.rate_limits
  where key = p_key
  for update;

  if not found then
    insert into public.rate_limits (key, count, window_start)
    values (p_key, 1, now())
    on conflict (key) do update set count = public.rate_limits.count + 1;
    return true;
  end if;

  if v_start < now() - make_interval(secs => p_window_seconds) then
    update public.rate_limits set count = 1, window_start = now() where key = p_key;
    return true;
  end if;

  if v_count >= p_max then
    return false;
  end if;

  update public.rate_limits set count = count + 1 where key = p_key;
  return true;
end;
$$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
create index if not exists idx_rate_limits_window on public.rate_limits (window_start);
delete from public.rate_limits where window_start < now() - interval '2 days';

-- Only the "new house" trigger uses this one.
revoke all on function public.seed_house_categories(uuid) from public, anon, authenticated;
grant execute on function public.seed_house_categories(uuid) to service_role;

-- 3. A cost can only belong to one of its own house's bills.
update public.expenses e
   set bill_id = null
  from public.recurring_bills b
 where b.id = e.bill_id and b.house_id <> e.house_id;

create or replace function public.guard_expense_bill_house()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.bill_id is not null
     and not exists (select 1 from public.recurring_bills b where b.id = new.bill_id and b.house_id = new.house_id) then
    raise exception 'bill_other_house' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_expense_bill_house() from public, anon, authenticated;

drop trigger if exists trg_guard_expense_bill_house_insert on public.expenses;
create trigger trg_guard_expense_bill_house_insert
  before insert on public.expenses
  for each row when (new.bill_id is not null)
  execute function public.guard_expense_bill_house();

drop trigger if exists trg_guard_expense_bill_house_update on public.expenses;
create trigger trg_guard_expense_bill_house_update
  before update of bill_id, house_id on public.expenses
  for each row when (new.bill_id is not null and (new.bill_id is distinct from old.bill_id or new.house_id is distinct from old.house_id))
  execute function public.guard_expense_bill_house();

-- 4. Same as 0039, except the house must be a Simplified one.
create or replace function public.settle_sweep(p_house_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_split_ids uuid[];
  v_sett_ids  uuid[];
  v_pending   int;
  v_off       int;
begin
  -- Serialise against concurrent sweeps, mode switches and payments.
  perform pg_advisory_xact_lock(hashtext('housesync-settle:' || p_house_id::text));

  -- Caller must be able to see the house (RLS), and only Simplified houses
  -- settle as a whole: anywhere else this could close a payment that's still
  -- waiting to be confirmed.
  if not exists (select 1 from public.houses where id = p_house_id and settle_mode = 'simplified') then
    return false;
  end if;

  -- Pin down exactly which rows this sweep is about BEFORE checking them.
  -- Each statement below sees its own snapshot (read committed), so without
  -- this an expense added between the check and the update could be swept
  -- up and wrongly confirmed. Rows created after this point are left alone.
  select coalesce(array_agg(s.id), '{}') into v_split_ids
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
   where e.house_id = p_house_id and s.status <> 'confirmed';

  select coalesce(array_agg(id), '{}') into v_sett_ids
    from public.settlements
   where house_id = p_house_id and not absorbed;

  if cardinality(v_split_ids) = 0 and cardinality(v_sett_ids) = 0 then
    return false; -- nothing to reconcile
  end if;

  -- A payment still waiting on a confirm blocks the sweep.
  select count(*) into v_pending
    from public.settlements
   where id = any(v_sett_ids) and status = 'pending';
  if v_pending > 0 then return false; end if;

  -- Net position per person in pence must be exactly zero for everyone,
  -- computed over the pinned rows only.
  with legs as (
    select e.paid_by as uid, round(s.amount_owed * 100)::bigint as c
      from public.expense_splits s
      join public.expenses e on e.id = s.expense_id
     where s.id = any(v_split_ids) and s.user_id <> e.paid_by
    union all
    select s.user_id, -round(s.amount_owed * 100)::bigint
      from public.expense_splits s
      join public.expenses e on e.id = s.expense_id
     where s.id = any(v_split_ids) and s.user_id <> e.paid_by
    union all
    select from_user, round(amount * 100)::bigint
      from public.settlements
     where id = any(v_sett_ids)
    union all
    select to_user, -round(amount * 100)::bigint
      from public.settlements
     where id = any(v_sett_ids)
  ), nets as (
    select uid, sum(c) as net from legs group by uid
  )
  select count(*) into v_off from nets where net <> 0;
  if v_off > 0 then return false; end if;

  update public.expense_splits
     set status = 'confirmed', confirmed_at = now()
   where id = any(v_split_ids) and status <> 'confirmed';

  update public.settlements
     set absorbed = true
   where id = any(v_sett_ids) and not absorbed;

  return true;
end;
$$;

notify pgrst, 'reload schema';

select
  not has_function_privilege('anon', 'public.rate_limit_hit(text, integer, integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.rate_limit_hit(text, integer, integer)', 'execute')
    and has_function_privilege('service_role', 'public.rate_limit_hit(text, integer, integer)', 'execute')
    and not has_function_privilege('anon', 'public.seed_house_categories(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.seed_house_categories(uuid)', 'execute') as limits_are_safe,
  (select count(*) from pg_trigger where tgname in ('trg_guard_expense_bill_house_insert', 'trg_guard_expense_bill_house_update')) = 2
    and not exists (select 1 from public.expenses e join public.recurring_bills b on b.id = e.bill_id where b.house_id <> e.house_id) as bills_are_safe,
  position('settle_mode' in pg_get_functiondef('public.settle_sweep(uuid)'::regprocedure)) > 0 as tidy_up_is_safe;
