/**
 * Optional Supabase integration configuration reference.
 * No credentials are fabricated. When SUPABASE_URL, SUPABASE_ANON_KEY, and
 * SUPABASE_SERVICE_ROLE_KEY are provided in server environment variables,
 * the shop owner can migrate from the built-in persistent JSON store to Supabase.
 */

export const SUPABASE_SCHEMA_SQL = `-- Flavor of Waffle Supabase Schema (PostgreSQL + RLS)
create table if not exists public.products (
  id text primary key,
  name text not null,
  category text not null check (category in ('Popsicle', 'Waffle', 'Stick Waffle')),
  price integer not null check (price >= 0),
  description text not null default '',
  image text not null default '',
  available boolean not null default true,
  price_confirmed_by_owner boolean not null default false,
  is_visual_studio_render boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.addons (
  id text primary key,
  name text not null,
  price integer check (price is null or price >= 0),
  available boolean not null default true,
  applies_to_categories text[] not null default array['Popsicle','Waffle','Stick Waffle']
);

create table if not exists public.orders (
  id text primary key,
  customer_name text not null,
  customer_mobile text not null,
  special_instructions text not null default '',
  items jsonb not null,
  subtotal integer not null,
  grand_total integer not null,
  has_unpriced_addons boolean not null default false,
  payment_status text not null default 'Awaiting Payment',
  order_status text not null default 'Awaiting Payment',
  payment_note text,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_settings (
  id integer primary key default 1 check (id = 1),
  shop_name text not null,
  tagline text not null,
  logo_url text not null default '',
  whatsapp_number text not null default '',
  whatsapp_confirmed boolean not null default false,
  address text not null,
  contact_phone text not null,
  contact_email text not null,
  opening_hours text not null,
  upi_note text not null
);

alter table public.products enable row level security;
alter table public.addons enable row level security;
alter table public.orders enable row level security;
alter table public.shop_settings enable row level security;

-- Public read for storefront catalog & settings
create policy "Public read products" on public.products for select using (true);
create policy "Public read addons" on public.addons for select using (true);
create policy "Public read settings" on public.shop_settings for select using (true);
-- Public insert for orders (writes/reads of orders otherwise restricted to service role / admin)
create policy "Public create order" on public.orders for insert with check (payment_status = 'Awaiting Payment');
`;
