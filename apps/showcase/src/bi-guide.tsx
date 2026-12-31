import React from "react";
import { Header, Footer } from "./showcase";
import { repo, docs } from "./content";

export const guidePaths = [
  "agent-friendly-embedded-bi/",
  "zh/agent-friendly-embedded-bi/",
];
export const guideTitles = [
  "Open-source embedded BI for coding agents",
  "Agent 友好的开源嵌入式 BI 怎么选？",
];
export const guideSummaries = [
  "We created dashboards over MCP in FlashBoard, Apache Superset and Metabase, then tested two tenants against four PostgreSQL orders. Reproduce the queries and compare access rules.",
  "实测 FlashBoard、Apache Superset 和 Metabase 的自托管版本。通过 MCP 创建看板，再用同一份 PostgreSQL 订单验证两家租户的收入与筛选结果，附 SQL 和接入方法。",
];
export const lab = repo + "/tree/main/examples/tenant-query";
const engines = [
  {
    name: "FlashBoard",
    version: "0.8.1",
    tool: "flashboard_dashboard_create",
    args: "{ input: dashboardDefinition }",
    link: docs + "mcp-integration",
    en: "Pass a definition with the metric, charts and region filter. The host signs an embed session with a tenant row filter. We queried the saved revenue chart with the viewer client, including the authorized origin.",
    zh: "把指标、图表和地区筛选器写入看板定义。宿主后端为已登录用户签发带租户行级条件的会话。我们从获准来源使用查看者客户端查询了刚创建的收入图表。",
    rule: 'rowFilters: [{ field: "tenant", op: "eq", value: verifiedTenant }]',
  },
  {
    name: "Apache Superset",
    version: "6.1.0",
    tool: "generate_dashboard",
    args: '{ request: { chart_ids: [chartId], dashboard_title: "Sales" } }',
    link: "https://superset.apache.org/admin-docs/configuration/mcp-server/",
    en: "Supply an existing chart ID. The new dashboard starts unpublished. For the separate data check we signed guest tokens, resolved the guest rules in a request and queried the physical dataset with SqlaTable.query. The chart and the dataset use the same saved SUM metric.",
    zh: "先保存图表，再传入图表 ID。生成的看板默认未发布。数据测试单独进行，在请求中解析签名访客令牌的行级规则，再用 SqlaTable.query 查询实体表。图表和数据测试使用同一条 SUM 指标。",
    rule: 'rls = [{"clause": clauses[verified_tenant]}]',
  },
  {
    name: "Metabase",
    version: "OSS 0.66.3",
    tool: "dashboard_write",
    args: '{ method: "create", name: "Sales", ops: [{ op: "add_card", id: -1, card_id: questionId }] }',
    link: "https://www.metabase.com/docs/latest/ai/mcp",
    en: "Add a saved SQL question to a dashboard. We queried that question through its guest endpoint with tenant locked in the signed token and region editable. This checks the question alone. When embedding a whole dashboard, check the parameter mapping on every card.",
    zh: "把保存的 SQL 问题加到新看板。我们用访客接口查询这个问题，令牌锁定租户，地区允许修改。结果只覆盖这个问题。嵌入整个看板时，还需逐张确认卡片都连接了正确的参数。",
    rule: "WHERE tenant={{tenant}} [[AND region={{region}}]]",
  },
];

