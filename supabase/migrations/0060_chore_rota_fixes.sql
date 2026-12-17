-- 0060: review fixes for the chore rota (0059). Run AFTER 0059.
--
-- 0059 is already run, so its fixes come here. Replaces four of its
-- functions and adds two guards. Nothing live calls these functions yet.
-- 1. A turn's next turn must be in the same house. Before this, someone in
--    another house who knew a chore's id could claim its one "next turn"
--    link with a chore of their own, and that chore's rota would stop.
-- 2. A turn the rota has passed on ('missed') can only come back through
--    complete_chore. An app page left open from before the update could
--    otherwise tick it the old way and start a second rota beside the first.
-- 3. undo_chore: if the rota has already moved on past a turn (its next turn
--    was ticked, or made by the daily job), un-ticking it puts it back as
--    'missed', not as a live turn beside the real one. Its next turn is only
--    removed if nothing has followed it since.
-- 4. pass_missed_chores: a turn gets its full grace days from when it was
--    created, so a turn created already late (by the old app, or added with
--    a past date) isn't passed on the moment the job first sees it. One bad
--    turn no longer stops the job for every house: each turn is its own
--    step, and failures are counted and reported.
-- 5. chore_next_due: comment corrected (the body is unchanged).
--
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- 1. A turn's next turn is always in the same house
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER so it sees the followed turn whatever the caller's houses
-- are; it only ever answers yes or no.
create or replace function public.chores_follows_same_house()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.follows is not null and not exists (
    select 1 from public.chores where id = new.follows and house_id = new.house_id
  ) then
    raise exception 'chore_follows_other_house';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_chores_follows_same_house on public.chores;
create trigger trg_chores_follows_same_house
  before insert or update of follows, house_id on public.chores
  for each row execute function public.chores_follows_same_house();

-- ---------------------------------------------------------------------------
-- 2. A passed-on turn only comes back through complete_chore
-- ---------------------------------------------------------------------------
-- complete_chore sets the transaction-local flag housesync.chore_rota; a
-- plain update from the app (or an app page that is out of date) can't.
create or replace function public.chores_keep_missed()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status = 'missed' and new.status is distinct from 'missed'
     and coalesce(current_setting('housesync.chore_rota', true), '') <> 'on' then
    raise exception 'chore_turn_moved_on'
      using hint = 'This turn has already passed to the next person. Refresh the Chores page.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_chores_keep_missed on public.chores;
create trigger trg_chores_keep_missed
  before update of status on public.chores
  for each row execute function public.chores_keep_missed();

revoke all on function public.chores_follows_same_house() from public, anon, authenticated;
revoke all on function public.chores_keep_missed() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- chore_next_due (comment corrected, body unchanged)
-- ---------------------------------------------------------------------------
-- Steps whole periods from p_from until the date is after p_today (or on it,
-- when p_today_counts). Always at least one step. Within one call months are
-- counted from p_from, so a catch-up over several months keeps its day; each
-- new turn then starts from its own date, so a turn on the 29th to 31st
-- settles on the shorter month's last day, as before.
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
-- complete_chore: as 0059, and allowed to credit a passed-on turn (guard 2)
-- ---------------------------------------------------------------------------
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

  -- The one place a passed-on ('missed') turn may be ticked (guard 2).
  perform set_config('housesync.chore_rota', 'on', true);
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
-- undo_chore: never leaves two live turns (fix 3)
-- ---------------------------------------------------------------------------
-- The next turn is removed only if this tick made it (same transaction, so
-- its created_at is exactly the tick's completed_at), nobody has ticked it,
-- and nothing follows it. Otherwise it stays, the rota has moved on, and
-- this turn goes back to 'missed' rather than becoming a second live turn.
-- Turns ticked before 0059 have no link: their next turn is found the way
-- the old Undo button found it.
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
  v_moved_on boolean := false;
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

  if v.repeat <> 'once' then
    select * into v_next from public.chores where follows = v.id for update;
    if found then
      if v_next.status = 'todo' and v_next.created_at = v.completed_at
         and not exists (select 1 from public.chores where follows = v_next.id) then
        delete from public.chores where id = v_next.id;
        v_removed := true;
      else
        v_moved_on := true;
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
        if v_next.status = 'todo' and not exists (select 1 from public.chores where follows = v_next.id) then
          delete from public.chores where id = v_next.id;
          v_removed := true;
        else
          update public.chores set follows = v.id where id = v_next.id;
          v_moved_on := true;
        end if;
      end if;
    end if;
  end if;

  update public.chores
     set status = case when v_moved_on then 'missed' else 'todo' end,
         completed_at = null,
         completed_by = null
   where id = v.id;

  return jsonb_build_object('status', 'undone', 'removed_next', v_removed, 'moved_on', v_moved_on);
end;
$$;

-- ---------------------------------------------------------------------------
-- pass_missed_chores: grace counted from creation, one turn at a time (fix 4)
-- ---------------------------------------------------------------------------
-- Same arguments and reply as 0059, plus 'failed' and 'first_error' in the
-- reply. A turn's grace days start from its due date, or from the day it was
-- created if that was later.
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
  v_failed int := 0;
  v_seen int := 0;
  v_first_error text;
  v_rows int;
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
       and greatest(due_date, (created_at at time zone 'UTC')::date)
           + coalesce((p_grace ->> repeat)::int, 3) <= p_today
     order by due_date, id
     limit p_limit
     for update skip locked
  loop
    v_seen := v_seen + 1;
    begin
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
      )
      on conflict (follows) where follows is not null do nothing;
      get diagnostics v_rows = row_count;
      if v_rows = 1 then
        v_passed := v_passed + 1;
      else
        v_closed := v_closed + 1;
      end if;
    exception when others then
      -- This turn is left exactly as it was; tomorrow's run tries again.
      v_failed := v_failed + 1;
      v_first_error := coalesce(v_first_error, sqlerrm);
    end;
  end loop;

  return jsonb_build_object(
    'passed', v_passed,
    'closed', v_closed,
    'failed', v_failed,
    'first_error', v_first_error,
    'more', v_seen >= p_limit
  );
end;
$$;

-- Same grants as 0059 (create or replace keeps them; repeated so this file
-- stands on its own).
revoke all on function public.chore_next_due(date, text, date, boolean) from public, anon;
grant execute on function public.chore_next_due(date, text, date, boolean) to authenticated, service_role;

revoke all on function public.complete_chore(uuid) from public, anon;
grant execute on function public.complete_chore(uuid) to authenticated;

revoke all on function public.undo_chore(uuid) from public, anon;
grant execute on function public.undo_chore(uuid) to authenticated;

revoke all on function public.pass_missed_chores(date, jsonb, int, int, int) from public, anon, authenticated;
grant execute on function public.pass_missed_chores(date, jsonb, int, int, int) to service_role;
