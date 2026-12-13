-- A seller can remove only their own generated object after unpublishing it.
-- Storage.remove verifies both SELECT and DELETE; the owner can see their orphan.
create function astra_marketplace.may_remove_photo(path text) returns boolean
language sql stable security definer set search_path='' as $$
  select split_part(path,'/',2)=(select auth.uid())::text
    and array_length(string_to_array(path,'/'),1)=4
    and split_part(path,'/',3) in ('covers','avatars')
    and split_part(path,'/',4) ~ '^[0-9a-f-]{36}[.](jpg|png|webp|gif|avif)$'
    and exists(select from astra_marketplace.markets m where m.id::text=split_part(path,'/',1))
    and not exists(select from astra_marketplace.listings l
      where l.market_id::text=split_part(path,'/',1) and l.legacy_image_url='/api/marketplace/image/'||path)
    and not exists(select from astra_marketplace.profiles p
      where p.market_id::text=split_part(path,'/',1) and p.avatar_url='/api/marketplace/image/'||path)
$$;
revoke all on function astra_marketplace.may_remove_photo(text) from public;
grant execute on function astra_marketplace.may_remove_photo(text) to authenticated;
create policy astra_market_media_owner_orphan_read on storage.objects for select to authenticated using
 (bucket_id='astra-market-media' and astra_marketplace.may_remove_photo(name));
create policy astra_market_media_owner_orphan_delete on storage.objects for delete to authenticated using
 (bucket_id='astra-market-media' and astra_marketplace.may_remove_photo(name));
