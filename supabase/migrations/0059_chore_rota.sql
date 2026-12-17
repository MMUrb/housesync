-- 0059: chores keep moving when nobody ticks them.
--
-- A repeating chore used to move on ONLY when someone ticked it: the phone
-- closed the turn, then inserted the next one. If nobody ticked it, that
-- chore's rota stopped for good. Now:
-- 1. Ticking goes through complete_chore: the turn is locked, closed and its
--    next turn created in one transaction. Two people ticking at once, or a
--    tick racing the daily job, can no longer make two next turns.
-- 2. The daily job calls pass_missed_chores (service role only). A repeating
--    turn still open a few days after its due date is closed as 'missed' and
--    the next person's turn starts on the next scheduled date. One step only,
--    however late the turn is.
-- 3. chores.follows links each turn to the one before it, and is unique: a
--    turn can only ever have one next turn, whatever happens upstream.
-- 4. chores.missed_in_a_row counts the misses in a row before this turn. At
--    the limit the job leaves the chore alone (paused) until someone ticks or
--    edits it. The job also leaves turns that are already very late alone.
--
-- Nobody is named anywhere: a missed turn is not shown in the app, and no
-- feed line or chat message is written for it.
--
-- Numbered 0059 because the unreleased Plus branch already uses 0052-0058.
-- Additive only: run BEFORE deploying the code that calls these functions.
-- The live code keeps working in the meantime (it never reads the new
-- columns). Safe to run twice.

-- ---------------------------------------------------------------------------
-- Columns + indexes
-- ---------------------------------------------------------------------------
alter table public.chores
  add column if not exists follows uuid references public.chores (id) on delete set null,
  add column if not exists missed_in_a_row int not null default 0
    constraint chores_missed_in_a_row_check check (missed_in_a_row >= 0);

-- One next turn per turn, whatever happens upstream.
create unique index if not exists chores_follows_once
  on public.chores (follows)
  where follows is not null;

-- The daily job and the day-of reminders read open turns by due date.
create index if not exists idx_chores_open_due
  on public.chores (due_date)
  where status = 'todo';

-- ---------------------------------------------------------------------------
-- chore_next_due: the next date on a chore's schedule
-- ---------------------------------------------------------------------------
-- Steps whole periods from p_from until the date is after p_today (or on it,
-- when p_today_counts). Always at least one step. Months are counted from
-- p_from itself, so a chore due on the 31st comes back on the 31st after a
-- shorter month instead of drifting to the 30th.
create or replace function public.chore_next_due(
  p_from date,
  p_repeat text,
  p_today date,
  p_today_counts boolean
) returns date
language plpgsql
immutable
set search_path = public
as $$
declare
  v_step interval := case p_repeat
    when 'weekly' then interval '7 days'
    when 'fortnightly' then interval '14 days'
    when 'monthly' then interval '1 month'
  end;
  v_next date;
  n int := 1;
begin
  if v_step is null or p_from is null or p_today is null then
    return null;
  end if;
  loop
    v_next := (p_from + v_step * n)::date;
    exit when v_next > p_today or (p_today_counts and v_next = p_today) or n >= 5000;
    n := n + 1;
  end loop;
  return v_next;
end;
$$;

-- ---------------------------------------------------------------------------
-- chore_next_person: who the rota hands a turn to
-- ---------------------------------------------------------------------------
-- Members in the order they joined, like the Chores page. Nobody assigned
-- ("Anyone") stays nobody. Someone who has left the house hands over to the
-- first member. SECURITY INVOKER: a signed-in caller only sees their own
-- houses' members.
create or replace function public.chore_next_person(p_house_id uuid, p_current uuid)
returns uuid
language sql
stable
set search_path = public
as $$
  with m as (
    select user_id,
           row_number() over (order by joined_at, id) as rn,
           count(*) over () as n
      from public.house_members
     where house_id = p_house_id
  )
  select case
    when p_current is null then null
    when exists (select 1 from m where user_id = p_current)
      then (select m2.user_id from m m2 where m2.rn = (select rn % n + 1 from m where user_id = p_current))
    else (select user_id from m where rn = 1)
  end;
$$;

