import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import {
  normalizeUsername,
  usernameToInternalEmail,
  validatePassword,
  validateUsername,
} from "../src/lib/supabase/auth-helpers";

async function main() {
  console.log("=== 拾词 (Lexi) · 超级管理员安全初始化脚本 ===");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const rawUsername = (process.env.INITIAL_ADMIN_USERNAME || "missa").trim();
  const initialPassword = process.env.INITIAL_ADMIN_PASSWORD || "";

  if (!url || !secretKey || url.includes("your-project-ref")) {
    console.error(
      "缺少 Supabase 服务端环境变量：请设置 NEXT_PUBLIC_SUPABASE_URL 和 SUPABASE_SECRET_KEY"
    );
    process.exit(1);
  }

  const uCheck = validateUsername(rawUsername, { allowReservedAdmin: true });
  if (!uCheck.valid) {
    console.error("管理员用户名不合法：", uCheck.error);
    process.exit(1);
  }

  const pCheck = validatePassword(initialPassword);
  if (!pCheck.valid || initialPassword.includes("replace_with_")) {
    console.error(
      "错误：请在服务端环境变量 INITIAL_ADMIN_PASSWORD 中配置强密码（至少 8 位），禁止使用占位符。"
    );
    process.exit(1);
  }

  const normalized = normalizeUsername(rawUsername);
  const internalEmail = usernameToInternalEmail(normalized);

  const supabase = createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. 检查 profiles 是否已存在同名账户
  const { data: existingProfile, error: profileErr } = await supabase
    .from("profiles")
    .select("id, username, normalized_username")
    .eq("normalized_username", normalized)
    .maybeSingle();

  if (profileErr) {
    console.error("查询 profiles 失败：", profileErr.message);
    process.exit(1);
  }

  if (existingProfile) {
    const { data: roleRow, error: roleErr } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", existingProfile.id)
      .maybeSingle();

    if (roleErr) {
      console.error("查询 user_roles 失败：", roleErr.message);
      process.exit(1);
    }

    if (roleRow?.role === "admin") {
      console.log(
        `✅ 管理员账户「${existingProfile.username}」已存在且权限正常。跳过重复创建，且不会重置现有密码。`
      );
      return;
    }

    // 发现同名非管理员未知账户：严禁自动提权，停止并要求人工核实！
    console.error(
      `❌ 安全告警：数据库中发现同名非管理员账户「${existingProfile.username}」(ID: ${existingProfile.id})。` +
        `脚本已停止初始化，拒绝自动授予管理员权限，请人工核实该账户来源后再处理！`
    );
    process.exit(2);
  }

  // 2. 创建 Supabase Auth 管理员账户（不输出密码日志）
  const { data: createdAuth, error: authErr } = await supabase.auth.admin.createUser({
    email: internalEmail,
    password: initialPassword,
    email_confirm: true,
    user_metadata: {
      username: uCheck.cleaned,
      is_initial_admin: true,
    },
  });

  if (authErr || !createdAuth?.user) {
    console.error(
      "创建 Supabase Auth 管理员失败（可能存在孤立 Auth 账户，请人工核实）：",
      authErr?.message
    );
    process.exit(1);
  }

  const adminId = createdAuth.user.id;

  // 3. 写入 profiles（标记首次登录需修改初始密码）、user_roles 和 user_settings
  const { error: insertProfileErr } = await supabase.from("profiles").insert({
    id: adminId,
    username: uCheck.cleaned,
    normalized_username: normalized,
    daily_goal: 50,
    must_change_password: true,
  });

  if (insertProfileErr) {
    console.error("写入管理员 profile 失败，正在回滚 Auth 用户：", insertProfileErr.message);
    await supabase.auth.admin.deleteUser(adminId);
    process.exit(1);
  }

  const { error: insertRoleErr } = await supabase.from("user_roles").insert({
    user_id: adminId,
    role: "admin",
  });

  if (insertRoleErr) {
    console.error("写入管理员角色失败，正在回滚：", insertRoleErr.message);
    await supabase.from("profiles").delete().eq("id", adminId);
    await supabase.auth.admin.deleteUser(adminId);
    process.exit(1);
  }

  await supabase.from("user_settings").upsert({ user_id: adminId }, { onConflict: "user_id" });

  console.log(
    `✅ 超级管理员「${uCheck.cleaned}」初始化成功！首次登录后系统将提示立即修改初始密码。`
  );
}

main().catch((err) => {
  console.error("管理员初始化脚本异常退出：", err);
  process.exit(1);
});
