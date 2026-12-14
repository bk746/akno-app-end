-- AD-104 : notifications natives iOS (APNs). Un jeton d'appareil par iPhone, rattaché au compte connecté.
-- Les écritures passent par l'API (clé service) : un jeton déjà utilisé par un autre compte y est réattribué.
create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null default 'ios' check (platform in ('ios', 'android')),
  env text not null default 'production' check (env in ('sandbox', 'production')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists device_tokens_user_id_idx on public.device_tokens (user_id);

alter table public.device_tokens enable row level security;

drop policy if exists device_tokens_select_own on public.device_tokens;
create policy device_tokens_select_own on public.device_tokens
  for select to authenticated using (user_id = auth.uid());

-- Aucune écriture directe depuis l'app : tout passe par /api/notify (service role).
revoke all on table public.device_tokens from anon;
revoke insert, update, delete, truncate, trigger, references on table public.device_tokens from authenticated;
