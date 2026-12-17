import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { getCurrentUserContext } from "@/lib/supabase/auth-helpers";
import { isSupabaseConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Root entry:
 * - Authenticated user -> immediate server redirect to `/dashboard` (zero flash)
 * - Unauthenticated user -> minimalist Login screen directly at `/` (no marketing page!)
 */
export default async function RootPage() {
  if (isSupabaseConfigured()) {
    const ctx = await getCurrentUserContext().catch(() => null);
    if (ctx) {
      redirect("/dashboard");
    }
  }

  return <AuthScreen />;
}
