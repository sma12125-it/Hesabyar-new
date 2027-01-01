-- Fix ambiguous column reference "email" in public.claim_shared_invites()
-- Safe to run multiple times in Supabase SQL Editor.

create or replace function public.claim_shared_invites()
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
  v_email text;
  claimed integer;
begin
  if uid is null then
    return 0;
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = uid;
  if v_email is null then
    return 0;
  end if;
  insert into public.shared_members (ledger_id, user_id, email, role)
  select i.ledger_id, uid, v_email, 'member'
  from public.shared_invites i
  where lower(i.email) = v_email
  on conflict (ledger_id, user_id) do nothing;
  get diagnostics claimed = row_count;
  delete from public.shared_invites i where lower(i.email) = v_email;
  return claimed;
end;
$$;

revoke all on function public.claim_shared_invites() from public, anon;
grant execute on function public.claim_shared_invites() to authenticated;
