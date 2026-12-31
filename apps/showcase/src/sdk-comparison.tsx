import React, { useState } from "react";
const source =
  "https://github.com/NexusFox88/FlashBoard/tree/main/examples/nextjs-drizzle-comparison";
export function Comparison({ zh, base }: { zh: boolean; base: string }) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const [scope, select] = useState(2);
  const filters = [
    "team_id = 1",
    "user_id = 1",
    "team_id = 1 AND user_id = 1",
    "team_id = 1 AND user_id = 1 AND action = 'SIGN_IN'",
  ];
  return (
    <article className="sb-study">
      <h1>
        {t(
          "FlashBoard vs Drizzle Cube in one Next.js app",
          "在一个 Next.js 项目里对照 FlashBoard 和 Drizzle Cube",
        )}
      </h1>
      <p className="sb-lead">
        {t(
          "A team filter returns 26 events. So does a user filter. Both answers leak one row. Here’s how to catch that mistake in your own dashboard.",
          "按团队筛选得到 26 条，按用户筛选也得到 26 条。两种结果都多暴露了一行。如何在自己的看板上发现这个问题？",
        )}
      </p>
      <div className="sb-links">
        <a href={base + "nextjs-drizzle-comparison.tar.gz"} download>
          {t("Download the runnable test", "下载可运行案例")} ↓
        </a>
        <a href={source}>{t("Review the source", "查看源码")} ↗</a>
      </div>
      <h2>{t("Count the right rows first", "先确认哪些行属于当前用户")}</h2>
      <p>
        {t(
          "Alice is signed into Paper. Her teammate generated an event there. Alice also generated an event in Brook. This report must show only Alice’s activity in Paper. Select a predicate to inspect the expected counts in the fixture.",
          "Alice 登录了 Paper 工作区。她的同事在这里有一条活动，Alice 自己在另一个工作区 Brook 也有一条。报表只能展示 Alice 在 Paper 的活动。选择下方条件，查看测试数据的预期行数。",
        )}
      </p>
      <div className="sb-sql">
        <div className="sb-toggle">
          {[
            t("Team", "团队"),
            t("User", "用户"),
            t("Both", "两者同时满足"),
            t("Both + sign-ins", "再筛选登录"),
          ].map((s, i) => (
            <button
              key={s}
              aria-pressed={i === scope}
              onClick={() => select(i)}
            >
              {s}
            </button>
          ))}
        </div>
        <pre>
          {"SELECT count(*) FROM activity_logs\nWHERE " + filters[scope] + ";"}
        </pre>
        <div aria-live="polite">
          <strong>{[26, 26, 25, 14][scope]}</strong>
          {
            [
              t("Includes the teammate’s event.", "多了一条同事的记录。"),
              t("Includes an event from Brook.", "多了一条 Brook 的记录。"),
              t("Matches Alice in Paper.", "只有 Alice 在 Paper 的记录。"),
              t(
                "Only Alice’s sign-ins in Paper.",
                "只有 Alice 在 Paper 的登录记录。",
              ),
            ][scope]
          }
        </div>
      </div>
      <p>
        <a href={base + (zh ? "zh/" : "") + "sdk-sandbox/"}>
          {t(
            "Execute these scoped queries in the SDK sandbox",
            "在 SDK 沙盒里执行带权限条件的查询",
          )}{" "}
          →
        </a>
      </p>
      <h2>
        {t("Same host, different contracts", "共用宿主，分别定义权限和指标")}
      </h2>
      <p>
        {t(
          "Both routes call the same membership function and reuse one Drizzle client. FlashBoard declares two required scope fields. Drizzle Cube receives a security context and applies both equalities inside the cube. These are explicit choices in the example. Neither library infers the correct policy from the table.",
          "两个接口共用一个成员校验函数和 Drizzle 客户端。FlashBoard 在模型里声明两个必填的权限字段。Drizzle Cube 接收安全上下文，在模型里显式拼接两个等值条件。两种写法都需要开发者确定业务权限。",
        )}
      </p>
      <table>
        <thead>
          <tr>
            <th>{t("Signed-in check", "验证项")}</th>
            <th>FlashBoard 0.3.0</th>
            <th>Drizzle Cube 0.19.0</th>
          </tr>
        </thead>
        <tbody>
          {[
            [t("Events / actions", "事件数 / 操作种类"), "25 / 3"],
            [t("Sign-ins", "登录次数"), "14"],
            [t("Forged team or user filter", "伪造团队或用户筛选"), "400"],
            [t("Membership removed", "移除成员"), "403"],
            [t("After moving to Brook", "移至 Brook 后"), t("1 event", "1 条")],
            [
              t("204 actions, limit 1,000", "204 种操作，上限 1,000"),
              t("226 events", "226 条"),
            ],
            [t("Report SQL per request", "每次请求的报表 SQL"), "2"],
          ].map(([name, value]) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{value}</td>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {t(
          "The two totals share a SELECT. The breakdown needs its own GROUP BY. FlashBoard groups panels automatically. The Drizzle Cube route asks for two measures together and runs the two queries concurrently. Authentication statements are counted separately. HTTP 400 in the Cube example comes from the host’s Zod validation.",
          "两个汇总指标共用一条 SELECT，分类明细另用一条 GROUP BY。FlashBoard 自动合并兼容面板。Drizzle Cube 接口显式合并两个度量，并发请求汇总和明细。登录校验另计。Cube 示例的 400 来自宿主的 Zod 校验。",
        )}
      </p>
      <h2>
        {t("What changed with the filter?", "加入筛选后，耗时如何变化？")}
      </h2>
      <p>
        {t(
          "On 100,025 visible events, the faster route changed when we selected sign-ins. These are the two runs’ median HTTP times in milliseconds, rounded to one decimal. Both routes issued three identity queries and two report queries per request.",
          "在 100,025 条可见活动下，加入登录筛选后，两条路线的快慢发生了反转。表中是两轮 HTTP 耗时中位数，单位为毫秒，保留一位小数。每次请求两边都执行三条身份查询和两条报表查询。",
        )}
      </p>
      <table>
        <thead>
          <tr>
            <th>{t("Visible rows", "可见记录")}</th>
            <th>FlashBoard</th>
            <th>Drizzle Cube</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{t("All", "全部")} · 100,025</td>
            <td>24.4 / 25.4</td>
            <td>42.5 / 40.5</td>
          </tr>
          <tr>
            <td>{t("Sign-ins", "登录")} · 50,014</td>
            <td>16.1 / 16.4</td>
            <td>11.3 / 11.8</td>
          </tr>
        </tbody>
      </table>
      <p>
        {t(
          "Node 24 on Apple silicon, PostgreSQL 17.7, Next.js development server. On the 25-event fixture both routes were close to 5 ms. Query scheduling differs between these implementations, so run your own filters before choosing.",
          "环境为 Apple 芯片、Node 24、PostgreSQL 17.7 和 Next.js 开发服务器。只有 25 条记录时，两条路线都接近 5 毫秒。两种实现的查询调度方式不同，选型时建议用自己的筛选条件复跑。",
        )}
      </p>
      <h2>{t("Reproduce with PostgreSQL", "使用 PostgreSQL 复现")}</h2>
      <p>
        {t(
          "Use Node 24, npm, Bash and PostgreSQL 17 tools on your PATH, as a non-root user. Run in an empty folder. The script checks the starter archive, uses a temporary database on a private socket and opens Chromium against localhost.",
          "准备 Node 24、npm、Bash 和 PostgreSQL 17 命令行工具，使用普通用户在空目录执行。脚本校验 Starter 压缩包，用私有套接字上的临时数据库启动应用，随后用 Chromium 访问本机。",
        )}
      </p>
      <pre>
        curl -fLO
        https://nexusfox88.github.io/FlashBoard/nextjs-drizzle-comparison.tar.gz
        {"\n"}tar -xzf nextjs-drizzle-comparison.tar.gz{"\n"}bash run.sh
      </pre>
      <p>
        {t(
          "The test warms both routes, alternates request order and compares every response to expected values. It samples 20 requests per engine and filter on 25 visible events, then 32 on 100,025. The output includes median and p95 HTTP times. Development mode, local PostgreSQL and one request at a time make this unsuitable for ranking production throughput.",
          "预热两个接口后，测试交替交换请求顺序，逐次对账。每种引擎、每个筛选条件在 25 条可见记录下采样 20 次，在 100,025 条时采样 32 次。输出包含 HTTP 耗时中位数和 p95。开发模式、本机数据库和单请求环境无法代表生产吞吐量。",
        )}
      </p>
      <h2>{t("Which approach fits your app?", "如何选择？")}</h2>
      <p>
        {t(
          "Try FlashBoard when the model, authorization adapter and React panels should ship together. Choose the Cube approach here when your app already owns the charts and you want to compose the queries in Drizzle. For a single fixed count, keep the direct SQL above as a third option.",
          "希望将模型、权限适配和 React 看板一起交付，可以试 FlashBoard。已有自己的图表，想在 Drizzle 中自行组合查询，可以选这里的 Cube 方案。如果只需要一个固定计数，也可以直接采用上面的 SQL。",
        )}
      </p>
      <p>
        {t(
          "This example was built by FlashBoard maintainers with synthetic data. It tests these two implementations only.",
          "本示例由 FlashBoard 维护者使用合成数据搭建，结论限于这里的两套实现。",
        )}
      </p>
      <div className="sb-links">
        <a
          href={
            source.replace("/tree/", "/blob/") +
            "/overlay/app/api/flashboard/route.ts"
          }
        >
          FlashBoard ↗
        </a>
        <a
          href={
            source.replace("/tree/", "/blob/") +
            "/overlay/app/api/cube/route.ts"
          }
        >
          Drizzle Cube ↗
        </a>
        <a href="https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361">
          Next.js SaaS Starter ↗
        </a>
        <a href={base + "compare/"}>
          {t("Compare other BI options", "比较其他 BI 方案")} →
        </a>
        <a href={base + "compare/in-house/"}>
          {t("Build a custom report", "自研报表的取舍")} →
        </a>
      </div>
    </article>
  );
}
