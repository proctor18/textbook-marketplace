import "server-only";
import { Pool } from "pg";
import type { Database } from "@/lib/database.types";
import { createClient, getUserOrNull } from "@/lib/supabase/server";

type Tables = Database["public"]["Tables"];
type Listing = Tables["marketplace_items"]["Row"] & { locations: { name: string } | null };
type Profile = Tables["profiles"]["Row"];
type Thread = Tables["conversations"]["Row"] & { marketplace_items: Pick<Listing, "title" | "image_url"> | null };
type Message = Tables["messages"]["Row"];
type Location = Tables["locations"]["Row"];
let pool: Pool | undefined;

async function run<T>(actor: string | undefined, statement: string, params: unknown[] = []) {
  const connectionString = process.env.ASTRA_MARKETPLACE_DATABASE_URL;
  if (!connectionString) throw new Error("Marketplace data is not configured.");
  pool ??= new Pool({ connectionString, max: 3, connectionTimeoutMillis: 5000, statement_timeout: 7000 });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('astra.market_actor',$1,true)", [actor ?? ""]);
    const result = await client.query(statement, params);
    await client.query("commit");
    return JSON.parse(JSON.stringify(result.rows)) as T[];
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error("Marketplace database operation failed", (error as { code?: string }).code ?? "unknown");
    throw new Error("Could not complete that marketplace request.");
  } finally { client.release(); }
}

const projection = `l.id,l.seller_id as user_id,l.title,l.location_id,l.price_cents,l.condition,l.description,l.seller_name,l.status,
  l.legacy_image_url as image_url,l.created_at,l.updated_at,l.details->>'isbn' as isbn,l.details->>'author' as author,
  l.details->>'course_code' as course_code, case when c.id is not null then jsonb_build_object('name',c.name) end as locations`;
const listingSource = "from astra_marketplace.listings l left join astra_marketplace.locations c on c.market_id=l.market_id and c.id=l.location_id";
const threadProjection = `c.id,c.item_id,c.buyer_id,c.seller_id,c.created_at,c.updated_at,
  case when l.id is not null then jsonb_build_object('title',l.title,'image_url',l.legacy_image_url) end as marketplace_items`;
const threadSource = "from astra_marketplace.conversations c left join astra_marketplace.listings l on l.market_id=c.market_id and l.id=c.item_id";
const profileProjection = "user_id as id,display_name,location_id,phone,bio,created_at,updated_at,avatar_url,first_name,last_name";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type ListingFields = Pick<Listing, "title" | "author" | "isbn" | "course_code" | "location_id" | "price_cents" | "condition" | "description"> & { image_url: string | null; status?: Listing["status"] };

export async function marketplace() {
  const supabase = await createClient();
  const user = await getUserOrNull(supabase);
  const query = <T>(sql: string, params?: unknown[]) => run<T>(user?.id, sql, params);
  const one = async <T>(sql: string, params?: unknown[]) => (await query<T>(sql, params))[0] ?? null;
  return {
    user, supabase,
    leaseUpload: (path: string) => one<{ permitted: boolean }>("select astra_marketplace.lease_upload($1) as permitted", [path]),
    issueEnrollment: (email: string) => one<{ token: string | null }>("select astra_marketplace.issue_enrollment($1) as token", [email]),
    locations: () => query<Location>("select id,name,city,region,created_at from astra_marketplace.locations order by name"),
    listing: (id: string) => uuid.test(id) ? one<Listing>(`select ${projection} ${listingSource} where l.id=$1`, [id]) : null,
    listings: (mine = false) => query<Listing>(`select ${projection} ${listingSource} where ${mine ? "l.seller_id=astra_marketplace.actor()" : "l.status='active'"} order by l.created_at desc`),
    profile: () => one<Profile>(`select ${profileProjection} from astra_marketplace.profiles where user_id=astra_marketplace.actor()`),
    profiles: () => query<Pick<Profile,"id"|"display_name"|"avatar_url">>("select user_id as id,display_name,avatar_url from astra_marketplace.conversation_display_names()"),
    async saveProfile(p: Pick<Profile, "first_name"|"last_name"|"display_name"|"location_id"|"phone"|"bio"|"avatar_url">) {
      return query("insert into astra_marketplace.profiles(user_id,first_name,last_name,display_name,location_id,phone,bio,avatar_url) values(astra_marketplace.actor(),$1,$2,$3,$4,$5,$6,$7) on conflict(market_id,user_id) do update set first_name=excluded.first_name,last_name=excluded.last_name,display_name=excluded.display_name,location_id=excluded.location_id,phone=excluded.phone,bio=excluded.bio,avatar_url=coalesce(excluded.avatar_url,profiles.avatar_url),updated_at=now()", [p.first_name,p.last_name,p.display_name,p.location_id,p.phone,p.bio,p.avatar_url]);
    },
    async saveListing(p: ListingFields, id?: string, seller?: string) {
      if (id && !uuid.test(id)) throw new Error("Listing not found.");
      const values = [p.title,p.location_id,p.price_cents,p.condition,p.description,p.image_url,JSON.stringify({author:p.author,isbn:p.isbn,course_code:p.course_code})];
      if (!id) return query("insert into astra_marketplace.listings(seller_id,title,location_id,price_cents,condition,description,legacy_image_url,details,seller_name) values(astra_marketplace.actor(),$1,$2,$3,$4,$5,$6,$7,$8)", [...values,seller]);
      const changed = await query("update astra_marketplace.listings set title=$1,location_id=$2,price_cents=$3,condition=$4,description=$5,legacy_image_url=coalesce($6,legacy_image_url),details=details||$7::jsonb,status=$8,updated_at=now() where id=$9 returning id", [...values,p.status,id]);
      if (!changed.length) throw new Error("Listing not found.");
    },
    deleteListing: (id: string) => uuid.test(id) ? query("delete from astra_marketplace.listings where id=$1", [id]) : [],
    threads: () => query<Thread>(`select ${threadProjection} ${threadSource} order by c.updated_at desc`),
    thread: (id: string) => uuid.test(id) ? one<Thread>(`select ${threadProjection} ${threadSource} where c.id=$1`, [id]) : null,
    startThread: async (id: string) => {
      if (!uuid.test(id)) return null;
      await query("insert into astra_marketplace.conversations(item_id,buyer_id,seller_id) select id,astra_marketplace.actor(),seller_id from astra_marketplace.listings where id=$1 and status='active' and seller_id<>astra_marketplace.actor() on conflict(market_id,item_id,buyer_id,seller_id) do nothing", [id]);
      return one<{id:string}>("select id from astra_marketplace.conversations where item_id=$1 and buyer_id=astra_marketplace.actor()", [id]);
    },
    messages: (id: string) => uuid.test(id) ? query<Message>("select id,conversation_id,sender_id,body,read_at,created_at from astra_marketplace.messages where conversation_id=$1 order by created_at,id", [id]) : [],
    sendMessage: (id: string, body: string) => uuid.test(id) ? one<Message>("insert into astra_marketplace.messages(conversation_id,sender_id,body) values($1,astra_marketplace.actor(),$2) returning id,conversation_id,sender_id,body,read_at,created_at", [id,body]) : null,
  };
}
