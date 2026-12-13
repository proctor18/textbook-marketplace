create schema auth;
create table auth.users(id uuid primary key);
create schema astra_core;
create table astra_core.workspaces(id uuid primary key, slug text unique not null,display_name text not null,created_at timestamptz not null default now());
create table public.locations(id uuid primary key,name text,city text,region text,created_at timestamptz default now());
create table public.profiles(id uuid primary key,display_name text,location_id uuid,phone text,bio text,created_at timestamptz default now(),updated_at timestamptz default now(),avatar_url text,first_name text,last_name text);
create table public.marketplace_items(id uuid primary key,title text,author text,isbn text,course_code text,location_id uuid,price_cents integer,condition text,description text,seller_name text,seller_email text,status text,image_url text,created_at timestamptz default now(),updated_at timestamptz default now(),user_id uuid);
create table public.conversations(id uuid primary key,item_id uuid,buyer_id uuid,seller_id uuid,created_at timestamptz default now(),updated_at timestamptz default now());
create table public.messages(id uuid primary key,conversation_id uuid,sender_id uuid,body text,read_at timestamptz,created_at timestamptz default now());
insert into auth.users select format('10000000-0000-0000-0000-00000000000%s',s)::uuid from generate_series(1,3) s;
insert into astra_core.workspaces values ('00000000-0000-0000-0000-000000000001','astra-software','Astra Software'),('00000000-0000-0000-0000-000000000002','sample-client','Sample client');
insert into public.locations(id,name,city,region) values ('20000000-0000-0000-0000-000000000001','Campus A','Edmonton','AB');
insert into public.profiles(id,display_name,location_id,phone,bio,first_name,last_name) values ('10000000-0000-0000-0000-000000000001','Seller','20000000-0000-0000-0000-000000000001','555-0100','Example','Example','Seller');
insert into public.marketplace_items(id,title,author,isbn,course_code,location_id,price_cents,condition,description,seller_name,seller_email,status,image_url,user_id)
values ('30000000-0000-0000-0000-000000000001','Calculus','Test Author','9780000000001','MATH 101','20000000-0000-0000-0000-000000000001',2500,'good','First print','Seller','owner@example.invalid','active','https://example.invalid/cover.png','10000000-0000-0000-0000-000000000001'),
('30000000-0000-0000-0000-000000000002','Draft textbook',null,null,null,null,500,'good','Not visible','Seller',null,'archived',null,'10000000-0000-0000-0000-000000000001');
insert into public.conversations(id,item_id,buyer_id,seller_id) values ('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001');
insert into public.messages(id,conversation_id,sender_id,body) values ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','Still available?');
