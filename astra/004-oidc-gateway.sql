-- Supabase Edge has the project connection already; operations drop to a no-login role.
-- Keep the same per-market binding and RLS when Edge assumes the role in one transaction.
alter role astra_textbook_live nologin password null;
grant astra_textbook_live to postgres with inherit false, set true;
create or replace function astra_marketplace.bound_market()
returns uuid language sql stable security definer set search_path='' as $$
  select market_id from astra_marketplace.market_roles
   where role_name=case when session_user='postgres'
     then nullif(current_setting('role',true),'none')::name
     else session_user end
$$;
