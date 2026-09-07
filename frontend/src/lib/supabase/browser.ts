import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "@/lib/supabase/database";

function makeClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set in frontend/.env"
    );
  }

  return createBrowserClient<Database>(url, anonKey);
}

export { makeClient as getBrowserClient };