-- Shared AstraOS marketplace schema. Install after astra_core.
create schema astra_marketplace;
revoke all on schema astra_marketplace from public;
create role astra_market_runtime nologin nobypassrls;
grant usage on schema astra_marketplace to astra_market_runtime;
create table astra_marketplace.markets(id uuid primary key default gen_random_uuid(), workspace_id uuid not null references astra_core.workspaces, slug text not null, name text not null, unique(workspace_id,slug));
create table astra_marketplace.market_roles(role_name name primary key, market_id uuid not null references astra_marketplace.markets);
create function astra_marketplace.bound_market() returns uuid language sql stable security definer set search_path='' as $$ select market_id from astra_marketplace.market_roles where role_name=session_user $$;
revoke all on function astra_marketplace.bound_market() from public;
grant execute on function astra_marketplace.bound_market() to astra_market_runtime;
create function astra_marketplace.actor() returns uuid language sql stable security invoker set search_path='' as $$select nullif(current_setting('astra.market_actor',true),'')::uuid$$;
revoke all on function astra_marketplace.actor() from public;
grant execute on function astra_marketplace.actor() to astra_market_runtime;
create table astra_marketplace.locations(market_id uuid not null default astra_marketplace.bound_market() references astra_marketplace.markets,id uuid not null default gen_random_uuid(),name text not null,city text,region text, created_at timestamptz not null default now(),primary key(market_id,id),unique(market_id,name));
create table astra_marketplace.profiles(market_id uuid not null default astra_marketplace.bound_market() references astra_marketplace.markets, user_id uuid not null references auth.users(id) on delete cascade, display_name text not null, location_id uuid, phone text, bio text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), avatar_url text, first_name text, last_name text, primary key(market_id,user_id), foreign key(market_id,location_id) references astra_marketplace.locations on delete set null(location_id));
create table astra_marketplace.listings(market_id uuid not null default astra_marketplace.bound_market() references astra_marketplace.markets,id uuid not null default gen_random_uuid(),title text not null,location_id uuid,price_cents integer not null check(price_cents>=0), condition text not null check(condition in ('new','like_new','good','fair','worn')),description text,seller_name text,seller_email text,status text not null default 'active' check(status in ('active','pending','sold','archived')), legacy_image_url text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(), seller_id uuid not null references auth.users(id) on delete cascade, details jsonb not null default '{}',primary key(market_id,id),foreign key(market_id,location_id) references astra_marketplace.locations on delete set null(location_id));
create index marketplace_browse on astra_marketplace.listings(market_id,status,location_id,created_at desc);
create table astra_marketplace.cover_objects(market_id uuid not null default astra_marketplace.bound_market(),listing_id uuid not null,object_key text not null,primary key(market_id,listing_id),foreign key(market_id,listing_id) references astra_marketplace.listings on delete cascade,check(split_part(object_key,'/',1)=market_id::text));
create table astra_marketplace.conversations(market_id uuid not null default astra_marketplace.bound_market() references astra_marketplace.markets,id uuid not null default gen_random_uuid(),item_id uuid,buyer_id uuid not null references auth.users(id) on delete cascade,seller_id uuid not null references auth.users(id) on delete cascade,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),primary key(market_id,id),foreign key(market_id,item_id) references astra_marketplace.listings on delete set null(item_id),check(buyer_id<>seller_id),unique(market_id,item_id,buyer_id,seller_id));
create table astra_marketplace.messages(market_id uuid not null default astra_marketplace.bound_market(),id uuid not null default gen_random_uuid(),conversation_id uuid not null,sender_id uuid not null references auth.users(id) on delete cascade,body text not null check(length(trim(body)) between 1 and 2000),read_at timestamptz,created_at timestamptz not null default now(),primary key(market_id,id),foreign key(market_id,conversation_id) references astra_marketplace.conversations on delete cascade);
create index marketplace_conversation_messages on astra_marketplace.messages(market_id,conversation_id,created_at);
alter table astra_marketplace.locations enable row level security;
alter table astra_marketplace.profiles enable row level security;
alter table astra_marketplace.listings enable row level security;
alter table astra_marketplace.cover_objects enable row level security;
alter table astra_marketplace.conversations enable row level security;
alter table astra_marketplace.messages enable row level security;
grant select on astra_marketplace.locations to astra_market_runtime;
grant select,insert on astra_marketplace.profiles to astra_market_runtime;
grant update(display_name,location_id,phone,bio,avatar_url,first_name,last_name,updated_at) on astra_marketplace.profiles to astra_market_runtime;
grant select(market_id,id,title,location_id,price_cents,condition,description,seller_name,status,legacy_image_url,created_at,updated_at,seller_id,details),insert,delete on astra_marketplace.listings to astra_market_runtime;
grant update(title,location_id,price_cents,condition,description,seller_name,status,legacy_image_url,updated_at,details) on astra_marketplace.listings to astra_market_runtime;
grant select,insert,delete on astra_marketplace.cover_objects to astra_market_runtime;
grant select,insert on astra_marketplace.conversations,astra_marketplace.messages to astra_market_runtime;
grant update(read_at) on astra_marketplace.messages to astra_market_runtime;
create policy l_read on astra_marketplace.locations for select to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()));
create policy p_own on astra_marketplace.profiles for all to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and user_id=(select astra_marketplace.actor())) with check(market_id=(select astra_marketplace.bound_market()) and user_id=(select astra_marketplace.actor()));
create policy listing_read on astra_marketplace.listings for select to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and (status='active' or seller_id=(select astra_marketplace.actor())));
create policy listing_create on astra_marketplace.listings for insert to astra_market_runtime with check(market_id=(select astra_marketplace.bound_market()) and seller_id=(select astra_marketplace.actor()));
create policy listing_update on astra_marketplace.listings for update to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and seller_id=(select astra_marketplace.actor())) with check(market_id=(select astra_marketplace.bound_market()) and seller_id=(select astra_marketplace.actor()));
create policy cover_read on astra_marketplace.cover_objects for select to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and exists(select 1 from astra_marketplace.listings l where l.market_id=cover_objects.market_id and l.id=listing_id));
create policy cover_upload on astra_marketplace.cover_objects for insert to astra_market_runtime with check(market_id=(select astra_marketplace.bound_market()) and exists(select 1 from astra_marketplace.listings l where l.market_id=cover_objects.market_id and l.id=listing_id and l.seller_id=(select astra_marketplace.actor())));
create policy cover_delete on astra_marketplace.cover_objects for delete to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and exists(select 1 from astra_marketplace.listings l where l.market_id=cover_objects.market_id and l.id=listing_id and l.seller_id=(select astra_marketplace.actor())));
create policy thread_read on astra_marketplace.conversations for select to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and (select astra_marketplace.actor()) in (buyer_id,seller_id));
create policy thread_create on astra_marketplace.conversations for insert to astra_market_runtime with check(market_id=(select astra_marketplace.bound_market()) and buyer_id=(select astra_marketplace.actor()) and exists(select 1 from astra_marketplace.listings l where l.market_id=conversations.market_id and l.id=item_id and l.seller_id=conversations.seller_id and l.status='active'));
create policy message_read on astra_marketplace.messages for select to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and exists(select 1 from astra_marketplace.conversations c where c.market_id=messages.market_id and c.id=conversation_id));
create policy message_send on astra_marketplace.messages for insert to astra_market_runtime with check(market_id=(select astra_marketplace.bound_market()) and sender_id=(select astra_marketplace.actor()) and read_at is null and exists(select 1 from astra_marketplace.conversations c where c.market_id=messages.market_id and c.id=conversation_id));
create policy message_mark_read on astra_marketplace.messages for update to astra_market_runtime using(market_id=(select astra_marketplace.bound_market()) and sender_id<>(select astra_marketplace.actor()) and exists(select 1 from astra_marketplace.conversations c where c.market_id=messages.market_id and c.id=conversation_id)) with check(market_id=(select astra_marketplace.bound_market()) and sender_id<>(select astra_marketplace.actor()) and exists(select 1 from astra_marketplace.conversations c where c.market_id=messages.market_id and c.id=conversation_id));
-- Stable conversation ordering, including legacy inboxes after cutover.
create function astra_marketplace.touch_thread() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update astra_marketplace.conversations
     set updated_at=greatest(updated_at,new.created_at)
   where market_id=new.market_id and id=new.conversation_id;
  return new;
end;
$$;
revoke all on function astra_marketplace.touch_thread() from public;
create trigger message_touches_thread after insert on astra_marketplace.messages
  for each row execute function astra_marketplace.touch_thread();
-- Do not return contact phone, bio, or other private profile fields to chat partners.
create function astra_marketplace.conversation_display_names()
returns table(user_id uuid,display_name text,avatar_url text)
language sql stable security definer set search_path='' as $$
  select p.user_id,p.display_name,p.avatar_url
    from astra_marketplace.profiles p
   where p.market_id=astra_marketplace.bound_market()
     and (p.user_id=astra_marketplace.actor() or exists(
     select 1 from astra_marketplace.conversations c
      where c.market_id=p.market_id
        and astra_marketplace.actor() in (c.buyer_id,c.seller_id)
        and p.user_id in (c.buyer_id,c.seller_id)))
$$;
revoke all on function astra_marketplace.conversation_display_names() from public;
grant execute on function astra_marketplace.conversation_display_names() to astra_market_runtime;
create policy listing_delete on astra_marketplace.listings for delete to astra_market_runtime
using(market_id=(select astra_marketplace.bound_market()) and seller_id=(select astra_marketplace.actor()));
