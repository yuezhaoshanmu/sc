# 数据备份与恢复说明

## 1. 日常自动备份（推荐）

- **Supabase Pro 计划**：默认开启每日自动逻辑备份，并可按需开启 Point-in-Time Recovery (PITR) 实现任意秒级回滚。
- **Supabase Free 计划**：建议每周在本地或 CI 中通过 `pg_dump` 定期导出数据库备份：

```bash
# 从 Supabase Dashboard -> Project Settings -> Database 获取 Connection String
pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-acl -f "backup/lexi_$(date +%Y%m%d).dump"
```

---

## 2. 词库数据独立恢复

3000 词标准词库保存在仓库的 `data/words-3000.json`（及原始 `.html` 与 `.docx` 文件）。
如需重置或恢复词库，随时执行：

```bash
npm run corpus:extract   # 从原始文档重新提取并交叉核验
npm run seed:words       # 幂等 Upsert 回数据库并二次核验
```

由于 `practice_items` 保存了作答时的 `correct_answer_snapshot`，词库维护更新不会破坏历史练习明细的准确性。

---

## 3. 全库灾难恢复步骤

1. 创建新的 Supabase 项目，执行 `supabase/migrations/20261216000001_init_lexi_schema.sql`。
2. 如需恢复全量业务表，使用 `pg_restore` 导入备份文件：
   ```bash
   pg_restore --no-owner --no-acl --clean --if-exists -d "$NEW_SUPABASE_DB_URL" backup/lexi_YYYYMMDD.dump
   ```
3. 注意同步恢复 `auth.users`（Supabase 官方备份会自动包含 `auth` schema），或在新环境中重新运行 `npm run seed:admin` 初始化管理员。

---

## 4. 登录 IP 隐私日志与长期数据分离

- 原始登录 IP 存储在 `public.login_logs`，默认 30 天后通过 `cleanup_expired_login_ips()` 自动删除。
- 用户的长期学习时长（`profiles.total_site_seconds`、`profiles.total_practice_seconds`、`daily_stats`）与错词统计（`user_word_stats`）独立存储，不受 IP 日志清理影响。
