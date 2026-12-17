# 拾词（Lexi）· 江西专升本英语智能背词平台

面向距离江西省普通专升本考试不足 100 天考生的全栈智能英语背词平台。基于 2021—2025 年江西专升本英语 3000 词分级与真题词频数据，围绕**主动回忆、中英双向默写、听音拼写、错词永久累计、不熟词独立强化与间隔重复复习**构建完整备考闭环。

---

## 核心技术栈

- **前端框架**：Next.js 15（App Router）+ React 19 + TypeScript（严格模式）
- **样式与动效**：Tailwind CSS v4 + 原创浅色/深色主题系统 + Lucide React 图标 + Motion 轻量动效
- **数据可视化**：Recharts（学习趋势/正确率/时长/等级掌握率图表）+ 140 天学习热力图
- **后端与数据库**：Next.js Route Handlers + Supabase PostgreSQL（RLS 行级安全 + 原子幂等 RPC）
- **身份认证**：Supabase Auth（纯用户名免邮箱登录 + 一次性加盐哈希恢复码）
- **测试体系**：Vitest + PGlite（真实 PostgreSQL 引擎执行迁移 SQL、幂等性与用户隔离自动化测试）
- **部署平台**：Vercel（配置 `vercel.json` 与定时 IP 清理任务）

---

## 项目目录结构

```text
├── data/
│   └── words-3000.json                         # 经 HTML 与 DOCX 100% 交叉核验的 3000 词结构化数据
├── docs/
│   ├── SUPABASE_SETUP.md                       # Supabase 数据库与权限配置教程
│   ├── VERCEL_DEPLOYMENT.md                    # Vercel 上线与定时任务部署教程
│   └── BACKUP_AND_RECOVERY.md                  # 数据备份、恢复与灾备说明
├── scripts/
│   ├── extract-corpus.py                       # 从原 HTML + DOCX 提取并交叉校验 3000 词
│   ├── import-words.ts                         # 幂等批量导入 3000 词并自动二次核验
│   └── seed-admin.ts                           # 超级管理员 missa 安全初始化脚本
├── supabase/
│   └── migrations/
│       └── 20261216000001_init_lexi_schema.sql # 完整建表、约束、索引、RLS、幂等答题与心跳函数
├── src/
│   ├── app/                                    # 15+ 核心页面与 22+ 真实读写 API 路由
│   ├── components/                             # 原创 SVG 标志、导航框架、发音组件、统计图表、UI 基础件
│   ├── lib/                                    # 判题引擎、抽题与配比算法、间隔复习、IP/UA 解析、Supabase 封装
│   └── middleware.ts                           # 会话自动续期与 /admin 服务端路由守卫
├── tests/                                      # 5 套自动化测试（含真实 PostgreSQL 4 轮一致性测试）
├── .env.example                                # 环境变量模板
└── vercel.json                                 # Vercel 部署与 Cron 配置
```

---

## 本地运行教程

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

复制 `.env.example` 为 `.env.local` 并填入您的 Supabase 配置（切勿将 `.env.local` 提交到 Git）：

```bash
cp .env.example .env.local
```

核心必填项：

| 变量名 | 说明 | 是否暴露到前端 |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 项目 URL | 是 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase 客户端 Publishable Key（兼容旧版 anon key） | 是 |
| `SUPABASE_SECRET_KEY` | Supabase 服务端 Secret Key（兼容旧版 service_role key） | **严禁暴露** |
| `INITIAL_ADMIN_USERNAME` | 默认超级管理员用户名（固定为 `missa`） | 仅服务端 |
| `INITIAL_ADMIN_PASSWORD` | 管理员初始密码（≥8位，首次登录后提示修改） | 仅服务端 |
| `NEXT_PUBLIC_SITE_URL` | 站点访问地址（本地 `http://localhost:3000`） | 是 |

### 3. 初始化数据库、导入 3000 词并创建管理员

1. 在 Supabase SQL Editor 中执行 [`supabase/migrations/20261216000001_init_lexi_schema.sql`](supabase/migrations/20261216000001_init_lexi_schema.sql)。
2. 幂等导入并校验全部 3000 词（重复执行不产生重复数据）：
   ```bash
   npm run seed:words
   ```
3. 安全初始化超级管理员 `missa`（已存在时不会重置密码；发现同名非管理员账户会自动停止并告警）：
   ```bash
   npm run seed:admin
   ```

> 如需从原始 `.html` 和 `.docx` 重新提取并交叉核验 `data/words-3000.json`，可运行：
> ```bash
> npm run corpus:extract
> ```

### 4. 启动本地开发服务

```bash
npm run dev
```

访问 [http://localhost:3000](http://localhost:3000)。

### 5. 运行自动化测试与生产构建

```bash
npm test
npm run typecheck
npm run build
```

---

## 延伸文档

- [Supabase 详细配置教程](docs/SUPABASE_SETUP.md)
- [Vercel 正式部署教程](docs/VERCEL_DEPLOYMENT.md)
- [数据备份与恢复说明](docs/BACKUP_AND_RECOVERY.md)
