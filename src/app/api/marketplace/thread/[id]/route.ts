import { marketplace } from "@/lib/marketplace";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const market = await marketplace();
  if (!market.user) return new Response(null, { status: 401 });
  if (!(await market.thread(id))) return new Response(null, { status: 404 });
  const messages = await market.messages(id);
  return Response.json(messages, { headers: { "Cache-Control": "private, no-store" } });
}
