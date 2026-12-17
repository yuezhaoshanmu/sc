import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, invalidateUserAuthCache, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { DEFAULT_PRACTICE_PREFERENCES } from "@/lib/constants";

export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();

    const { data: settings } = await admin
      .from("user_settings")
      .select("*")
      .eq("user_id", ctx.userId)
      .maybeSingle();

    return NextResponse.json({
      profile: ctx.profile,
      settings: settings || {
        user_id: ctx.userId,
        practice_preferences: DEFAULT_PRACTICE_PREFERENCES,
        audio_accent: "en-US",
        audio_rate: 0.9,
        auto_play_audio: true,
        theme: "system",
        mastery_rules: {
          minDistinctDays: 3,
          minRecentIndependent: 3,
          requireBothDirections: true,
        },
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "获取个人设置失败" }, { status: 500 });
  }
}

const patchSchema = z.object({
  daily_goal: z.number().int().min(5).max(500).optional(),
  exam_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  audio_accent: z.enum(["en-US", "en-GB"]).optional(),
  audio_rate: z.number().min(0.5).max(1.5).optional(),
  auto_play_audio: z.boolean().optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  practice_preferences: z.record(z.string(), z.unknown()).optional(),
  mastery_rules: z
    .object({
      minDistinctDays: z.number().int().min(1).max(10),
      minRecentIndependent: z.number().int().min(1).max(10),
      requireBothDirections: z.boolean(),
    })
    .optional(),
});

export async function PATCH(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const body = await request.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "设置参数格式有误" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const data = parsed.data;

    const profileUpdates: Record<string, unknown> = {};
    if (data.daily_goal !== undefined) profileUpdates.daily_goal = data.daily_goal;
    if (data.exam_date !== undefined) profileUpdates.exam_date = data.exam_date;

    const settingsUpdates: Record<string, unknown> = { user_id: ctx.userId };
    if (data.audio_accent !== undefined) settingsUpdates.audio_accent = data.audio_accent;
    if (data.audio_rate !== undefined) settingsUpdates.audio_rate = data.audio_rate;
    if (data.auto_play_audio !== undefined) settingsUpdates.auto_play_audio = data.auto_play_audio;
    if (data.theme !== undefined) settingsUpdates.theme = data.theme;
    if (data.practice_preferences !== undefined) {
      settingsUpdates.practice_preferences = data.practice_preferences;
    }
    if (data.mastery_rules !== undefined) settingsUpdates.mastery_rules = data.mastery_rules;

    await Promise.all([
      Object.keys(profileUpdates).length > 0
        ? admin.from("profiles").update(profileUpdates).eq("id", ctx.userId)
        : Promise.resolve(null),
      Object.keys(settingsUpdates).length > 1
        ? admin.from("user_settings").upsert(settingsUpdates, { onConflict: "user_id" })
        : Promise.resolve(null),
    ]);

    invalidateUserAuthCache(ctx.userId);

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "保存设置失败" }, { status: 500 });
  }
}