-- ---------------------------------------------------------------------------
-- complete_chore: tick a turn and start the next one, all or nothing
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER, so RLS applies: a chore outside the caller's houses is
-- simply 'missing'. The next turn's date is the first on the schedule after
-- today, so ticking a late chore never makes a next turn that is already
-- late. A turn the daily job closed a moment ago (a screen that hadn't
-- refreshed) is credited as done, and no second next turn is made.
create or replace function public.complete_chore(p_chore_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v public.chores;
  v_me uuid := auth.uid();
  v_today date := (now() at time zone 'Europe/London')::date;
  v_next_id uuid;
  v_next_user uuid;
  v_next_due date;
begin
  if v_me is null then
    raise exception 'chore_not_signed_in';
  end if;

  select * into v from public.chores where id = p_chore_id for update;
  if not found then
    return jsonb_build_object('status', 'missing');
  end if;
  if v.status = 'done' then
    return jsonb_build_object('status', 'already_done');
  end if;

  update public.chores
     set status = 'done', completed_at = now(), completed_by = v_me
   where id = v.id;

  if v.repeat = 'once' then
    return jsonb_build_object('status', 'done');
  end if;

  -- Already handed on (closed by the daily job a moment ago, or ticked,
  -- un-ticked and ticked again): credit the tick, make nothing new. A late
  -- tick also means the misses are no longer in a row.
  if exists (select 1 from public.chores where follows = v.id) then
    if v.status = 'missed' then
      update public.chores set missed_in_a_row = 0 where follows = v.id and status = 'todo';
    end if;
    return jsonb_build_object('status', 'done');
  end if;

  v_next_user := public.chore_next_person(v.house_id, v.assigned_to);
  v_next_due := public.chore_next_due(coalesce(v.due_date, v_today), v.repeat, v_today, false);

  insert into public.chores (
    house_id, title, assigned_to, due_date, repeat, status, created_by, follows, missed_in_a_row
  ) values (
    v.house_id, v.title, v_next_user, v_next_due, v.repeat, 'todo', v_me, v.id, 0
  )
  on conflict (follows) where follows is not null do nothing
  returning id into v_next_id;

  return jsonb_build_object(
    'status', 'done',
    'next_id', v_next_id,
    'next_user', case when v_next_id is null then null else v_next_user end,
    'next_due', case when v_next_id is null then null else v_next_due end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- undo_chore: put a ticked turn back, and take away the turn the tick made
-- ---------------------------------------------------------------------------
-- The next turn is removed only if this tick made it (same transaction, so
-- its created_at is exactly the tick's completed_at) and nobody has ticked
-- it since. Turns ticked before this migration have no link: their next turn
-- is found the way the old Undo button found it, and linked if it has
-- already moved on, so the rota can never fork.
create or replace function public.undo_chore(p_chore_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v public.chores;
  v_next public.chores;
  v_base date;
  v_removed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'chore_not_signed_in';
  end if;

  select * into v from public.chores where id = p_chore_id for update;
  if not found then
    return jsonb_build_object('status', 'missing');
  end if;
  if v.status <> 'done' then
    return jsonb_build_object('status', 'not_done');
  end if;

  update public.chores
     set status = 'todo', completed_at = null, completed_by = null
   where id = v.id;

  if v.repeat <> 'once' then
    select * into v_next from public.chores where follows = v.id for update;
    if found then
      if v_next.status = 'todo' and v_next.created_at = v.completed_at then
        delete from public.chores where id = v_next.id;
        v_removed := true;
      end if;
    else
      v_base := coalesce(v.due_date, (v.completed_at at time zone 'UTC')::date);
      select * into v_next from public.chores
       where house_id = v.house_id
         and title = v.title
         and repeat = v.repeat
         and follows is null
         and id <> v.id
         and due_date = public.chore_next_due(v_base, v.repeat, v_base, false)
       order by created_at desc
       limit 1
       for update;
      if found then
        if v_next.status = 'todo' then
          delete from public.chores where id = v_next.id;
          v_removed := true;
        else
          update public.chores set follows = v.id where id = v_next.id;
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object('status', 'undone', 'removed_next', v_removed);
end;
$$;

-- ---------------------------------------------------------------------------
-- pass_missed_chores: the daily job's step (service role only)
-- ---------------------------------------------------------------------------
-- p_grace: days a turn stays open after its due date, per repeat, e.g.
-- {"weekly":3,"fortnightly":3,"monthly":7}. The rules live in the app
-- (src/lib/choreRota.ts) and are passed in, so they have one home.
-- Left alone: one-off chores, undated chores, a chore already missed
-- p_max_misses times in a row, and a turn more than p_stale_days late.
-- SKIP LOCKED: a turn someone is ticking right now is theirs, not the job's.
create or replace function public.pass_missed_chores(
  p_today date,
  p_grace jsonb,
  p_max_misses int,
  p_stale_days int,
  p_limit int default 5000
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  c public.chores;
  v_passed int := 0;
  v_closed int := 0;
  v_seen int := 0;
begin
  if p_today is null or p_grace is null or jsonb_typeof(p_grace) <> 'object'
     or p_max_misses is null or p_stale_days is null or p_limit is null then
    raise exception 'chore_pass_bad_args';
  end if;

  for c in
    select * from public.chores
     where status = 'todo'
       and repeat <> 'once'
       and due_date is not null
       and missed_in_a_row < p_max_misses
       and due_date >= p_today - p_stale_days
       and due_date + coalesce((p_grace ->> repeat)::int, 3) <= p_today
     order by due_date, id
     limit p_limit
     for update skip locked
  loop
    v_seen := v_seen + 1;
    update public.chores set status = 'missed' where id = c.id;

    -- Already has its next turn (it was ticked, then un-ticked): just close it.
    if exists (select 1 from public.chores where follows = c.id) then
      v_closed := v_closed + 1;
      continue;
    end if;

    insert into public.chores (
      house_id, title, assigned_to, due_date, repeat, status, created_by, follows, missed_in_a_row
    ) values (
      c.house_id, c.title,
      public.chore_next_person(c.house_id, c.assigned_to),
      public.chore_next_due(c.due_date, c.repeat, p_today, true),
      c.repeat, 'todo', c.created_by, c.id, c.missed_in_a_row + 1
    );
    v_passed := v_passed + 1;
  end loop;

  return jsonb_build_object('passed', v_passed, 'closed', v_closed, 'more', v_seen >= p_limit);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may run what (Supabase grants EXECUTE to anon by default, and revoking
-- from PUBLIC alone is not enough)
-- ---------------------------------------------------------------------------
revoke all on function public.chore_next_due(date, text, date, boolean) from public, anon;
grant execute on function public.chore_next_due(date, text, date, boolean) to authenticated, service_role;

revoke all on function public.chore_next_person(uuid, uuid) from public, anon;
grant execute on function public.chore_next_person(uuid, uuid) to authenticated, service_role;

revoke all on function public.complete_chore(uuid) from public, anon;
grant execute on function public.complete_chore(uuid) to authenticated;

revoke all on function public.undo_chore(uuid) from public, anon;
grant execute on function public.undo_chore(uuid) to authenticated;

revoke all on function public.pass_missed_chores(date, jsonb, int, int, int) from public, anon, authenticated;
grant execute on function public.pass_missed_chores(date, jsonb, int, int, int) to service_role;
