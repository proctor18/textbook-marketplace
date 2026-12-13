-- One-time non-destructive import into the preprovisioned Textbook Marketplace.
-- Profile rows created for unrelated Astra Auth identities must not be imported.
insert into astra_marketplace.locations(market_id,id,name,city,region,created_at)
select m.id,l.id,l.name,l.city,l.region,l.created_at from public.locations l cross join astra_marketplace.markets m
join astra_core.workspaces w on w.id=m.workspace_id where w.slug='astra-software' and m.slug='textbook-marketplace';
insert into astra_marketplace.profiles(market_id,user_id,display_name,location_id,phone,bio,created_at,updated_at,avatar_url,first_name,last_name)
select m.id,p.id,p.display_name,p.location_id,p.phone,p.bio,p.created_at,p.updated_at,p.avatar_url,p.first_name,p.last_name 
from public.profiles p cross join astra_marketplace.markets m
join astra_core.workspaces w on w.id=m.workspace_id where w.slug='astra-software' and m.slug='textbook-marketplace'
and (exists(select 1 from public.marketplace_items l where l.user_id=p.id)
     or exists(select 1 from public.conversations c where p.id in(c.buyer_id,c.seller_id)));
insert into astra_marketplace.listings(market_id,id,title,location_id,price_cents,condition,description,seller_name,seller_email,status,legacy_image_url,created_at,updated_at,seller_id,details)
select m.id,l.id,l.title,l.location_id,l.price_cents,l.condition::text,l.description,l.seller_name,l.seller_email,l.status::text,l.image_url,l.created_at,l.updated_at,l.user_id,jsonb_strip_nulls(jsonb_build_object('author',l.author,'isbn',l.isbn,'course_code',l.course_code))
from public.marketplace_items l cross join astra_marketplace.markets m
join astra_core.workspaces w on w.id=m.workspace_id where w.slug='astra-software' and m.slug='textbook-marketplace';
insert into astra_marketplace.conversations(market_id,id,item_id,buyer_id,seller_id,created_at,updated_at)
select m.id,c.id,c.item_id,c.buyer_id,c.seller_id,c.created_at,c.updated_at
from public.conversations c cross join astra_marketplace.markets m
join astra_core.workspaces w on w.id=m.workspace_id where w.slug='astra-software' and m.slug='textbook-marketplace';
insert into astra_marketplace.messages(market_id,id,conversation_id,sender_id,body,read_at,created_at)
select m.id,n.id,n.conversation_id,n.sender_id,n.body,n.read_at,n.created_at
from public.messages n cross join astra_marketplace.markets m
join astra_core.workspaces w on w.id=m.workspace_id where w.slug='astra-software' and m.slug='textbook-marketplace';
