import Link from "next/link";
import { ArrowLeft, Clock, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { LexiLogo } from "@/components/logo";
import { PRIVACY_NOTICE_SUMMARY } from "@/lib/constants";

export const metadata = {
  title: "隐私与数据说明",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen lexi-auth-bg px-4 py-10">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] hover:text-[var(--brand)] transition-colors">
            <ArrowLeft className="h-3.5 w-3.5" />
            返回拾词
          </Link>
          <LexiLogo size="sm" />
        </div>

        <article className="rounded-2xl lexi-surface p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="text-xl font-semibold text-[var(--text-primary)]">
              拾词 Lexi · 隐私与安全说明
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              {PRIVACY_NOTICE_SUMMARY}
            </p>
          </div>

          <div className="space-y-4 text-sm text-[var(--text-secondary)] leading-relaxed">
            <section className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Lock className="h-4 w-4 text-[var(--brand)]" />
                1. 账户与密码安全
              </h2>
              <p className="text-xs leading-relaxed">
                注册仅需设置用户名与密码，不要求提交真实邮箱、手机号或身份证号。密码由 Supabase Auth 独立加密存储，平台数据库不保存明文密码，管理员亦无法查看任何用户的密码或恢复码。一次性恢复码采用加盐哈希保存，使用一次后立即失效。
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-[var(--brand)]" />
                2. 登录 IP 与设备类型记录
              </h2>
              <p className="text-xs leading-relaxed">
                为防范撞库、异常登录及协助统计多端学习体验，服务端在登录时通过可信网络请求记录访问 IP 地址及基础浏览器 User-Agent（设备类型、操作系统、浏览器名称与版本）。原始登录 IP 默认脱敏展示，并按 30 天保留周期自动清理；不采集精确定位、隐蔽设备指纹、键盘记录或屏幕内容。
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Clock className="h-4 w-4 text-[var(--brand)]" />
                3. 有效学习时长与数据隔离
              </h2>
              <p className="text-xs leading-relaxed">
                平台仅在页面可见且存在交互活动时按 30 秒时间桶记录有效学习与在线时长，仅记录交互发生的事实而不记录无关输入。全部学习记录、错词本、不熟词汇和收藏均受数据库行级安全策略（RLS）严格隔离，普通用户仅可读写本人数据。
              </p>
            </section>

            <section className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--brand)]" />
                4. 数据导出与管理
              </h2>
              <p className="text-xs leading-relaxed">
                您可随时在「个人中心」或「历史记录」将个人学习记录与错词本导出为 CSV 文件，或在「个人设置」中修改密码、重新生成一次性恢复码以及管理个人偏好。
              </p>
            </section>
          </div>
        </article>
      </div>
    </div>
  );
}
