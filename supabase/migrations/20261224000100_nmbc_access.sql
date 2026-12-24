create table public.nmbc_access (
  email text primary key check (email = lower(trim(email))),
  code text unique not null check (code ~ '^(STD|TCH|ADM)-[A-Z0-9-]{1,40}$'),
  name text not null check (length(name) between 1 and 80),
  role text not null check (role in ('admin','student','teacher')),
  track text not null default 'AUD' check (track in ('AUD','BACH','MAST')),
  active boolean not null default true,
  uid uuid unique references auth.users(id) on delete restrict,
  created_at timestamptz default now() not null
);
alter table public.nmbc_access enable row level security;
revoke all on table public.nmbc_access from public, anon, authenticated;
grant select,insert,update on table public.nmbc_access to service_role;
