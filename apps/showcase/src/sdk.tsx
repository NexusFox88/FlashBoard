import React, { useState } from "react";
import { Header, Footer, Copy, useHydrated } from "./showcase";

import { QueryDemo } from "./query-demo";
import { Sandbox } from "./sdk-sandbox";
import { Comparison } from "./sdk-comparison";
import { PlatformRanking } from "./platform-ranking";
export const sdkPaths = [
  "nextjs-embedded-analytics/",
  "zh/nextjs-embedded-analytics/",
  "sdk-sandbox/",
  "zh/sdk-sandbox/",
  "flashboard-vs-drizzle-cube/",
  "zh/flashboard-vs-drizzle-cube/",
  "recharts-platform-ranking/",
  "zh/recharts-platform-ranking/",
];
export const sdkTitles = [
  "Embedded analytics in Next.js with Drizzle or Prisma",
  "Next.js 嵌入式分析 SDK，复用 Drizzle 或 Prisma",
  "Multi-tenant dashboard sandbox with live SQL",
  "多租户看板沙盒，在线验证 SQL 与租户隔离",
  "FlashBoard vs Drizzle Cube on one Next.js app",
  "FlashBoard 与 Drizzle Cube 在同一个 Next.js 项目中的对照实测",
  "Recharts and PostgreSQL: filter before ranking the top 10",
  "Recharts 与 PostgreSQL，先筛选再计算前十名",
];
export const sdkDescriptions = [
  "Add a multi-tenant dashboard to your Next.js app. Reuse your PostgreSQL connection and login with FlashBoard’s open-source SDK. No separate BI server.",
  "在已有 Next.js 项目中一行接入嵌入式 BI。用开源 FlashBoard SDK 复用 Drizzle 或 Prisma、PostgreSQL 连接、登录和租户权限，无需单独部署 BI 服务。",
  "Run real SQLite queries, inspect bound SQL, filter 204 categories and revoke a simulated membership. No account or database setup.",
  "直接运行 SQLite 查询，查看参数绑定，筛选 204 个分类并模拟撤权。无需注册或安装数据库。",
  "Run two embedded analytics engines on the same Next.js SaaS Starter, Drizzle ORM connection and PostgreSQL activity log. Reproduce tenant isolation, revocation and SQL counts.",
  "在同一个 Next.js SaaS Starter 上复用 Drizzle ORM 和 PostgreSQL 活动表，实测两种嵌入式分析方案的权限隔离、撤权和 SQL 条数。",
  "Filter a Recharts leaderboard, preserve the right top 10 and reject stale results. A runnable Express and PostgreSQL example with bearer and cookie access.",
  "点击 Recharts 柱形图，按平台重算前十名。用可运行的 Express 和 PostgreSQL 示例复现排序错误、旧请求覆盖与访问权限变化。",
];
export const sdkVersion = "0.7.0";
const cli = "npx --yes @flash_board/sdk@" + sdkVersion;
export function SdkPage({
  zh,
  section = 0,
}: {
  zh: boolean;
  section?: number;
}) {
  if (!section) return <Install zh={zh} />;
  const base = zh ? "../../" : "../";
  return (
    <>
      <Header base={base} />
      <main
        data-sdk={zh ? "zh" : "en"}
        data-section={section}
        className="sb-page"
      >
        <div className="sdk-top">
          <a href={base + sdkPaths[Number(zh)]}>
            FlashBoard SDK &nbsp; / &nbsp;{" "}
            {section === 2
              ? zh
                ? "互动沙盒"
                : "Sandbox"
              : zh
                ? "工程实测"
                : "Field test"}
          </a>
          <a
            href={base + sdkPaths[section + Number(!zh)]}
            hrefLang={zh ? "en" : "zh-Hans"}
          >
            {zh ? "English" : "简体中文"} ↗
          </a>
        </div>
        {section === 2 ? (
          <Sandbox zh={zh} base={base} />
        ) : section === 6 ? (
          <PlatformRanking zh={zh} base={base} />
        ) : (
          <Comparison zh={zh} base={base} />
        )}
      </main>
      <Footer base={base} />
    </>
  );
}
function Install({ zh }: { zh: boolean }) {
  const t = (a: string, b: string) => (zh ? b : a);
  const base = zh ? "../../" : "../";
  const ready = useHydrated();
  const [prisma, setPrisma] = useState(false);
  const [revoked, revoke] = useState(false);
  const [selected, select] = useState(-1);
  const report = prisma
    ? ([
        [t("Owner", "所有者"), 1],
        [t("Admin", "管理员"), 2],
        [t("Member", "普通成员"), 5],
      ] as const)
    : ([
        [t("Sign in", "登录"), 14],
        [t("Password change", "修改密码"), 7],
        [t("Profile update", "更新资料"), 4],
      ] as const);
  const slug = prisma ? "/dashboard/paper/analytics" : "/dashboard/analytics";
  const repo =
    "https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/";
  return (
    <>
      <Header base={base} />
      <main data-sdk={zh ? "zh" : "en"} className="sdk-page">
        <section className="sdk-intro">
          <div className="sdk-top">
            <span>Next.js &nbsp; / &nbsp; PostgreSQL</span>
            <a
              href={base + sdkPaths[zh ? 0 : 1]}
              hrefLang={zh ? "en" : "zh-Hans"}
            >
              {t("简体中文", "English")} ↗
            </a>
          </div>
          <h1>
            {zh ? (
              <>
                <span>从业务查询</span>
                <wbr />
                <span>到交互式看板。</span>
              </>
            ) : (
              "From query to dashboard."
            )}
          </h1>
          <p>
            {t(
              "Use your Next.js login and existing queries. Keep Recharts or ECharts, or start with one built-in chart. No separate BI server.",
              "沿用 Next.js 登录和业务查询，保留已有的 Recharts 或 ECharts。也可以从一张内置图表开始，无需单独部署 BI 服务。",
            )}
          </p>
          <div className="sdk-command">
            <code>{cli} add</code>
            <Copy
              label={t("Copy SDK install command", "复制 SDK 安装命令")}
              value={cli + " add"}
            />
          </div>
          <small>
            {t(
              "Supported App Router projects · Node 22.13+ · npm",
              "适用于支持的 App Router 项目 · Node 22.13+ · npm",
            )}{" "}
            · <a href="#setup">{t("Check compatibility", "检查兼容性")} ↓</a> ·{" "}
            <a href="#installer-privacy">
              {t("Installer privacy", "安装隐私")}
            </a>
          </small>
          <div className="sb-links">
            <a href={base + sdkPaths[2 + Number(zh)]}>
              {t("Try the SDK sandbox", "试用 SDK 沙盒")} →
            </a>
            <a href={base + sdkPaths[4 + Number(zh)]}>
              {t("Compare Drizzle Cube", "对比 Drizzle Cube")} →
            </a>
          </div>
        </section>
        <QueryDemo zh={zh} />
        <h2 className="qd-next">
          {t("Check workspace access", "验证工作区权限")}
        </h2>
        <section
          className="sdk-lab"
          aria-busy={!ready}
          aria-label={t("Access simulation", "权限模拟")}
        >
          <div className="sdk-tools">
            <div>
              {["Drizzle", "Prisma"].map((name, i) => (
                <button
                  key={name}
                  disabled={!ready}
                  aria-pressed={prisma === !!i}
                  onClick={() => {
                    select(-1);
                    setPrisma(!!i);
                    revoke(false);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <button
              disabled={!ready}
              onClick={() => {
                revoke(!revoked);
                select(-1);
              }}
            >
              {revoked
                ? t("Restore access", "恢复权限")
                : t("Revoke access", "撤销权限")}
            </button>
          </div>
          <div className="sdk-board">
            <div className="sdk-results" aria-live="polite">
              <small>
                Paper &nbsp; / &nbsp;{" "}
                {prisma
                  ? t("Workspace members", "工作区成员")
                  : t("Your activity", "我的活动")}
              </small>
              {revoked ? (
                <div className="sdk-denied">
                  <strong>{t("Access denied", "无权查看")}</strong>
                  <p>
                    {t(
                      "The current membership no longer grants access. Previous results are cleared.",
                      "当前成员已失去权限，旧的查询结果已清空。",
                    )}
                  </p>
                </div>
              ) : (
                <>
                  <strong>
                    {selected < 0
                      ? report.reduce((sum, row) => sum + row[1], 0)
                      : report[selected][1]}
                  </strong>
                  {report.map(([label, value], i) => (
                    <button
                      key={label}
                      disabled={!ready}
                      aria-pressed={i === selected}
                      onClick={() => select(i === selected ? -1 : i)}
                    >
                      <span>{label}</span>
                      <i>
                        <b
                          style={{
                            width:
                              (value / Math.max(...report.map((r) => r[1]))) *
                                100 +
                              "%",
                          }}
                        />
                      </i>
                      <span>{value}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
            <div className="sdk-inspect">
              <span>{t("Next.js route", "Next.js 路由")}</span>
              <code>{slug}</code>
              <span>{t("Verified on the server", "服务端检查")}</span>
              <code>
                {prisma
                  ? "requireAuth() → Member"
                  : "getUser() → getTeamForUser()"}
              </code>
              <span>{t("Row scope", "行级范围")}</span>
              <code>
                {revoked
                  ? t("Query skipped", "已阻止查询")
                  : prisma
                    ? "workspaceId = $1"
                    : "team_id = $1 AND user_id = $2"}
              </code>
              <div className={revoked ? "is-denied" : ""} role="status">
                {revoked ? "403 · ACCESS_DENIED" : "200 · OK"}
              </div>
            </div>
          </div>
        </section>
        <p className="sdk-note">
          {t(
            "Interactive simulation with sample data. Select a bar, then revoke access. In your app the server verifies membership on every request.",
            "这是用示例数据模拟的权限变化。点击条形图，再撤销权限。实际应用会在每次请求时由服务端核对成员关系。",
          )}
        </p>
        <article id="setup">
          <h2>{t("Connect an existing query", "接入已有业务查询")}</h2>
          <pre>
            <code>{`${cli} inspect --json\n${cli} plan --query auto --diff --json\n${cli} add --query auto --expect "$DIGEST"`}</code>
          </pre>
          <p>
            {t(
              "Check bindings for a bounded Drizzle or Prisma read. The preview shows which login check, record ID and category the report will use. Set DIGEST to the reviewed digest. For multiple matches, replace auto in both commands with the same file.ts#export.",
              "在项目根目录运行。先从 bindings 找到有读取上限的 Drizzle 或 Prisma 查询。核对预览里的登录检查、行标识和分类字段，再把 digest 赋给 DIGEST。若有多个候选，请把两处 auto 都换成同一个 文件.ts#导出名。",
            )}
          </p>
          <p>
            <a
              href={
                zh
                  ? "https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README.zh-CN.md"
                  : "https://flashboard.mintlify.app/components#connect-one-reviewed-query"
              }
            >
              {t(
                "See a working membership query and its access rules →",
                "查看成员查询示例和权限规则 →",
              )}
            </a>
          </p>
          <h2 id="reuse">
            {t("Already have an orders query?", "已经有订单查询了？")}
          </h2>
          <p>
            {t(
              "Keep the function that lists orders for the signed-in team. Pass it to createQueryDashboard as load, along with the current membership check and your existing metrics. One read supplies all the panels.",
              "沿用现有的团队订单查询，把它作为 load 传给 createQueryDashboard，再接入当前成员权限检查和指标函数。一次读取就能为整张看板提供数据。",
            )}
          </p>
          <pre>
            <code>
              {
                '<Dashboard endpoint="/api/orders"\n  viewerKey={viewerKey} chartId="byRegion" />'
              }
            </code>
          </pre>
          <p>
            {t(
              "Remove chartId for the full dashboard. Choose East and open View records. The order contributes to revenue, but its cost is unknown. Margin for East stays undefined. Across all regions, 1,400 cents of profit on 10,000 cents of priced orders gives 14%.",
              "移除 chartId 显示完整看板。选中 East 后点 View records。该订单有收入，但成本未知，因此东区毛利率为空。全部地区中，已知成本的订单收入为 10,000 美分，毛利为 1,400 美分，毛利率为 14%。",
            )}
          </p>
          <p>
            {t(
              "Keep the endpoint scoped on the server. Expose only permitted detail columns. For more than 5,000 rows, aggregate in the database.",
              "在服务端限制数据范围，只开放允许查看的明细列。数据超过 5,000 行时，请在数据库中聚合。",
            )}
          </p>
          <div className="sb-links">
            <a href="https://github.com/NexusFox88/FlashBoard/tree/main/examples/business-queries">
              {t("Run the order example", "运行订单示例")} ↗
            </a>
            <a href={base + "components/dimension-filter/"}>
              {t("React dimension filter", "React 维度筛选器")} →
            </a>
            <a href={base + "integrations/"}>
              {t("Connect your stack", "查看应用集成")} →
            </a>
          </div>
          <h2>{t("What the command recognizes", "哪些项目可以一行接入")}</h2>
          <p>
            {t(
              "Run the command in the TypeScript package that owns app/ or src/app/. Start your app as usual and open the printed route. It uses your existing React 18.3 or 19 installation.",
              "在包含 app/ 或 src/app/ 的 TypeScript 包里运行命令，照常启动应用，打开输出的路径。沿用已有的 React 18.3 或 19。",
            )}
          </p>
          <h3>Drizzle · {t("Personal activity", "个人活动")}</h3>
          <p>
            <a href="https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361">
              Next.js SaaS Starter ↗
            </a>{" "}
            {t(
              "already records sign-ins. The generated activity report checks both the user and team. Even a colleague in the same team must not see your history.",
              "已经记录登录事件。生成的活动报表同时限制团队和用户，同一个团队中的其他人也看不到你的记录。",
            )}
          </p>
          <h3>Prisma · {t("Workspace membership", "工作区成员")}</h3>
          <p>
            <a href="https://github.com/reedsullivaan/nextjs-saas-starter/tree/3f64f71bb51eeb0f707676af4a2ea46c1b2052ca">
              NextAuth SaaS Starter ↗
            </a>{" "}
            {t(
              "uses a workspace slug. The server resolves it against the signed-in user’s owner or admin membership. Change the URL to another workspace and verify rejection with a non-member.",
              "通过路径指定工作区。后端核对当前登录用户是否为该工作区的所有者或管理员。请用非成员账号替换路径中的工作区，确认请求被拒绝。",
            )}
          </p>
          <h2>{t("Review before writing", "让 Agent 先预览再接入")}</h2>
          <pre>
            <code>{cli + " plan --diff --json"}</code>
          </pre>
          <p>
            {t(
              "Review the generated page, model and POST handler. Ask your coding agent to pass the returned digest to add --expect. If a project has custom permissions, export model and authorize from lib/flashboard.ts. Ambiguous access stops the install.",
              "核对页面、指标模型和 POST 处理函数，再让编程助手把返回的 digest 传给 add --expect。使用自定义权限时，在 lib/flashboard.ts 导出 model 和 authorize。权限不明确时，安装会停止。",
            )}
          </p>
          <p>
            {t(
              "The SDK runs parameterized queries inside your server. Keep a database timeout. Run add again to restore dependencies on a fresh checkout. Use undo to remove untouched files. Saved dashboards and iframes use the separate service.",
              "SDK 在你的后端执行参数化查询。请设置数据库超时。新环境构建前再执行 add 恢复依赖。undo 可撤销未修改的安装。托管看板和 iframe 仍需单独的服务。",
            )}
          </p>
          <p id="installer-privacy">
            {t(
              "At first use in a terminal, Enter shares tool usage, n declines and s skips once. Set DO_NOT_TRACK=1 to suppress the prompt and reporting. No viewer activity or query data is sent.",
              "首次在终端使用时，回车默认共享工具使用情况，输入 n 持续拒绝，s 跳过本次。设置 DO_NOT_TRACK=1 可关闭提示和上报。看板浏览行为和查询数据不会发送。",
            )}{" "}
            <a
              href={
                zh
                  ? "https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/README.zh-CN.md#安装工具的隐私设置"
                  : "https://flashboard.mintlify.app/cli#optional-usage-reporting"
              }
            >
              {t("Fields and controls", "字段和开关")}
            </a>
          </p>
          <h2>
            {t(
              "Add filters and drill-down to existing React charts",
              "给已有 React 图表增加筛选与下钻",
            )}
          </h2>
          <p>
            {t(
              "Use one headless hook for both Recharts and Apache ECharts. Select a region in either and check which orders contribute to margin.",
              "用同一个 Headless Hook 驱动 Recharts 和 Apache ECharts。在任意一张图选中地区，检查哪些订单计入了毛利率。",
            )}
          </p>
          <pre>
            <code>
              {
                'import { useAnalytics } from "@flash_board/sdk/headless";\n\nconst view = useAnalytics({ endpoint: "/api/report", viewerKey });\nconst pick = region => view.select("region", region);'
              }
            </code>
          </pre>
          <p>
            <a href="https://github.com/NexusFox88/FlashBoard/blob/main/examples/business-queries/charts.jsx">
              {t("See how both charts share state", "查看双图共享状态的实现")} →
            </a>
          </p>
          <div className="sdk-top">
            <a href={repo + t("README.md", "README.zh-CN.md")}>
              {t("Read the integration guide", "查看完整接入指南")} ↗
            </a>
            <a href="https://www.npmjs.com/package/@flash_board/sdk">npm ↗</a>
          </div>
        </article>
      </main>
      <Footer base={base} />
    </>
  );
}
