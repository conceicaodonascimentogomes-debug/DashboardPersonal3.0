-- Enforce Starter limits at the database boundary.
-- Existing rows are grandfathered: reductions/edits remain possible; only additions
-- that increase usage beyond the limit are rejected. Paid/complimentary users are exempt.

create or replace function public.enforce_starter_user_data_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb;
  v_old jsonb := '{}'::jsonb;
  v_month text;
  v_new_tx integer := 0;
  v_old_tx integer := 0;
  v_new_cards integer := 0;
  v_old_cards integer := 0;
  v_new_goals integer := 0;
  v_old_goals integer := 0;
  v_new_debts integer := 0;
  v_old_debts integer := 0;
  v_paid boolean := false;
begin
  if new.data is null then
    raise exception using errcode = '22023', message = 'invalid_user_data';
  end if;

  v_new := new.data::jsonb;
  if jsonb_typeof(v_new) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_user_data';
  end if;

  if tg_op = 'UPDATE' then
    v_old := coalesce(old.data::jsonb, '{}'::jsonb);
  end if;

  select
    exists (select 1 from public.billing_free_access f where f.user_id = new.user_id)
    or exists (
      select 1 from public.billing_orders b
      where b.user_id = new.user_id
        and b.status = 'active'
        and b.current_period_end > pg_catalog.now()
    )
  into v_paid;

  if v_paid then return new; end if;

  v_month := pg_catalog.to_char(
    pg_catalog.now() at time zone 'America/Sao_Paulo', 'YYYY-MM'
  );

  select count(*)::integer into v_new_tx
  from pg_catalog.jsonb_array_elements(
    case when pg_catalog.jsonb_typeof(v_new->'tx') = 'array'
      then v_new->'tx' else '[]'::jsonb end
  ) as t(value)
  where pg_catalog.left(coalesce(t.value->>'date', ''), 7) = v_month;

  if tg_op = 'UPDATE' then
    select count(*)::integer into v_old_tx
    from pg_catalog.jsonb_array_elements(
      case when pg_catalog.jsonb_typeof(v_old->'tx') = 'array'
        then v_old->'tx' else '[]'::jsonb end
    ) as t(value)
    where pg_catalog.left(coalesce(t.value->>'date', ''), 7) = v_month;
  end if;

  v_new_cards := case when pg_catalog.jsonb_typeof(v_new->'cards') = 'array'
    then pg_catalog.jsonb_array_length(v_new->'cards') else 0 end;
  v_new_goals := case when pg_catalog.jsonb_typeof(v_new->'goals') = 'array'
    then pg_catalog.jsonb_array_length(v_new->'goals') else 0 end;
  v_new_debts := case when pg_catalog.jsonb_typeof(v_new->'debts') = 'array'
    then pg_catalog.jsonb_array_length(v_new->'debts') else 0 end;

  if tg_op = 'UPDATE' then
    v_old_cards := case when pg_catalog.jsonb_typeof(v_old->'cards') = 'array'
      then pg_catalog.jsonb_array_length(v_old->'cards') else 0 end;
    v_old_goals := case when pg_catalog.jsonb_typeof(v_old->'goals') = 'array'
      then pg_catalog.jsonb_array_length(v_old->'goals') else 0 end;
    v_old_debts := case when pg_catalog.jsonb_typeof(v_old->'debts') = 'array'
      then pg_catalog.jsonb_array_length(v_old->'debts') else 0 end;
  end if;

  if v_new_tx > 100 and v_new_tx > v_old_tx then
    raise exception using errcode = 'P0001',
      message = 'starter_limit_transactions_monthly',
      detail = 'O plano Starter permite até 100 lançamentos por mês.';
  end if;
  if v_new_cards > 1 and v_new_cards > v_old_cards then
    raise exception using errcode = 'P0001',
      message = 'starter_limit_cards',
      detail = 'O plano Starter permite até 1 cartão.';
  end if;
  if v_new_goals > 3 and v_new_goals > v_old_goals then
    raise exception using errcode = 'P0001',
      message = 'starter_limit_goals',
      detail = 'O plano Starter permite até 3 metas financeiras.';
  end if;
  if v_new_debts > 5 and v_new_debts > v_old_debts then
    raise exception using errcode = 'P0001',
      message = 'starter_limit_debts',
      detail = 'O plano Starter permite até 5 dívidas.';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_starter_user_data_limits() from public, anon, authenticated;

drop trigger if exists enforce_starter_user_data_limits on public.user_data;
create trigger enforce_starter_user_data_limits
before insert or update of data on public.user_data
for each row execute function public.enforce_starter_user_data_limits();

create or replace function public.enforce_starter_financial_account_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paid boolean := false;
  v_existing integer := 0;
begin
  if not new.active then return new; end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.user_id::text, 0)
  );

  select
    exists (select 1 from public.billing_free_access f where f.user_id = new.user_id)
    or exists (
      select 1 from public.billing_orders b
      where b.user_id = new.user_id
        and b.status = 'active'
        and b.current_period_end > pg_catalog.now()
    )
  into v_paid;

  if v_paid then return new; end if;

  select count(*)::integer into v_existing
  from public.financial_accounts a
  where a.user_id = new.user_id
    and a.active = true
    and a.id <> new.id;

  if v_existing >= 1 then
    raise exception using errcode = 'P0001',
      message = 'starter_limit_accounts',
      detail = 'O plano Starter permite até 1 conta financeira ativa.';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_starter_financial_account_limit() from public, anon, authenticated;

drop trigger if exists enforce_starter_financial_account_limit on public.financial_accounts;
create trigger enforce_starter_financial_account_limit
before insert or update of active, user_id on public.financial_accounts
for each row execute function public.enforce_starter_financial_account_limit();
