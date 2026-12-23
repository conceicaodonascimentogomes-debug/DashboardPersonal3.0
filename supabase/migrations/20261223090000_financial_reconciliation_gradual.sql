-- Monera Financy: camada aditiva de conciliação financeira.
-- Mantém user_data.data (JSON legado) intacto. Nenhum lançamento é migrado ou alterado.
-- CPF/CNPJ em texto puro NÃO é armazenado nesta camada.

create table public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  institution text,
  account_type text not null default 'other'
    check (account_type in ('checking','savings','payment','cash','wallet','other')),
  ownership_confirmed boolean not null default false,
  ownership_method text not null default 'unknown'
    check (ownership_method in ('unknown','user_confirmation','verified_document_match')),
  active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.financial_transfer_pairs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  outgoing_transaction_id text not null check (length(btrim(outgoing_transaction_id)) > 0),
  incoming_transaction_id text not null check (length(btrim(incoming_transaction_id)) > 0),
  status text not null default 'suggested'
    check (status in ('suggested','confirmed','rejected','reversed')),
  score numeric(5,2) not null default 0 check (score >= 0 and score <= 100),
  match_method text not null default 'heuristic',
  evidence jsonb not null default '{}'::jsonb,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (outgoing_transaction_id <> incoming_transaction_id),
  unique (user_id, id),
  unique (user_id, outgoing_transaction_id, incoming_transaction_id)
);

create table public.financial_transaction_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_id text not null check (length(btrim(transaction_id)) > 0),
  account_id uuid,
  source text not null default 'manual'
    check (source in ('manual','ofx','csv','open_finance','other')),
  external_transaction_id text,
  idempotency_key text,
  duplicate_status text not null default 'normal'
    check (duplicate_status in ('normal','review','confirmed_duplicate')),
  duplicate_of_transaction_id text,
  transfer_pair_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, transaction_id),
  foreign key (user_id, account_id)
    references public.financial_accounts(user_id, id) on delete restrict,
  foreign key (user_id, transfer_pair_id)
    references public.financial_transfer_pairs(user_id, id) on delete set null (transfer_pair_id),
  check (
    (duplicate_status = 'confirmed_duplicate' and duplicate_of_transaction_id is not null)
    or duplicate_status <> 'confirmed_duplicate'
  ),
  check (duplicate_of_transaction_id is null or duplicate_of_transaction_id <> transaction_id)
);

create table public.financial_reconciliation_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null
    check (entity_type in ('account','transaction_link','transfer_pair')),
  entity_id text not null,
  action text not null
    check (action in ('created','suggested','confirmed','rejected','reversed','updated')),
  before_state jsonb,
  after_state jsonb,
  metadata jsonb not null default '{}'::jsonb,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index financial_accounts_user_active_idx
  on public.financial_accounts(user_id, active);
create index financial_transfer_pairs_user_status_idx
  on public.financial_transfer_pairs(user_id, status, created_at desc);
create index financial_transfer_pairs_outgoing_idx
  on public.financial_transfer_pairs(user_id, outgoing_transaction_id);
create index financial_transfer_pairs_incoming_idx
  on public.financial_transfer_pairs(user_id, incoming_transaction_id);
create unique index financial_transfer_pairs_one_active_outgoing
  on public.financial_transfer_pairs(user_id, outgoing_transaction_id)
  where status in ('suggested','confirmed');
create unique index financial_transfer_pairs_one_active_incoming
  on public.financial_transfer_pairs(user_id, incoming_transaction_id)
  where status in ('suggested','confirmed');
create index financial_transaction_links_account_idx
  on public.financial_transaction_links(user_id, account_id);
create index financial_transaction_links_duplicate_review_idx
  on public.financial_transaction_links(user_id, duplicate_status)
  where duplicate_status <> 'normal';
create index financial_transaction_links_transfer_pair_idx
  on public.financial_transaction_links(user_id, transfer_pair_id)
  where transfer_pair_id is not null;
create unique index financial_transaction_links_idempotency_account_uq
  on public.financial_transaction_links(user_id, account_id, source, idempotency_key)
  where account_id is not null and idempotency_key is not null;
create unique index financial_transaction_links_idempotency_unassigned_uq
  on public.financial_transaction_links(user_id, source, idempotency_key)
  where account_id is null and idempotency_key is not null;
create index financial_reconciliation_audit_entity_idx
  on public.financial_reconciliation_audit(user_id, entity_type, entity_id, created_at desc);

alter table public.financial_accounts enable row level security;
alter table public.financial_transfer_pairs enable row level security;
alter table public.financial_transaction_links enable row level security;
alter table public.financial_reconciliation_audit enable row level security;

create policy "Users manage their financial accounts"
  on public.financial_accounts for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their transfer pairs"
  on public.financial_transfer_pairs for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users manage their transaction links"
  on public.financial_transaction_links for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users read their reconciliation audit"
  on public.financial_reconciliation_audit for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users append their reconciliation audit"
  on public.financial_reconciliation_audit for insert to authenticated
  with check ((select auth.uid()) = user_id and (select auth.uid()) = actor_user_id);

revoke all on
  public.financial_accounts,
  public.financial_transfer_pairs,
  public.financial_transaction_links,
  public.financial_reconciliation_audit
from anon, authenticated;

grant select, insert, update, delete on
  public.financial_accounts,
  public.financial_transfer_pairs,
  public.financial_transaction_links
to authenticated;
grant select, insert on public.financial_reconciliation_audit to authenticated;
revoke all on
  public.financial_accounts,
  public.financial_transfer_pairs,
  public.financial_transaction_links,
  public.financial_reconciliation_audit
from anon;

comment on table public.financial_accounts is
  'Contas financeiras do usuário; ownership_confirmed é uma declaração explícita, não uma verificação bancária.';
comment on table public.financial_transfer_pairs is
  'Pares candidatos/confirmados de transferências entre contas próprias; a confirmação deve ser auditada.';
comment on table public.financial_transaction_links is
  'Metadados relacionais opcionais para transações legadas em user_data.data; transaction_id é o id textual do JSON.';
comment on table public.financial_reconciliation_audit is
  'Trilha append-only de decisões de conciliação; reversões são novos eventos, não exclusões.';