export function BiGuide({ zh }: { zh: boolean }) {
  const base = zh ? "../../" : "../";
  const i = zh ? 1 : 0;
  const pick = (en: string, cn: string) => (zh ? cn : en);
  return (
    <>
      <Header base={base} />
      <main className="bi-study">
        <div className="bi-byline">
          <span>
            {pick("Engineering · Embedded BI", "工程实测 · 嵌入式 BI")}
          </span>
          <a href={base + guidePaths[1 - i]} hrefLang={zh ? "en" : "zh-Hans"}>
            {zh ? "English" : "简体中文"} ↗
          </a>
        </div>
        <h1>{guideTitles[i]}</h1>
        <p className="bi-lede">{guideSummaries[i]}</p>
        <p>
          {pick(
            "All three self-hosted editions saved a dashboard through MCP. Pick FlashBoard for a dashboard definition in your application repository, Superset to reuse a catalog of charts, or Metabase to assemble saved questions. The important difference is where you bind the viewer’s identity.",
            "三个自托管版本都能通过 MCP 创建看板。想随应用代码一起审查看板定义，可以选 FlashBoard。已有图表库，可以先看 Superset。业务人员维护了大量 SQL 问题，可以先看 Metabase。接入时，最值得核对的是用户身份在哪一步限制查询。",
          )}
        </p>
        <p className="bi-meta">
          {pick(
            "By the FlashBoard maintainers · 29 December 2026",
            "FlashBoard 维护者撰写 · 2026 年 12 月 29 日",
          )}
        </p>
        <h2>
          {pick(
            "One filter, two different answers",
            "相同的筛选条件，两个不同的结果",
          )}
        </h2>
        <p>
          {pick(
            "Acme and Beta each have one US order and one UK order. Both use the same read-only PostgreSQL 17 account. A US filter alone returns $10,600. Acme should see only $2,600. Switch the tenant and the answer should become $8,000.",
            "Acme 与 Beta 在美国和英国各有一笔订单。三款产品共用一个能读取四行数据的 PostgreSQL 17 只读账号。单独筛选美国会得到 10,600 美元。Acme 应该只能看到 2,600 美元，切换到 Beta 后应该看到 8,000 美元。",
          )}
        </p>
        <figure>
          <figcaption>
            {pick("Revenue by tenant · USD", "按租户核对收入 · 美元")}
          </figcaption>
          <table>
            <thead>
              <tr>
                <th scope="col">{pick("Query path", "查询路径")}</th>
                <th scope="col">Acme</th>
                <th scope="col">Beta</th>
              </tr>
            </thead>
            <tbody>
              {engines.map((e) => (
                <tr key={e.name}>
                  <th scope="row">
                    {e.name}
                    <small>{e.version}</small>
                  </th>
                  {[
                    [4000, 2600],
                    [9000, 8000],
                  ].map(([all, us]) => (
                    <td key={all}>
                      <strong>{"$" + all.toLocaleString("en-US")}</strong>
                      <span>US {"$" + us.toLocaleString("en-US")}</span>
                      <div className="bi-rail" aria-hidden>
                        <i style={{ width: all / 90 + "%" }}>
                          <b style={{ width: (us / all) * 100 + "%" }} />
                        </i>
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {pick(
              "Each cell shows all regions, then US only. The dark segment shows the US share. All twelve amounts matched the SQL reference.",
              "每格先列全部地区，再列美国。深蓝表示美国收入，浅蓝表示其余收入。12 个金额均与基准 SQL 一致。",
            )}
          </p>
        </figure>
        <details open>
          <summary>{pick("Run the reference query", "运行基准查询")}</summary>
          <pre>
            <code>{`WITH orders(tenant, region, amount) AS (
  VALUES ('acme','US',2600), ('acme','GB',1400),
         ('beta','US',8000), ('beta','GB',1000)
)
SELECT tenant, SUM(amount) AS total,
       SUM(amount) FILTER (WHERE region = 'US') AS us
FROM orders GROUP BY tenant ORDER BY tenant;`}</code>
          </pre>
        </details>
        <p>
          <a href={lab}>
            {pick(
              "Reproduce all three paths with the same database",
              "在同一个数据库中复现三条查询路径",
            )}{" "}
            ↗
          </a>
        </p>
        <h2>
          {pick(
            "What can a coding agent actually create?",
            "编程助手究竟能创建什么？",
          )}
        </h2>
        <p>
          {pick(
            "We called tools/list and tools/call with an author identity on each server. Below are the argument shapes and the corresponding viewer rule. Replace IDs with your own. Resolve the tenant from verified membership on the backend. For SQL rules, select from fixed clauses.",
            "我们用作者身份分别调用了三个服务的 tools/list 和 tools/call。下方展示创建工具、参数结构和对应的查看权限。替换示例 ID 后，由后端根据已验证的组织成员关系确定租户。SQL 条件只能从预先定义的规则中选择。",
          )}
        </p>
        {engines.map((e) => (
          <section key={e.name}>
            <h3>
              {e.name} <a href={e.link}>{e.tool} ↗</a>
            </h3>
            <p>{zh ? e.zh : e.en}</p>
            <pre>
              <code>
                {e.args +
                  "\n\n" +
                  (zh ? "// 查看者条件" : "// Viewer rule") +
                  "\n" +
                  e.rule}
              </code>
            </pre>
          </section>
        ))}
        <h2>{pick("Where the comparison stops", "这次验证的边界")}</h2>
        <p>
          {pick(
            "Dashboard creation and viewer queries were separate tests. We used stdio for FlashBoard, an in-process FastMCP client for Superset, and local HTTP with OAuth for Metabase. We did not compare editor quality, model accuracy, browser isolation or performance. Matching totals alone cannot prove that every export or drill path respects tenant isolation.",
            "创建看板和查看者查询是两项独立测试。FlashBoard 使用 stdio，Superset 使用进程内 FastMCP 客户端，Metabase 使用本地 HTTP 与 OAuth。没有评测编辑器、模型准确率、浏览器隔离或性能。金额正确也不足以证明导出与下钻的每条路径都能隔离租户。",
          )}
        </p>
        <p>
          {pick(
            "Before deploying, repeat the test after removing a member. Try the old session, the CSV export and a second tab. Start with the ",
            "上线前，移除一名成员，分别检查旧会话、CSV 导出和另一个标签页。可继续运行 ",
          )}
          <a href={base + "templates/customer-portal/#postgres"}>
            {pick("FlashBoard revocation example", "FlashBoard 撤权示例")}
          </a>
          {pick(" or inspect the ", "，或查看 ")}
          <a href={base + "embedded-analytics-mcp/"}>
            {pick("MCP setup", "MCP 接入方法")}
          </a>
          {pick(".", "。")}
        </p>
        <h2>
          {pick(
            "Can the dashboard run inside Next.js?",
            "看板能直接在 Next.js 里运行吗？",
          )}
        </h2>
        <p>
          {pick(
            "Yes. A server route can check membership on each request and use the app’s existing database connection. To see what happens when a member loses access, ",
            "可以。服务端路由在每次请求时检查成员资格，再复用应用的数据库连接。先在 ",
          )}
          <a href={base + (zh ? "zh/" : "") + "sdk-sandbox/"}>
            {pick(
              "revoke access in the SQLite sandbox",
              "SQLite 沙盒里模拟撤权",
            )}
          </a>
          {pick(
            ". For PostgreSQL, compare ",
            "，观察权限失效后还有没有查询发往数据库。再看 ",
          )}
          <a href={base + (zh ? "zh/" : "") + "flashboard-vs-drizzle-cube/"}>
            {pick(
              "FlashBoard and Drizzle Cube on the same Next.js app",
              "FlashBoard 和 Drizzle Cube 的 Next.js 对照实测",
            )}
          </a>
          {pick(
            ". Both use the same login check and Drizzle connection.",
            "。两个方案共用同一套登录校验和 Drizzle 连接，查询同一张 PostgreSQL 活动表。",
          )}
        </p>
      </main>
      <Footer base={base} />
    </>
  );
}
