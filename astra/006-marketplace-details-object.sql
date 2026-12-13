-- Marketplace-specific attributes must be a JSON object, never serialized text.
alter table astra_marketplace.listings
add constraint astra_marketplace_listing_details_object
check (jsonb_typeof(details) = 'object') not valid;
