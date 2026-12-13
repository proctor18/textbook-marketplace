-- Hosted-only media and signup integration. No public Storage buckets or open Auth signup.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('astra-market-media','astra-market-media',false,5242880, array['image/jpeg','image/png','image/webp','image/gif','image/avif']);
create table astra_marketplace.upload_leases (
  market_id uuid not null references astra_marketplace.markets,
  user_id uuid not null references auth.users,
  object_key text primary key, expires_at timestamptz not null
);
alter table astra_marketplace.upload_leases enable row level security;
create function astra_marketplace.lease_upload(object_key text) returns boolean
language plpgsql security definer set search_path='' as $$
declare market uuid:=astra_marketplace.bound_market(); actor_id uuid:=astra_marketplace.actor();
begin
  if market is null or actor_id is null or
    object_key !~ ('^'||market::text||'/'||actor_id::text||'/(covers|avatars)/[0-9a-f-]{36}[.](jpg|png|webp|gif|avif)$')
  then return false; end if;
  delete from astra_marketplace.upload_leases u where u.market_id=market and u.user_id=actor_id and u.expires_at<now();
  insert into astra_marketplace.upload_leases values(market,actor_id,object_key,now()+interval '5 minutes');
  return true;
end;
$$;
revoke all on function astra_marketplace.lease_upload(text) from public;
grant execute on function astra_marketplace.lease_upload(text) to astra_market_runtime;
create function astra_marketplace.may_upload(path text) returns boolean
language sql stable security definer set search_path='' as $$
  select split_part(path,'/',2)=(select auth.uid())::text
     and split_part(path,'/',3) in ('covers','avatars')
     and split_part(path,'/',4) ~ '^[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$'
     and array_length(string_to_array(path,'/'),1)=4
     and exists (select 1 from astra_marketplace.upload_leases u where u.object_key=path and u.user_id=(select auth.uid()) and u.expires_at>now())
$$;
create function astra_marketplace.may_read_photo(path text) returns boolean
language sql stable security definer set search_path='' as $$
  select case split_part(path,'/',3)
    when 'covers' then exists(select 1 from astra_marketplace.listings l
      where l.market_id::text=split_part(path,'/',1) and l.seller_id::text=split_part(path,'/',2)
        and l.legacy_image_url='/api/marketplace/image/'||path
        and (l.status='active' or l.seller_id=(select auth.uid())))
    when 'avatars' then exists(select 1 from astra_marketplace.profiles p
      where p.market_id::text=split_part(path,'/',1) and p.user_id::text=split_part(path,'/',2)
        and p.avatar_url='/api/marketplace/image/'||path
        and (p.user_id=(select auth.uid()) or exists (select 1 from astra_marketplace.conversations c
          where c.market_id=p.market_id and p.user_id in(c.buyer_id,c.seller_id) and (select auth.uid()) in(c.buyer_id,c.seller_id))))
    else false end
$$;
revoke all on function astra_marketplace.may_upload(text),astra_marketplace.may_read_photo(text) from public;
grant execute on function astra_marketplace.may_upload(text) to authenticated;
grant execute on function astra_marketplace.may_read_photo(text) to anon,authenticated;
create policy astra_market_media_upload on storage.objects for insert to authenticated with check
 (bucket_id='astra-market-media' and astra_marketplace.may_upload(name));
create policy astra_market_media_read on storage.objects for select to anon,authenticated using
 (bucket_id='astra-market-media' and astra_marketplace.may_read_photo(name));
create table astra_marketplace.enrollments(market_id uuid not null references astra_marketplace.markets,email text not null,
 token uuid not null unique,issued_at timestamptz not null, primary key(market_id,email));
alter table astra_marketplace.enrollments enable row level security;
create function astra_marketplace.issue_enrollment(email_address text) returns uuid
language plpgsql security definer set search_path='' as $$
declare market uuid:=astra_marketplace.bound_market(); new_token uuid;
begin
  if market is null or length(email_address)>254 or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then return null; end if;
  insert into astra_marketplace.enrollments as e values(market,lower(btrim(email_address)),gen_random_uuid(),now())
    on conflict (market_id,email) do update set token=excluded.token,issued_at=excluded.issued_at
    where e.issued_at < now()-interval '45 seconds'
    returning token into new_token;
  return new_token;
end;
$$;
revoke all on function astra_marketplace.issue_enrollment(text) from public;
grant execute on function astra_marketplace.issue_enrollment(text) to astra_market_runtime;
-- Preserve both existing commerce clauses. The only new authorizer is a short,
-- single-use token issued by a bound server role for this very email.
create or replace function astra_private.require_email_invitation() returns trigger
language plpgsql security definer set search_path='' as $$
declare enrollment text := new.raw_user_meta_data->>'astra_market_enrollment';
begin
  if new.raw_user_meta_data is not null then
    new.raw_user_meta_data:=new.raw_user_meta_data-'astra_market_enrollment';
  end if;
  if new.email is not null and (exists (
    select from astra_private.email_grants g
    where g.email=lower(btrim(new.email)) and g.provisioned_user_id is null
  ) or exists (
    select from astra_private.storefront_signup_approvals g
    where g.email=lower(btrim(new.email)) and g.expires_at>now()
  )) then return new; end if;
  if new.email is not null and enrollment ~ '^[a-f0-9-]{36}$' then
    delete from astra_marketplace.enrollments e
      where e.email=lower(btrim(new.email)) and e.token::text=enrollment
        and e.issued_at > now()-interval '2 minutes';
    if found then return new; end if;
  end if;
  raise sqlstate '42501' using message='An Astra invitation is required.';
end;
$$;
