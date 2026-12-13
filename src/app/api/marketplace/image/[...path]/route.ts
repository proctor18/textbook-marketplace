import { MARKET_ID } from "@/lib/marketplace";
import { createClient } from "@/lib/supabase/server";

export async function GET(_request: Request, { params }: { params: Promise<{path: string[]}> }) {
  const {path} = await params;
  const configured = MARKET_ID;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!configured || path.length !== 4 || path[0] !== configured || !uuid.test(path[1]) ||
      !["covers", "avatars"].includes(path[2]) || !/^[0-9a-f-]+\.(webp|jpe?g|png|gif|avif)$/i.test(path[3])) return new Response(null, {status:404});
  const supabase = await createClient();
  const {data} = await supabase.storage.from("astra-market-media").download(path.join("/"));
  if (!data) return new Response(null, {status:404});
  return new Response(data, {headers: {"Content-Type": data.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"}});
}
