import React from "react";
import { redirect } from "next/navigation";
import { getCurrentUserContext } from "@/lib/supabase/auth-helpers";
import { AppShell } from "@/components/app-shell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    redirect("/");
  }

  return (
    <AppShell profile={ctx.profile} role={ctx.role}>
      {children}
    </AppShell>
  );
}
