-- 0065: invite links that last a week, and that the admin can turn off.
--
-- Why: links lasted 10 minutes (0046), counted from the moment they were made,
-- so a housemate who read the message an hour later could not get in. Most new
-- houses never got a second person.
--
-- What stays exactly as 0046 made it: nobody joins without a link, only the
-- house admin can make one, and someone who was removed can't use any link
-- until the admin invites them back.
--
-- What changes:
--   * A link works for 7 days, to the end of the last day (UK time), so
--     "works until 30 Dec" is true all day. Codes are longer to match (64
--     random bits).
--   * One live link per house. Asking again returns the same link with a fresh
--     7 days, so "turn it off" always means the one people were sent.
--   * The admin can turn it off. It also turns itself off whenever someone
--     stops being in the house (removed, left, or account deleted), or the
--     admin cancels inviting someone back. They may still have the link, and
--     could otherwise walk back in, or use it from a second account.
--
-- Run order: this SQL first, then deploy the app. In between, the old app
-- simply shows a very long countdown on new links.
-- Safe to run more than once.

-- --- 1) Make a link, or give the live one a fresh week -----------------------
create or replace function public.create_house_invite(p_house_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_days int := 7;
  -- 23:59:59 in the UK, 7 days from today.
  v_exp  timestamptz := ((now() at time zone 'Europe/London')::date + v_days + time '23:59:59')
                          at time zone 'Europe/London';
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  -- Locks the house row, so two taps at once can't make two links.
  perform 1 from public.houses
    where id = p_house_id and created_by = auth.uid()
    for no key update;
  if not found then
    raise exception 'invite_not_admin'
      using hint = 'Only the house admin can create invite links.';
  end if;

  -- Ended links are kept for a month so the join page can say "ended" rather
  -- than "not found", then they go.
  delete from public.house_invites
   where house_id = p_house_id and expires_at < now() - interval '30 days';

  -- clock_timestamp(), not now(): if the link is being turned off at this very
  -- moment, this waits for that and must then see it as ended.
  update public.house_invites
     set expires_at = v_exp
   where code = (select i.code from public.house_invites i
                  where i.house_id = p_house_id and i.expires_at > now()
                  order by i.expires_at desc, i.code limit 1)
     and expires_at > clock_timestamp()
  returning code into v_code;

  -- 16 hex characters (64 bits) from the strong random source behind
  -- gen_random_uuid(), skipping the few that are fixed in every uuid.
  while v_code is null loop
    v_code := replace(gen_random_uuid()::text, '-', '');
    v_code := substr(v_code, 1, 12) || substr(v_code, 18, 4);
    begin
      insert into public.house_invites (code, house_id, created_by, expires_at)
      values (v_code, p_house_id, auth.uid(), v_exp);
    exception when unique_violation then
      v_code := null; -- vanishingly rare: draw another code
    end;
  end loop;

  return jsonb_build_object('code', v_code, 'expires_at', v_exp,
    'ttl_seconds', extract(epoch from v_exp - now())::int);
end;
$$;

-- --- 2) The live link, for the admin's own screens ---------------------------
-- Null when there isn't one, and for anyone who isn't the admin.
create or replace function public.get_live_house_invite(p_house_id uuid)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object('code', i.code, 'expires_at', i.expires_at,
           'ttl_seconds', extract(epoch from i.expires_at - now())::int)
    from public.house_invites i
    join public.houses h on h.id = i.house_id
   where i.house_id = p_house_id
     and h.created_by = auth.uid()
     and i.expires_at > now()
   order by i.expires_at desc, i.code
   limit 1;
$$;

-- --- 3) Turn it off ----------------------------------------------------------
create or replace function public.turn_off_house_invites(p_house_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if not exists (select 1 from public.houses where id = p_house_id and created_by = auth.uid()) then
    raise exception 'invite_not_admin'
      using hint = 'Only the house admin can turn off invite links.';
  end if;
  update public.house_invites set expires_at = now()
   where house_id = p_house_id and expires_at > now();
end;
$$;

-- --- 4) It turns itself off when someone goes ---------------------------------
create or replace function public.end_house_invites()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.house_invites set expires_at = now()
   where house_id = old.house_id and expires_at > now();
  return null;
end;
$$;

-- Removed, left, or their account was deleted. That last one also covers an
-- admin living alone: nobody would be left to turn the link off.
drop trigger if exists trg_end_invites_on_exit on public.house_members;
create trigger trg_end_invites_on_exit
  after delete on public.house_members
  for each row execute function public.end_house_invites();

-- The admin invited a removed person back, then changed their mind.
drop trigger if exists trg_end_invites_on_uninvite on public.house_departures;
create trigger trg_end_invites_on_uninvite
  after update of reinvited_at on public.house_departures
  for each row
  when (old.reinvited_at is not null and new.reinvited_at is null)
  execute function public.end_house_invites();

-- --- 5) Grants ---------------------------------------------------------------
revoke execute on function public.create_house_invite(uuid) from public, anon;
grant execute on function public.create_house_invite(uuid) to authenticated;
revoke execute on function public.get_live_house_invite(uuid) from public, anon;
grant execute on function public.get_live_house_invite(uuid) to authenticated;
revoke execute on function public.turn_off_house_invites(uuid) from public, anon;
grant execute on function public.turn_off_house_invites(uuid) to authenticated;
revoke execute on function public.end_house_invites() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- One row, all true = it worked.
select
  has_function_privilege('authenticated', 'public.turn_off_house_invites(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.turn_off_house_invites(uuid)', 'execute') as turn_off_ready,
  has_function_privilege('authenticated', 'public.get_live_house_invite(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_live_house_invite(uuid)', 'execute') as live_link_ready,
  (select count(*) from pg_trigger
    where tgname in ('trg_end_invites_on_exit', 'trg_end_invites_on_uninvite')) = 2 as goes_off_when_someone_leaves;
