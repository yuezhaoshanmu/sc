# Supabase 完整配置教程

## 1. 创建 Supabase 项目

1. 登录 [Supabase Dashboard](https://supabase.com/dashboard)，点击 **New Project**。
2. 区域（Region）建议选择 **Northeast Asia (Tokyo)** 或 **Southeast Asia (Singapore)**，面向国内/江西考生延迟更低。
3. 创建完成后，进入 **Project Settings -> API**，获取以下 3 项配置：
   - `Project URL` → 填入 `NEXT_PUBLIC_SUPABASE_URL`
   - `Publishable key`（或旧版 `anon public`）→ 填入 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `Secret key`（或旧版 `service_role`）→ 填入 `SUPABASE_SECRET_KEY`

> **安全提醒**：`SUPABASE_SECRET_KEY` 仅限服务端 Route Handlers 与初始化脚本读取，严禁添加 `NEXT_PUBLIC_` 前缀或提交至 Git 仓库。

---

## 2. 执行数据库迁移 SQL

1. 打开 Supabase Dashboard 左侧 **SQL Editor** → **New query**。
2. 复制项目中的完整迁移文件：`supabase/migrations/20261216000001_init_lexi_schema.sql`。
3. 点击 **Run** 执行。该迁移脚本将自动完成：
   - 创建 15 张标准化数据表（`profiles`、`user_roles`、`words`、`practice_sessions`、`practice_items`、`user_word_stats`、`favorites`、`daily_stats`、`daily_studied_words`、`login_logs`、`activity_sessions`、`activity_buckets`、`user_settings`、`admin_audit_logs`、`account_recovery`）。
   - 创建完整性约束与高频查询索引。
   - 创建原子幂等函数 `submit_practice_answer`、30 秒多端去重心跳函数 `record_activity_heartbeat`、过期 IP 清理函数 `cleanup_expired_login_ips`。
   - 对全部用户表开启 Row Level Security（RLS）并部署严格的用户隔离与管理员校验策略。

---

## 3. 检查 Supabase Auth 设置

拾词采用「纯用户名免邮箱注册」机制：注册由服务端使用 `supabase.auth.admin.createUser({ email_confirm: true })` 创建内部映射身份，前端界面不展示邮箱输入框。

建议在 **Authentication -> Providers -> Email** 中确认：
- **Enable Email provider** 为开启状态（用于内部密码认证与会话签发）。
- 无需配置 SMTP 邮件服务器（因为不依赖邮箱验证码）。

---

## 4. （可选）配置 Supabase Storage 发音音频存储

当前项目默认支持「免费在线词典音频 + 浏览器 Web Speech API（支持美音/英音与慢速播放）」。
如您未来希望将自录/精选 MP3 音频托管至 Supabase Storage：
1. 在 **Storage** 中创建名为 `word-audio` 的 Public Bucket。
2. 上传音频文件后，将公开 URL 写入 `words.audio_url` 字段即可；`/api/audio/[word]` 会自动优先返回 `words.audio_url`。

---

## 5. 批量导入 3000 词并校验

配置好 `.env.local` 后，在项目根目录执行：

```bash
npm run seed:words
```

脚本将自动执行：
1. 本地导入前校验（3000 词总数、零重复、A:300 / B:975 / C:1500 / G:225 等级核验、各年份频次之和 == 累计频次 == 题型之和 == 词形之和、零缺失音标/释义/谐音、零负数）。
2. 分批幂等 `UPSERT` 写入 `public.words`（重复执行不会产生重复数据）。
3. 写入完成后自动从数据库回读全部 3000 词并再次执行完整性核验。

---

## 6. 初始化超级管理员账户（missa）

在 `.env.local` 中设置：

```env
INITIAL_ADMIN_USERNAME=missa
INITIAL_ADMIN_PASSWORD=你的强密码_至少8位
```

执行初始化脚本：

```bash
npm run seed:admin
```

安全机制说明：
- 首次执行创建超级管理员 `missa` 并标记 `must_change_password = true`，首次登录后系统会提示立即修改初始密码。
- 重复执行不会重复创建，也绝不会重置已存在管理员的密码。
- 如检测到同名但非管理员的未知账户，脚本会立即中止并提示人工核实，绝不自动授予管理员权限。
