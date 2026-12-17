import { createClient } from "@supabase/supabase-js";

/**
 * Strictly server-only Supabase admin client using SUPABASE_SECRET_KEY.
 * NEVER import this module in any Client Component.
 */
export function createAdminSupabaseClient() {
  if (typeof window !== "undefined") {
    throw new Error("createAdminSupabaseClient 只能在服务端调用");
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !secretKey) {
    throw new Error(
      "缺少 Supabase 服务端密钥：请配置 NEXT_PUBLIC_SUPABASE_URL 和 SUPABASE_SECRET_KEY"
    );
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
