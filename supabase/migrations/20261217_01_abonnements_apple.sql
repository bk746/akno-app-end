-- App Store · abonnements achetés dans l'app iPhone (StoreKit 2, paiement Apple). Le web garde Stripe.
-- Même table subscriptions que Stripe (plan, status, current_period_end, cancel_at_period_end) + origine et identifiants Apple.
-- Les écritures passent par l'API (clé service) : /api/apple-verify et /api/apple-notifications.
alter table public.subscriptions add column if not exists provider text check (provider in ('stripe', 'apple'));
alter table public.subscriptions add column if not exists apple_original_transaction_id text;
alter table public.subscriptions add column if not exists apple_product_id text;
alter table public.subscriptions add column if not exists apple_environment text;
alter table public.subscriptions add column if not exists apple_signed_at timestamptz;

-- Un abonnement App Store (originalTransactionId) n'est rattaché qu'à un seul compte Akno.
create unique index if not exists subscriptions_apple_original_transaction_id_key
  on public.subscriptions (apple_original_transaction_id)
  where apple_original_transaction_id is not null;

create index if not exists subscriptions_provider_status_idx on public.subscriptions (provider, status);

-- Abonnements Stripe existants.
update public.subscriptions set provider = 'stripe' where provider is null and stripe_subscription_id is not null;

-- Notifications serveur App Store V2 déjà traitées (idempotence sur notificationUUID).
create table if not exists public.apple_notifications (
  notification_uuid text primary key,
  notification_type text not null,
  subtype text,
  original_transaction_id text,
  environment text,
  received_at timestamptz not null default now()
);

alter table public.apple_notifications enable row level security;
-- Aucune policy : table réservée à la clé service.
