// Public credentials only. Keep local and other explicitly provisioned projects intact.
const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const migratingAstra = configuredUrl === "https://ceizkjvplwjemlcduphg.supabase.co";

export const supabaseUrl = migratingAstra
  ? "https://gudhfczadhpiakawpcwi.supabase.co"
  : configuredUrl;
export const supabaseKey = migratingAstra
  ? "sb_publishable_k4u-mSYWOEeuGZqJXLR9bA_BvwRkNoh"
  : process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
