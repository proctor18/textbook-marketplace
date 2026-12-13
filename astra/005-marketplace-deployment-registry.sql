-- Provision each new market with a narrow NOLOGIN role and registered Vercel project,
-- rather than changing gateway code or sharing a database password with the app.
create table astra_marketplace.deployment_registry(
  project_id text primary key check(project_id ~ '^prj_[A-Za-z0-9]+$'),
  project_name text not null check(project_name ~ '^[a-z0-9][a-z0-9-]{0,99}$'),
  role_name name not null references astra_marketplace.market_roles(role_name),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  check(role_name::text ~ '^astra_[a-z0-9_]{1,57}$')
);
alter table astra_marketplace.deployment_registry enable row level security;
revoke all on astra_marketplace.deployment_registry from public,anon,authenticated;
insert into astra_marketplace.deployment_registry(project_id,project_name,role_name)
values ('prj_Aon6x0VaPcpziVpJDVrNkZsAdlj9','textbook-marketplace','astra_textbook_live');
