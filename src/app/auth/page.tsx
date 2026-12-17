import { redirect } from "next/navigation";
import { AuthScreen } from "@/components/auth-screen";
import { getCurrentUserContext } from "@/lib/supabase/auth-helpers";
import { isSupabaseConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AuthPage() {
  if (isSupabaseConfigured()) {
    const ctx = await getCurrentUserContext().catch(() => null);
    if (ctx) {
      redirect("/dashboard");
    }
  }

  return <AuthScreen />;
}
