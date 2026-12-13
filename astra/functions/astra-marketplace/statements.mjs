const projection = `l.id,l.seller_id,l.seller_id as user_id,l.title,l.location_id,l.price_cents,l.condition,l.description,l.seller_name,l.status,
  l.legacy_image_url as image_url,l.created_at,l.updated_at,l.details, case when c.id is not null then jsonb_build_object('name',c.name) end as location,l.details->>'isbn' as isbn,l.details->>'author' as author,
  l.details->>'course_code' as course_code, case when c.id is not null then jsonb_build_object('name',c.name) end as locations`;
const listingSource = "from astra_marketplace.listings l left join astra_marketplace.locations c on c.market_id=l.market_id and c.id=l.location_id";
const threadProjection = `c.id,c.item_id,c.buyer_id,c.seller_id,c.created_at,c.updated_at,
  case when l.id is not null then jsonb_build_object('title',l.title,'image_url',l.legacy_image_url) end as listing, case when l.id is not null then jsonb_build_object('title',l.title,'image_url',l.legacy_image_url) end as marketplace_items`;
const threadSource = "from astra_marketplace.conversations c left join astra_marketplace.listings l on l.market_id=c.market_id and l.id=c.item_id";
const profileProjection = "user_id as id,display_name,location_id,phone,bio,created_at,updated_at,avatar_url,first_name,last_name";

export const statements = Object.freeze(Object.assign(Object.create(null), {
  leaseUpload: "select astra_marketplace.lease_upload($1) as permitted",
  issueEnrollment: "select astra_marketplace.issue_enrollment($1) as token",
  profiles: "select user_id as id,display_name,avatar_url from astra_marketplace.conversation_display_names()",
  locations: "select id,name,city,region,created_at from astra_marketplace.locations order by name",
  listing: `select ${projection} ${listingSource} where l.id=$1`,
  profile: `select ${profileProjection} from astra_marketplace.profiles where user_id=astra_marketplace.actor()`,
  deleteListing: "delete from astra_marketplace.listings where id=$1 returning legacy_image_url as image_url",
  threads: `select ${threadProjection} ${threadSource} order by c.updated_at desc`,
  thread: `select ${threadProjection} ${threadSource} where c.id=$1`,
  messages: "select id,conversation_id,sender_id,body,read_at,created_at from astra_marketplace.messages where conversation_id=$1 order by created_at,id",
  sendMessage: "insert into astra_marketplace.messages(conversation_id,sender_id,body) values($1,astra_marketplace.actor(),$2) returning id,conversation_id,sender_id,body,read_at,created_at",
  activeListings: `select ${projection} ${listingSource} where l.status='active' order by l.created_at desc`,
  ownListings: `select ${projection} ${listingSource} where l.seller_id=astra_marketplace.actor() order by l.created_at desc`,
  saveProfile: "insert into astra_marketplace.profiles(user_id,first_name,last_name,display_name,location_id,phone,bio,avatar_url) values(astra_marketplace.actor(),$1,$2,$3,$4,$5,$6,$7) on conflict(market_id,user_id) do update set first_name=excluded.first_name,last_name=excluded.last_name,display_name=excluded.display_name,location_id=excluded.location_id,phone=excluded.phone,bio=excluded.bio,avatar_url=coalesce(excluded.avatar_url,profiles.avatar_url),updated_at=now()",
  createListing: "insert into astra_marketplace.listings(seller_id,title,location_id,price_cents,condition,description,legacy_image_url,details,seller_name) values(astra_marketplace.actor(),$1,$2,$3,$4,$5,$6,$7::text::jsonb,$8)",
  updateListing: "update astra_marketplace.listings set title=$1,location_id=$2,price_cents=$3,condition=$4,description=$5,legacy_image_url=coalesce($6,legacy_image_url),details=details||$7::text::jsonb,status=$8,updated_at=now() where id=$9 returning id",
  startThread: "insert into astra_marketplace.conversations(item_id,buyer_id,seller_id) select id,astra_marketplace.actor(),seller_id from astra_marketplace.listings where id=$1 and status='active' and seller_id<>astra_marketplace.actor() on conflict(market_id,item_id,buyer_id,seller_id) do nothing",
  findThread: "select id from astra_marketplace.conversations where item_id=$1 and buyer_id=astra_marketplace.actor()"
}));
