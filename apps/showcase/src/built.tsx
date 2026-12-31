import React from "react";
import { Header, Footer } from "./showcase";

export const builtPaths = [
  "built-with-flashboard/",
  "zh/built-with-flashboard/",
];
export const builtTitles = [
  "Relay · AI usage dashboard for React and PostgreSQL",
  "Relay · 用 React 和 PostgreSQL 做多租户 AI 用量看板",
];
export const builtDescriptions = [
  "Build a multi-tenant AI usage dashboard with Vercel AI SDK, React and PostgreSQL. See how Pulsix Grid handles repeated meter readings.",
  "用 Vercel AI SDK 记录模型调用，在 PostgreSQL 核对重复投递，用 React 展示用量。另看 Pulsix Grid 如何区分夏令时结束时重复出现的读数。",
];
export function Built({ zh }: { zh: boolean }) {
  const base = zh ? "../../" : "../";
  const t = (a: string, b: string) => (zh ? b : a);
  const source = "https://github.com/NexusFox88/relay-ai-usage-dashboard";
  return (
    <>
      <Header base={base} />
      <main className="built" id="relay">
        <div className="built-label">
          <span>Built with FlashBoard</span>
          <a href="#chatwoot">Chatwoot ↓</a>
          <a href="#pulsix-grid">Pulsix Grid ↓</a>
          <a
            href={base + builtPaths[zh ? 0 : 1]}
            hrefLang={zh ? "en" : "zh-Hans"}
          >
            {t("简体中文", "English")} ↗
          </a>
        </div>
        <h1>
          Relay
          <span>{t("AI usage dashboard for React", "多租户 AI 用量看板")}</span>
        </h1>
        <p className="built-intro">
          {t(
            "Your model ran once. The usage event arrived twice. See which number changes, then trace it back to one request in PostgreSQL.",
            "模型只调用了一次，用量记录却送达了两次。打开看板重放事件，再回到 PostgreSQL 核对，看看哪一个数字应该变。",
          )}
        </p>
        <div className="built-actions">
          <a href={base + "relay/"}>
            {t("Try the dashboard", "打开交互演示")} ↗
          </a>
          <a download href={base + "relay/relay.tar.gz"}>
            {t("Download app", "下载完整应用")} ↓
          </a>
          <a href={source}>GitHub ↗</a>
        </div>
        <video
          controls
          playsInline
          preload="none"
          width="1600"
          height="1000"
          poster={base + "relay/poster.jpg"}
          src={base + "relay/demo.mp4"}
          aria-label={t("Replay a simulated event", "重放模拟用量事件")}
        >
          {["en", "zh"].map((lang) => (
            <track
              key={lang}
              kind="captions"
              label={lang === "en" ? "English" : "中文"}
              srcLang={lang}
              src={base + "relay/" + lang + ".vtt"}
              default={zh && lang === "zh"}
            />
          ))}
        </video>
        <p className="built-caption">
          {t(
            "A reference app by FlashBoard. The browser demo uses synthetic events and sample rates. The download runs a real model through AI SDK.",
            "FlashBoard 团队制作的参考应用。在线演示使用模拟数据和示例单价，下载版通过 AI SDK 调用真实模型。",
          )}
        </p>
        <article>
          <h2>{t("One call, two deliveries", "一次调用，两次投递")}</h2>
          <p>
            {t(
              "In Northstar, choose Swift and click Simulate request. At $2 per million input tokens and $8 per million output tokens, 24,000 in and 4,000 out add exactly $0.08. Now click Replay event.",
              "在 Northstar 选择 Swift，点击 Simulate request。每百万输入、输出 token 的示例单价分别为 2 和 8 美元。输入 24,000、输出 4,000，合计 0.08 美元。再点 Replay event。",
            )}
          </p>
          <table>
            <thead>
              <tr>
                {[
                  t("Northstar", "操作"),
                  t("Deliveries", "投递"),
                  t("Calls", "调用"),
                  t("Estimate", "估算"),
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                [t("Start", "初始"), 116, 116, "$17.23"],
                [t("New request", "发起请求"), 117, 117, "$17.31"],
                [t("Replay", "重复投递"), 118, 117, "$17.31"],
              ].map((row) => (
                <tr key={row[0]}>
                  {row.map((x, i) => (
                    <td key={i}>{x}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {t(
              "Open the event log. The top two rows share an ID. A second inference would need a fresh ID, even for identical text. Never deduplicate prompts.",
              "日志最上面的两行具有相同 ID。即使提示词完全一样，第二次推理也必须分配新 ID。按提示词去重会漏算。",
            )}
          </p>
          <h2>{t("Start with a local sample", "在本地试用")}</h2>
          <p>
            {t(
              "Use Node 22+ and a new directory. Open 127.0.0.1:4296. The sample needs no keys or database.",
              "使用 Node 22+ 和一个新目录，打开 127.0.0.1:4296。模拟模式无需密钥和数据库。",
            )}
          </p>
          <pre>
            <code>npm create @flash_board/relay@latest my-relay</code>
          </pre>
          <h2>{t("Run it with your model", "用自己的模型跑通")}</h2>
          <p>
            {t(
              "Use Node.js 24, Docker Compose and a running Ollama server with qwen3:4b-instruct installed. The local launcher creates a dedicated PostgreSQL 17 volume and two random passwords.",
              "准备 Node.js 24、Docker Compose 和已装好 qwen3:4b-instruct 的 Ollama。启动脚本会创建独立的 PostgreSQL 17 数据卷，并生成两个随机密码。",
            )}
          </p>
          <pre>
            <code>{"cd my-relay && npm run local"}</code>
          </pre>
          <p>
            {t(
              "Sign in as alex. Send a prompt, replay the delivery and inspect its cost. Open another browser profile as sam. Revoke access in the first window. The next server read is denied and the open report clears on refresh.",
              "以 alex 登录并发起请求，重放投递，查看费用计算过程。在另一个浏览器配置中以 sam 登录。由 alex 撤销权限，下一次读取即被服务器拒绝，已打开的看板会在刷新时清空。",
            )}
          </p>
          <p>
            <a href={source + (zh ? "/blob/main/README.zh-CN.md" : "#readme")}>
              {t(
                "External PostgreSQL, pricing and verification",
                "外部 PostgreSQL、费率配置与验收",
              )}{" "}
              →
            </a>
          </p>
          <p>
            <a href="https://www.npmjs.com/package/@flash_board/usage">
              {t(
                "Track final usage from AI SDK, OpenAI, Anthropic or LiteLLM",
                "接入 AI SDK、OpenAI、Anthropic 或 LiteLLM 的最终用量",
              )}{" "}
              →
            </a>
          </p>
          <h2>
            {t("Track usage in a Next.js route", "在 Next.js 里记录真实用量")}
          </h2>
          <p>
            {t(
              "The Next.js example checks Better Auth membership before starting inference. It reserves a request ID in PostgreSQL and reads totalUsage once the AI SDK stream finishes. A retry cannot start another model call with that ID.",
              "Next.js 示例在请求模型前检查 Better Auth 成员资格，先在 PostgreSQL 预留请求 ID，再从 AI SDK 的流式结束事件中读取 totalUsage。用同一 ID 重试不会重复调用模型。",
            )}
          </p>
          <p>
            <a href="https://github.com/NexusFox88/nextjs-ai-usage-dashboard#local-inference">
              {t(
                "Run the Next.js example with Ollama",
                "用 Ollama 运行 Next.js 示例",
              )}{" "}
              →
            </a>
          </p>
          <h2>{t("Have usage data already?", "已经有用量数据？")}</h2>
          <p>
            {t(
              "Use the standalone report. Your server checks membership and sends only one workspace’s rows. The component receives no database credentials.",
              "直接安装独立组件。由后端校验成员身份，只返回当前工作区的数据。组件无需数据库凭证。",
            )}
          </p>
          <pre>
            <code>{"npm install @flash_board/ai-usage@0.1.1"}</code>
          </pre>
          <p>
            <a href={base + "templates/ai-usage/#install"}>
              {t("Copy the React example", "复制 React 接入代码")} →
            </a>{" "}
            · <a href={base + "relay/relay.tar.gz.sha256"}>SHA-256</a>
          </p>
        </article>
        <article id="node-sdk" aria-labelledby="node-sdk-title">
          <div className="built-label">
            <span>Node.js SDK · {t("Support analytics", "工单分析")}</span>
            <a
              href={base + builtPaths[zh ? 0 : 1] + "#node-sdk"}
              hrefLang={zh ? "en" : "zh-Hans"}
            >
              {t("中文 SDK 示例", "SDK example in English")} ↗
            </a>
          </div>
          <p>
            <a href={base + (zh ? "zh/" : "") + "nextjs-embedded-analytics/"}>
              {t(
                "Add a Next.js dashboard with Drizzle or Prisma",
                "给 Drizzle 或 Prisma 项目一行接入 Next.js 看板",
              )}{" "}
              →
            </a>
          </p>
          <h2 id="node-sdk-title">
            {t(
              "What share of requests did we automate?",
              "有多少工单由系统自动处理？",
            )}
          </h2>
          <p>
            {t(
              "Discord had one automated reply in eight assessed requests. Slack had two in two. One widget request is still waiting for assessment. Across all 11 requests, the automation rate is 3 out of 10, or 30%.",
              "Discord 的 8 条已评估工单里有 1 条自动处理，Slack 的两条均自动处理。另有一条来自网站的工单尚未评估。共收到 11 条，自动处理率按已评估的工单计算，为 3 ÷ 10 = 30%。",
            )}
          </p>
          <p>
            {t(
              "Run this sample with Node 24 in an empty folder. It opens SQLite in memory, filters to Slack and revokes the viewer’s access. The last request should return 403.",
              "在空目录用 Node 24 试跑。示例用内存 SQLite 计算指标，筛选 Slack，再撤销查看权限。最后一次请求应返回 403。",
            )}
          </p>
          <pre>
            <code>
              {
                "npm install @flash_board/sdk@0.7.0\nnode node_modules/@flash_board/sdk/demo.mjs"
              }
            </code>
          </pre>
          <p>
            {t(
              "In your app, connect your existing pool and membership check to a server route. React receives only the results. No separate BI service is required.",
              "在应用后端接入已有连接池和成员权限检查。React 只接收查询结果，无需单独部署 BI 服务。",
            )}
          </p>
          <p>
            <a
              href={
                "https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/" +
                t("README.md", "README.zh-CN.md")
              }
            >
              {t("Connect PostgreSQL and React", "接入 PostgreSQL 和 React")} →
            </a>
          </p>
        </article>
        <article id="chatwoot" aria-labelledby="chatwoot-title">
          <div className="built-label">
            <span>
              Chatwoot · {t("App by FlashBoard", "FlashBoard 维护的集成")}
            </span>
            <a
              href={base + builtPaths[zh ? 0 : 1] + "#chatwoot"}
              hrefLang={zh ? "en" : "zh-Hans"}
            >
              {t("Read in Chinese", "Read in English")} ↗
            </a>
          </div>
          <h2 id="chatwoot-title">
            {t(
              "Which orders belong to this conversation?",
              "这位客户有哪些订单？",
            )}
          </h2>
          <p>
            {t(
              "Alex wants to check a payment. Open Order history in Chatwoot to see two orders worth $160. Filter to paid and the total drops to $120. The remaining $40 is pending.",
              "Alex 来问付款进度。在 Chatwoot 会话里打开 Order history，可以看到两笔订单共 160 美元。筛选 paid 后，已付金额为 120 美元，另有 40 美元待付。",
            )}
          </p>
          <table>
            <thead>
              <tr>
                <th>{t("Conversation", "当前会话")}</th>
                <th>{t("Orders", "订单数")}</th>
                <th>{t("Order value", "订单总额")}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Alex Stone</td>
                <td>2</td>
                <td>$160</td>
              </tr>
              <tr>
                <td>Mina Chen</td>
                <td>1</td>
                <td>$315</td>
              </tr>
              <tr>
                <td>Sam Hill</td>
                <td>0</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
          <p>
            {t(
              "The sample includes a $9,900 order for the same contact ID in another account. The app checks the agent’s access with Chatwoot and scopes PostgreSQL queries to both IDs before displaying the report.",
              "演示库还放了一笔 9,900 美元的订单。它和 Alex 的联系人编号相同，却属于另一个账号。应用先通过 Chatwoot 核验坐席权限，再用账号和联系人两个编号限制 PostgreSQL 查询范围。",
            )}
          </p>
          <pre>
            <code>npx --yes @flash_board/chatwoot@0.1.0 demo</code>
          </pre>
          <p>
            {t(
              "Use Node 22.20+ and Docker Compose. The command starts a local inbox with synthetic orders. Sign in and use the pairing code printed in your terminal.",
              "需要 Node 22.20+ 和 Docker Compose。运行命令会在本机启动带合成订单的客服收件箱，登录后使用终端显示的一次性配对码。",
            )}
          </p>
          <p>
            <a
              href={
                "https://github.com/NexusFox88/FlashBoard/blob/main/integrations/chatwoot/" +
                (zh ? "README.zh-CN.md" : "README.md")
              }
            >
              {t("Connect your order database", "接入自己的订单库")} ↗
            </a>
            {" · "}
            <a href="https://www.npmjs.com/package/@flash_board/chatwoot">
              npm ↗
            </a>
          </p>
        </article>
        <article id="pulsix-grid" aria-labelledby="meter-title">
          <div className="built-label">
            <span>Pulsix Grid · {t("Component reuse", "组件源码复用")}</span>
            <a
              href={base + builtPaths[zh ? 0 : 1] + "#pulsix-grid"}
              hrefLang={zh ? "en" : "zh-Hans"}
            >
              {t("中文案例", "Case in English")} ↗
            </a>
          </div>
          <h2 id="meter-title">
            {t(
              "Which 1 a.m. did the meter record?",
              "电表记录的是哪一个凌晨一点？",
            )}
          </h2>
          <p>
            {t(
              "When Chicago turns its clocks back, the day has 100 quarter-hour readings. Two start at 1 a.m. A table keyed by local clock time alone would lose one of them.",
              "芝加哥夏令时结束那天，电表每 15 分钟记录一次，全天有 100 条读数。凌晨一点出现两次，只用当地钟点做唯一键，就会丢掉其中一条。",
            )}
          </p>
          <details open>
            <summary>
              {t(
                "Interval data · 2 of 100 readings",
                "分时数据 · 节选 100 条中的 2 条",
              )}
            </summary>
            <table>
              <caption>
                {t(
                  "Illustrative data · Chicago · Nov 1, 2026",
                  "模拟读数 · 芝加哥 · 2026 年 11 月 1 日",
                )}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("Start", "开始时间")}</th>
                  <th scope="col">{t("Avg kW", "平均 kW")}</th>
                  <th scope="col">{t("Import kWh", "用电量 kWh")}</th>
                  <th scope="col">{t("Quality", "来源")}</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["01:00 CDT", 0, t("Actual", "实测")],
                    ["01:00 CST", 4.8, t("Estimated", "估算")],
                  ] as const
                ).map(([time, kw, quality]) => (
                  <tr key={time}>
                    <th scope="row">{time}</th>
                    <td>{kw}</td>
                    <td>{kw / 4}</td>
                    <td>{quality}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <p>
            {t(
              "The first interval has a measured zero. An hour later, the estimated average of 4.8 kW over 15 minutes gives 1.2 kWh. Pulsix Grid uses the chart’s existing readings and quality flags for the table, so opening it needs no second query.",
              "第一段实测用电量为零。一小时后，第二段的估算平均功率为 4.8 kW，乘以四分之一小时，得到 1.2 kWh。Pulsix Grid 的表格直接读取图表已有的数值和估算标记，展开时无需再次查询。",
            )}
          </p>
          <p>
            {t(
              "Pulsix Grid merged a table adapted from FlashBoard’s MIT-licensed ResultView into its meter panel. The panel runs without a FlashBoard package or server.",
              "Pulsix Grid 已将改自 FlashBoard ResultView 的表格合入电表面板。该实现复用 MIT 许可的组件源码，无需安装 FlashBoard 包或部署服务。",
            )}
          </p>
          <p>
            <a href="https://github.com/Zebrix-Group/pulsix-grid/pull/33">
              {t("Merged PR #33", "合并记录 #33")} ↗
            </a>
            {" · "}
            <a href="https://github.com/Zebrix-Group/pulsix-grid/blob/08299640c183c966d42414605ab1ad46a9d9e89b/web/MeterPanel.tsx#L81-L135">
              {t("Table source", "表格源码")} ↗
            </a>
            {" · "}
            <a href="https://github.com/Zebrix-Group/pulsix-grid/blob/08299640c183c966d42414605ab1ad46a9d9e89b/web/MeterPanel.tsx#L253-L265">
              {t("Shared data", "数据复用")} ↗
            </a>
          </p>
        </article>
      </main>
      <Footer base={base} />
    </>
  );
}
