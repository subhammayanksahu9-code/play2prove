-- REVIEW ONLY: do not run against production until esports and merchant approval,
-- staging tests, backup and owner deployment approval are complete.
begin;
create table public.p2p_tournament_payments (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null unique references public.registrations(id),
  amount_paise bigint not null check (amount_paise > 0),
  merchant_upi text not null,
  merchant_name text not null,
  status text not null default 'pending' check (status in ('pending','submitted','verified','rejected')),
  utr text unique check (utr is null or utr ~ '^[0-9]{12}$'),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  verified_at timestamptz,
  verified_by uuid,
  bank_credit_reference text unique,
  rejection_reason text,
  check (status = 'pending' or (utr is not null and submitted_at is not null)),
  check (status <> 'verified' or (verified_at is not null and verified_by is not null and bank_credit_reference is not null))
);
alter table public.p2p_tournament_payments enable row level security;
revoke all on public.p2p_tournament_payments from public, anon, authenticated;
grant select, insert, update on public.p2p_tournament_payments to service_role;

-- A trusted server must independently authenticate an authorized reviewer and
-- verify the actual bank credit, amount, merchant and UTR before invoking this.
-- No client/anon/authenticated role is allowed to call it directly.
create function public.p2p_verify_tournament_bank_credit(
  p_payment_id uuid, p_reviewer uuid, p_bank_reference text, p_amount_paise bigint
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  pay public.p2p_tournament_payments%rowtype;
  reg public.registrations%rowtype;
  tourn public.tournaments%rowtype;
begin
  if p_reviewer is null or nullif(trim(p_bank_reference),'') is null then
    raise exception 'Verified bank credit and reviewer required';
  end if;
  select * into pay from public.p2p_tournament_payments where id=p_payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  if pay.status <> 'submitted' or pay.amount_paise <> p_amount_paise or pay.utr is distinct from trim(p_bank_reference) then
    raise exception 'Submitted UTR and credited amount must match';
  end if;
  select * into reg from public.registrations where id=pay.registration_id for update;
  if not found or reg.active is distinct from true or reg.registration_status <> 'pending_payment' or reg.payment_status <> 'pending' or round(reg.registration_fee*100) is distinct from pay.amount_paise::numeric then
    raise exception 'Registration or fee changed; reconcile manually';
  end if;
  select * into tourn from public.tournaments where tournament_id=reg.tournament_id for update;
  if not found or tourn.active is distinct from true or tourn.publish is distinct from true or lower(coalesce(tourn.status,'')) in ('cancelled','canceled','closed','completed') or tourn.match_date is null or tourn.start_time is null or (now() at time zone 'Asia/Kolkata') >= (tourn.match_date + tourn.start_time - interval '15 minutes') then
    raise exception 'Payment window closed; reconcile/refund manually';
  end if;
  update public.p2p_tournament_payments set status='verified', verified_at=now(), verified_by=p_reviewer, bank_credit_reference=trim(p_bank_reference) where id=pay.id;
  update public.registrations set payment_status='paid', registration_status='confirmed' where id=reg.id;
  if reg.team_id is not null then
    update public.team_members set status='confirmed' where team_id=reg.team_id and tournament_id=reg.tournament_id and active=true and status='pending_payment';
  end if;
  return reg.registration_id;
end;
$$;
revoke all on function public.p2p_verify_tournament_bank_credit(uuid,uuid,text,bigint) from public, anon, authenticated;
grant execute on function public.p2p_verify_tournament_bank_credit(uuid,uuid,text,bigint) to service_role;
commit;
