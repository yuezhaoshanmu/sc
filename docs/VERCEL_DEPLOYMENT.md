# Vercel 正式部署教程

## 1. 推送代码到 Git 仓库

确保 `.env.local` 已被 `.gitignore` 忽略，切勿提交真实密钥：

```bash
git init
git add .
git commit -m "feat: 初始化拾词 (Lexi) 江西专升本英语智能背词平台"
git remote add origin <你的 GitHub/GitLab 仓库地址>
git push -u origin main
```

---

## 2. 在 Vercel 导入并配置环境变量

1. 登录 [Vercel Dashboard](https://vercel.com/dashboard)，点击 **Add New -> Project** 并选择该项目仓库。
2. Framework Preset 自动识别为 **Next.js**，构建命令保持默认 `npm run build`。
3. 在 **Environment Variables** 中添加以下变量（Production / Preview 按需配置）：

| Key | Value 示例 | 说明 |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://xxxx.supabase.co` | Supabase 项目 URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` | 客户端公钥 |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | 服务端高权限密钥 |
| `INITIAL_ADMIN_USERNAME` | `missa` | 保留超级管理员用户名 |
| `INITIAL_ADMIN_PASSWORD` | `<强密码>` | 管理员初始化密码 |
| `NEXT_PUBLIC_SITE_URL` | `https://your-domain.vercel.app` | 正式站点域名 |
| `AUTH_INTERNAL_EMAIL_DOMAIN` | `users.lexi.internal` | 内部映射域名 |
| `IP_LOG_RETENTION_DAYS` | `30` | 登录 IP 保留天数 |
| `CRON_SECRET` | `<随机 32 位密钥>` | Vercel Cron 鉴权密钥 |

4. 点击 **Deploy** 等待构建上线。

---

## 3. 区域优化与定时清理（vercel.json）

项目根目录已内置 `vercel.json`：
- **部署区域**：`hkg1`（香港节点），面向国内与江西省考生访问速度更佳。
- **自动清理过期 IP 日志**：每天北京时间凌晨 03:00（UTC 19:00）自动调用 `/api/admin/cleanup-ips`，清理超过 30 天的原始登录 IP 记录，同时完整保留用户的长期学习统计与错词数据。

---

## 4. 上线后核验清单

1. 访问正式域名，使用普通用户名注册，确认一次性恢复码正常展示且免邮箱直进首页。
2. 尝试注册用户名 `missa` 或 `MISSA`，确认被系统拦截拒绝。
3. 使用管理员 `missa` 登录，按提示修改初始密码，访问 `/admin` 与 `/admin/users` 验证真实用户列表、脱敏 IP、设备解析、在线状态与审计日志。
4. 使用普通用户手动访问 `/admin`，确认被服务端重定向至 `/dashboard` 且 `/api/admin/*` 返回 403。
5. 在词库页检索 `took` 确认可定位 `take`，测试发音、练习、错词本、刷新恢复进度、移动端布局与深色模式。
