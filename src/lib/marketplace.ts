import "server-only";
import { headers } from "next/headers";
import type { Database } from "@/lib/database.types";
import { createClient, getUserOrNull } from "@/lib/supabase/server";

type Tables = Database["public"]["Tables"];
type Listing = Tables["marketplace_items"]["Row"] & { locations: { name: string } | null };
type Profile = Tables["profiles"]["Row"];
type Thread = Tables["conversations"]["Row"] & { marketplace_items: Pick<Listing, "title" | "image_url"> | null };
type GenericListing = Omit<Listing,"user_id"|"author"|"isbn"|"course_code"|"locations"> & {
  seller_id: string; details: Record<string,unknown>; location: {name: string} | null;
};
type GenericThread = Omit<Thread,"marketplace_items"> & { listing: Thread["marketplace_items"] };
const textDetail = (v:unknown) => typeof v==="string" ? v : null;
const textbookListing = (row:GenericListing):Listing => ({
  ...row, user_id:row.seller_id, locations:row.location,
  author:textDetail(row.details.author), isbn:textDetail(row.details.isbn), course_code:textDetail(row.details.course_code),
});
const textbookThread = (row:GenericThread):Thread => ({...row,marketplace_items:row.listing});
type Message = Tables["messages"]["Row"];
type Location = Tables["locations"]["Row"];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type ListingFields = Pick<Listing, "title" | "author" | "isbn" | "course_code" | "location_id" | "price_cents" | "condition" | "description"> & { image_url: string | null; status?: Listing["status"] };
export const MARKET_ORIGIN = "https://textbook-marketplace.proctore.com";
export const MARKET_ID = "c8b15958-c640-4678-b8f7-1c074f138b8d";
const gateway = "https://ceizkjvplwjemlcduphg.supabase.co/functions/v1/astra-marketplace";

export async function marketplace() {
  const supabase = await createClient();
  const user = await getUserOrNull(supabase);
  const oidc = (await headers()).get("x-vercel-oidc-token") ?? process.env.VERCEL_OIDC_TOKEN;
  const accessToken = user ? (await supabase.auth.getSession()).data.session?.access_token : null;
  const query = async <T>(operation: string, params: unknown[] = []): Promise<T[]> => {
    if (!oidc) throw new Error("Marketplace deployment is not configured.");
    if (user && !accessToken) throw new Error("Sign in again to use the marketplace.");
    const response = await fetch(gateway, {
      method: "POST", headers: {authorization: `Bearer ${oidc}`, "content-type": "application/json"},
      body: JSON.stringify({operation, params, accessToken}), redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Could not complete that marketplace request.");
    return (await response.json()).rows as T[];
  };
  const one = async <T>(operation: string, params?: unknown[]) => (await query<T>(operation, params))[0] ?? null;
  return {
    user, supabase,
    leaseUpload: (path: string) => one<{ permitted: boolean }>("leaseUpload", [path]),
    issueEnrollment: (email: string) => one<{ token: string | null }>("issueEnrollment", [email]),
    locations: () => query<Location>("locations"),
    listing: async (id: string) => { const row=uuid.test(id)?await one<GenericListing>("listing",[id]):null; return row?textbookListing(row):null; },
    listings: async (mine = false) => (await query<GenericListing>(mine ? "ownListings" : "activeListings")).map(textbookListing),
    profile: () => one<Profile>("profile"),
    profiles: () => query<Pick<Profile,"id"|"display_name"|"avatar_url">>("profiles"),
    async saveProfile(p: Pick<Profile, "first_name"|"last_name"|"display_name"|"location_id"|"phone"|"bio"|"avatar_url">) {
      return query("saveProfile", [p.first_name,p.last_name,p.display_name,p.location_id,p.phone,p.bio,p.avatar_url]);
    },
    async saveListing(p: ListingFields, id?: string, seller?: string) {
      if (id && !uuid.test(id)) throw new Error("Listing not found.");
      const values = [p.title,p.location_id,p.price_cents,p.condition,p.description,p.image_url,JSON.stringify({author:p.author,isbn:p.isbn,course_code:p.course_code})];
      if (!id) return query("createListing", [...values,seller]);
      const changed = await query("updateListing", [...values,p.status,id]);
      if (!changed.length) throw new Error("Listing not found.");
    },
    deleteListing: (id: string) => uuid.test(id) ? query<{image_url:string|null}>("deleteListing", [id]) : [],
    threads: async () => (await query<GenericThread>("threads")).map(textbookThread),
    thread: async (id: string) => { const row=uuid.test(id)?await one<GenericThread>("thread",[id]):null; return row?textbookThread(row):null; },
    startThread: async (id: string) => {
      if (!uuid.test(id)) return null;
      await query("startThread", [id]);
      return one<{id:string}>("findThread", [id]);
    },
    messages: (id: string) => uuid.test(id) ? query<Message>("messages", [id]) : [],
    sendMessage: (id: string, body: string) => uuid.test(id) ? one<Message>("sendMessage", [id,body]) : null,
  };
}
