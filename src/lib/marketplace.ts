import "server-only";
import { headers } from "next/headers";
import type { Database } from "@/lib/database.types";
import { createClient, getUserOrNull } from "@/lib/supabase/server";

type Tables = Database["public"]["Tables"];
type Listing = Tables["marketplace_items"]["Row"] & { locations: { name: string } | null };
type Profile = Tables["profiles"]["Row"];
type Thread = Tables["conversations"]["Row"] & { marketplace_items: Pick<Listing, "title" | "image_url"> | null };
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
    listing: (id: string) => uuid.test(id) ? one<Listing>("listing", [id]) : null,
    listings: (mine = false) => query<Listing>(mine ? "ownListings" : "activeListings"),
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
    deleteListing: (id: string) => uuid.test(id) ? query("deleteListing", [id]) : [],
    threads: () => query<Thread>("threads"),
    thread: (id: string) => uuid.test(id) ? one<Thread>("thread", [id]) : null,
    startThread: async (id: string) => {
      if (!uuid.test(id)) return null;
      await query("startThread", [id]);
      return one<{id:string}>("findThread", [id]);
    },
    messages: (id: string) => uuid.test(id) ? query<Message>("messages", [id]) : [],
    sendMessage: (id: string, body: string) => uuid.test(id) ? one<Message>("sendMessage", [id,body]) : null,
  };
}
