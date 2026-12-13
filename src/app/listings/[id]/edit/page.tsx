import { notFound, redirect } from "next/navigation";

import { HeaderNav } from "@/components/HeaderNav";
import { ListingEditForm } from "@/components/ListingEditForm";
import { marketplace } from "@/lib/marketplace";

export default async function EditListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const market = await marketplace();
  const { user } = market;

  if (!user) {
    redirect("/auth");
  }

  const [locations, listing] = await Promise.all([market.locations(), market.listing(id)]);
  if (!listing || listing.user_id !== user.id) notFound();

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-8 px-4 py-6 sm:px-6 lg:px-8">
      <HeaderNav email={user.email} />
      <header>
        <h1 className="text-3xl font-semibold text-ink">Edit listing</h1>
        <p className="mt-2 text-ink/70">Only the owner of this textbook listing can make changes.</p>
      </header>
      <ListingEditForm locations={locations ?? []} listing={listing} />
    </main>
  );
}
