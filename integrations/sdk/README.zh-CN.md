# 在现有 Node.js 应用中加入看板

[English](https://github.com/NexusFox88/FlashBoard/tree/main/integrations/sdk) · [指标模型](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/example.mjs) · [SQLite 示例](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/demo.mjs)

已有数据库连接池、登录和工作区权限时，可以在应用的后端直接执行 FlashBoard 查询。SDK 不监听端口，不创建连接池，也不需要 FlashBoard 的管理令牌。浏览器只接收图表结果。

## 从应用已有的订单查询开始

如果应用已经能按团队读出一批订单，可以直接沿用查询和指标函数。SDK 逐行核对所属团队，按用户选择筛选和分组，一次读取为所有图表提供数据。[运行订单对账示例](https://github.com/NexusFox88/FlashBoard/tree/main/examples/business-queries)。

```js
import { createQueryDashboard } from "@flash_board/sdk";
import { membership, listOrders, revenue } from "./orders.js";

export const report = createQueryDashboard(
  {
    scope: ["team"],
    key: ["id"],
    dimensions: [{ field: "region", type: "string", filterable: true }],
    metrics: { revenue }, // 返回数值、十进制字符串或 null
    charts: [
      { id: "total", type: "metric", title: "Sales", metric: "revenue" },
      {
        id: "markets",
        type: "bar",
        title: "By region",
        metric: "revenue",
        dimension: "region",
        details: ["id", "amount"],
      },
    ],
  },
  {
    authorize: membership, // 按当前会话返回 { team: 已核实的团队 ID } 或 null
    load: ({ scope, limit, signal }) => listOrders(scope.team, limit, signal),
  },
);
```

在应用的 POST 路由里返回 `report.handle(request, verifiedViewer)`。也可以在后端调用 `report.run(verifiedViewer, { chartId: "markets" })`。先渲染 `<Dashboard endpoint="/api/report" viewerKey={viewerKey} chartId="markets" />`，移除 `chartId` 就能显示完整看板。选择柱子后点 **View records** 查看筛选后的记录。一个端点上的所有图表应面向同一权限群体，图表 ID 只控制显示。`viewerKey` 随用户和工作区变化，不能包含密钥。

- 用 Next.js 的 `add` 接入时，从 `lib/flashboard.ts` 导出 `model`（第一个参数）、`authorize` 和 `load`。从当前服务端会话读取成员权限。不要同时导出 `execute`。手写 TypeScript 时可指定 `createQueryDashboard<Viewer, Order>`。
- `load({ scope, filters, signal, limit }, viewer)` 必须按全部权限条件读取扁平记录，并把 `limit`（5,001）传给查询。超过 5,000 行时 SDK 返回 `TOO_MANY_ROWS`，避免将截断的数据当作总计。可以把已验证的筛选条件交给数据库，SDK 会再次检查。大表应使用数据库聚合。由宿主控制只读访问和数据库超时。
- 业务键使用稳定字符串或安全整数。完全相同的重复记录只计一次，同键数据冲突会返回 `CONFLICTING_FACT`。将驱动返回的对象转成标量，日期使用 ISO 日历日。维度支持字符串、数字、布尔值和日期。开启 `filterable` 可做等值筛选，数字和日期还支持 `gte` 和 `lt`。
- 指标是同步纯函数，按筛选后的数据或各组的只读记录计算。比率要使用符合条件的合计，区分零值和未知值。明细包含筛选后被指标公式排除的记录，`details` 只能列出允许展示的列。请求 `{"drill":{"chartId":"markets","index":0},"filters":[{"field":"region","op":"eq","value":"East"}]}` 按业务键排序，每页最多 50 条。每次翻页会重新鉴权并读取当前数据。

访问被拒绝时，React 视图会清除结果、用户选择和已打开的明细。权限恢复后，点 **Refresh** 回到报表，只保留宿主传入的筛选条件。

## 在已有项目中找到查询

在应用包根目录运行 `npx --yes @flash_board/sdk@0.7.0 inspect --json`。CLI 使用 Babel 静态解析 JavaScript 和 TypeScript，列出导出函数的文件、行号、参数、声明类型提示和数据库操作。调用 Prisma `findMany` 的路由和 Drizzle 查询都可以出现在结果中。扫描不会导入项目模块，也不输出函数体或默认值。

请在本地复核 `queries` 和 `authentication`，确认查询有没有隐含分页、重复连接或缺失租户条件。仅凭名称无法确认授权逻辑。先查看 `skipped` 和 `truncated` 再判断是否遗漏查询。扫描跳过符号链接和生成目录，最多读取 1,500 个源码文件、16 MiB 或 12,000 个目录条目。自定义接入时，将审核过的函数接到 `lib/flashboard.ts`（使用 `src/app` 时放在 `src` 下），再执行 `plan --diff --json`。

### 接入一条已核对的查询

工作区管理员想看各角色的成员数。应用已有下面的查询时，CLI 可以直接调用它。

```ts
// lib/reports.ts
import { db } from "./db";

export function listMembers(workspaceId: string, limit: number) {
  return db.member.findMany({
    where: { workspaceId },
    take: limit,
    select: { id: true, workspaceId: true, role: true },
  });
}
```

先在 `bindings` 中找到 `lib/reports.ts#listMembers`。对能识别的 Next.js 工作区模板，生成的路由会用当前登录用户和请求中的 slug 查找所有者或管理员资格，只向查询传入核准的工作区 ID 和行数上限。写入前请检查身份校验、分组字段和行标识。

```sh
npx --yes @flash_board/sdk@0.7.0 plan --query auto --diff --json
# DIGEST = 已复核方案中的 digest
npx --yes @flash_board/sdk@0.7.0 add --query auto --expect "$DIGEST" --json
npx --yes @flash_board/sdk@0.7.0 status --json
npx --yes @flash_board/sdk@0.7.0 undo
```

有多个候选或扫描不完整时，自动选择会停止。可以在两条命令中都指定 `--query lib/reports.ts#listMembers`。查询源码变化会使摘要失效，需重新预览。选择结果保存在 `flashboard/query.json`。不带 `--query` 的首次安装仍按原来的模板接入。

支持 TypeScript 具名导出，范围 ID 和数值型 `limit` 必须有类型。参数可以按位置传入，也可使用带内联类型的对象解构。支持直接返回带 `where`、`select`、`take` 的 Prisma `findMany`，或使用等值条件的 Drizzle `select().from().where().limit()`。返回 `id`、全部权限字段和一个分类字段，例如 `role` 或 `status`。生成的看板展示去重记录数、类别数和各组记录数。读到第 5,001 行会拒绝返回不完整统计。涉及关联、求和或分页请手动绑定。未识别到模板时，同一模块的 `authorize()` 必须返回恰好对应的范围字段或 `null`。静态分析无法证明登录检查有效，仍须复核。

### 切换身份时清除旧数据

从 `@flash_board/sdk/react` 或 `/headless` 导入 `analyticsViewerKey({ userId, workspaceId, permissionVersion })` 生成界面标识。切换期间传空字符串。本地数据可用 `useLocalAnalytics(rows, viewerKey, rowsViewerKey)` 在数据原属标识与当前身份不一致时隐藏旧行。登录、退出或权限变更生效后调用 `notifyViewerChange()`，清空已挂载的远程视图。支持 BroadcastChannel 时会通知同源标签页，不传凭证。

生成的路由开启 `recheckAccess: true`。自定义报表可在宿主开启此选项，在 `authorize` 内读取实时权限。查询返回前若范围或可选的 `viewerId` 改变，或成员资格撤销，会丢弃结果并返回 HTTP 403。两次校验共用查询时限。不要复用请求内缓存的权限判断。界面标识无法收回已发送的数据。

## 保留现有 React 图表

已有 Recharts 或 ECharts 时，可以使用无渲染依赖的 Headless 入口。下面示例使用上面的 `markets` 柱状图。

```tsx
import { useAnalytics } from "@flash_board/sdk/headless";

export function Markets({ viewerKey }: { viewerKey: string }) {
  const view = useAnalytics({
    endpoint: "/api/report",
    viewerKey,
    chartId: "markets",
  });
  if (view.error) return <button onClick={view.refresh}>Retry</button>;
  if (view.loading) return <p>Loading…</p>;
  return (
    <>
      <button onClick={() => view.clear()}>All regions</button>
      {view.rows.map((row) => (
        <button
          key={String(row.region)}
          onClick={() => view.select("region", String(row.region))}
        >
          {String(row.region)} · {String(row.revenue)}
        </button>
      ))}
    </>
  );
}
```

`rows` 是首张图的数据，其他图表从 `charts` 读取。Recharts 的柱子点击事件可以调用 `view.select("region", entry.payload.region)`，ECharts 的分类点击事件可以调用 `view.select("region", event.name)`。用 `view.records("markets")` 查看允许的明细，用 `move(id, index)` 翻页，用 `back()` 返回并保留筛选。切换用户或工作区时更新 `viewerKey`。仅需本地筛选时，`useLocalAnalytics(rows, viewerKey)` 只在内存中处理已有数据。浏览器应当只接收当前用户有权查看的记录。

## 解释指标

按指标卡开启。在业务查询模型里设置 `eligible: { margin: row => row.cost != null }`，再配置下面的指标卡。`profit`、`revenue`、`margin` 都应是只使用传入记录的纯函数，分母为零或未知时比率返回 `null`。

```js
{
  id: "margin", type: "metric", title: "Gross margin", metric: "margin",
  explain: { formula: "Profit ÷ priced revenue", numerator: "profit", denominator: "revenue" },
  details: ["id", "amount", "cost"]
}
```

指标和明细使用相同的纳入规则。SDK 会核对分子、分母和结果，发现不一致时返回 `409 METRIC_MISMATCH`。业务定义仍需由应用确认。对于 SQL 语义比率，只需配置 `explain: { formula: "自动处理量 ÷ 已评估量" }`，SDK 在同一条查询里获取语义模型定义的分子和分母。`chart.explanation` 只包含显式公开的说明、筛选条件、计算时间、选择公开的分子与分母，业务查询还会返回纳入、排除和去重计数。端点的所有授权用户都能看到这些内容。不要在说明里放置 SQL、内部路径、隐藏的权限条件或敏感分项。计算时间不能代表数据源更新时间。

## 在已有 Next.js 项目里加一页报表

在包含 `app/` 或 `src/app/` 的包目录运行。需要 TypeScript、Node 22.13 以上版本（推荐 24）、npm、React 18.3 或 19 和 PostgreSQL。查询直接在现有 Next.js 后端执行。

```sh
npx --yes @flash_board/sdk@0.7.0 add
```

按原来的方式启动应用，登录后打开命令输出的路径。把 `[slug]` 换成你管理的工作区。无需迁移数据或配置另一套凭证。

| 可识别的项目结构                                                                                                                 | 访问路径                      | 数据范围                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------- |
| [Next.js SaaS Starter](https://github.com/nextjs/saas-starter/tree/6e33e58b1e553a41fe22e6b941a7229a002de361) 与 Drizzle          | `/dashboard/analytics`        | `getUser` 和 `getTeamForUser` 必须确认同一成员。只能查看本人在该团队的活动。 |
| [Prisma Starter](https://github.com/reedsullivaan/nextjs-saas-starter/tree/3f64f71bb51eeb0f707676af4a2ea46c1b2052ca) 与 NextAuth | `/dashboard/[slug]/analytics` | 服务端按当前用户和工作区查成员表。仅所有者和管理员能查看按角色汇总的人数。   |
| 使用 `requireOrgAccess` 和 `tickets.source_platform` 的 Drizzle 工单项目                                                         | `/dashboard/service-report`   | 组织所有者和管理员可查看本组织的渠道统计。                                   |

命令静态读取 TypeScript 导出和表结构，不执行项目模块。请对照业务规则检查生成的授权代码。仅凭 ORM 无法推断权限。安装会增加 `flashboard/`、一个页面和 `POST /api/flashboard`。npm 在 `flashboard/node_modules` 安装指定版本并禁用生命周期脚本，保留原来的根清单和锁文件。提交生成的源码后，在新环境构建前再运行一次 `add` 恢复依赖。如果已自行修改生成文件，请改用 `npm install --prefix flashboard --workspaces=false --ignore-scripts --omit=peer --no-bin-links --package-lock=false` 安装，并通过 Git 管理后续变更。

### 预览和撤销

```sh
npx --yes @flash_board/sdk@0.7.0 plan --diff --json
npx --yes @flash_board/sdk@0.7.0 add --expect "$DIGEST" --json
npx --yes @flash_board/sdk@0.7.0 status --json
npx --yes @flash_board/sdk@0.7.0 undo
```

把审核过的 `digest` 保存为环境变量 `DIGEST`，再执行第二行。输入变化会让旧摘要失效。重复安装会保留完整的已有安装。撤销前会核对生成文件与依赖目录。遇到编辑过的文件或路由冲突会停止。撤销不操作数据库。

### 接入自己的登录系统

遇到 `BINDING_REQUIRED` 时，在 `lib/flashboard.ts` 显式接入服务端已有的权限判断。如果使用 `src/app`，文件放在 `src/lib`。将下面的本地导入替换为项目模块，返回的字段名要与模型的 `scope` 完全一致。未登录或已撤权返回 null。

```ts
// lib/flashboard.ts
import { currentReportingMembership } from "./access";
export { model } from "./support-model";

export async function authorize() {
  const member = await currentReportingMembership();
  return member?.canViewSupport ? { workspace: member.workspaceId } : null;
}
```

可在 `lib/db.ts`、`lib/db/drizzle.ts`、`lib/db/index.ts`、`lib/prisma.ts`、`server/db.ts` 或 `db/index.ts` 导出一个 Drizzle PostgreSQL 客户端（`db` 或 `getDb`）或 Prisma 客户端（`db` 或 `prisma`）。多个连接或其他驱动请在绑定文件中按下文接口同时导出 `execute`。页面路径为 `/analytics`。上线前请测试有权和无权的用户，并配置数据库语句超时，尤其是在驱动不支持取消查询时。

## 先跑通一份报表

在空目录使用 Node 24。示例使用内置 SQLite 和合成数据，无需安装 React。

```sh
npm init -y
npm install @flash_board/sdk@0.7.0
node node_modules/@flash_board/sdk/demo.mjs
```

预期看到 **11 条工单，自动处理率 30%**。Discord 已评估的 8 条中自动处理 1 条，Slack 的 2 条均自动处理。另有一条来自 Widget 的工单尚未评估。分母为 10，分子为 3。筛选 Slack 后结果为 2 条、100%。撤销成员资格后返回 `403 ACCESS_DENIED`。另一工作区的 900 条工单始终不参与计算。

## 接入现有 PostgreSQL 连接池

随包模型从 `public.support_daily` 读取数据，每个工作区、自然日和渠道对应一行。已有数据可以映射成同样的视图，也可以复制模型修改列名。请检查粒度键是否唯一，为查询设置只读权限和数据库语句超时。以下示例表仅用于空白测试库。

```sql
CREATE TABLE public.support_daily (
  workspace text, day date, channel text,
  received integer NOT NULL, assessed integer NOT NULL, automated integer NOT NULL,
  PRIMARY KEY (workspace, day, channel)
);
INSERT INTO public.support_daily VALUES
  ('one', '2026-12-01', 'Discord', 8, 8, 1),
  ('one', '2026-12-02', 'Slack', 2, 2, 2),
  ('one', '2026-12-03', 'Widget', 1, 0, 0),
  ('two', '2026-12-01', 'Private', 900, 900, 900);
```

使用 Next.js App Router 时，在 `app/api/support/route.ts` 接入以下代码。将两个本地模块替换为项目已有的 node-postgres 连接池和权限函数。每次请求都要从登录态识别用户，查询当前工作区成员关系并检查查看报表的权限。

```ts
import { createDashboard } from "@flash_board/sdk";
import { model } from "@flash_board/sdk/example";
import { pool } from "@/db";
import { getReportMembership } from "@/auth";

const report = createDashboard<Request>(model, {
  async authorize(request) {
    const member = await getReportMembership(request);
    return member?.canReadReports ? { workspace: member.workspaceId } : null;
  },
  async execute({ text, values, signal }) {
    signal.throwIfAborted();
    const { rows } = await pool.query(text, values);
    return rows;
  },
});

export function POST(request: Request) {
  return report.handle(request, request);
}
```

`handle` 的第一个参数是 HTTP 请求，第二个是宿主上下文。示例将请求本身传给权限函数。使用基于 postgres.js 的 Drizzle 时可复用 `db.$client`。把 SQL 和绑定值分开交给驱动，连接串只由宿主后端管理。

## 在登录后的页面挂载看板

SDK 已包含适用于 React 18.3 和 19 的图表渲染器。样式只需引入一次。

```tsx
import { Dashboard } from "@flash_board/sdk/react";
import "@flash_board/sdk/styles.css";

export function Support({ viewerKey }: { viewerKey: string }) {
  return (
    <Dashboard
      endpoint="/api/support"
      viewerKey={viewerKey}
      title="Support activity"
    />
  );
}
```

账号、工作区或权限版本切换时更换 `viewerKey`，退出登录时卸载组件。这个值只重置界面，不会作为授权参数发送。用鼠标或回车选择柱子，点击筛选标签移除条件。选择 **Show table** 可以直接检查已返回的数据，不增加查询。宿主也可以传入 `filters`。默认每 60 秒重新检查，手动刷新及标签页恢复可见时也会检查。设置 `refreshMs={0}` 可关闭轮询。拒绝访问后组件清空报表，已经发给浏览器的数据无法追回。

## 定义和核验指标

把定义放在后端。每次查询都要同时满足 `scope` 中所有列的等值条件。权限函数异常、未查到成员关系、缺少任一必要值都会拒绝请求。要同时限制工作区和团队，可配置 `["workspace","team"]`，两列都必须存在且由后端返回。更复杂的权限交给宿主视图或数据库行策略。

- 可从 `const definition = { ...model, charts: model.charts.slice(0, 3) }` 开始，也可以用 `DashboardModel` 定义数据源、粒度、维度、指标和图表。比率引用两个指标的 ID，分母为零时返回空值。宿主负责检查物理唯一性。
- `createDashboard` 在处理请求前校验模型。最多 20 个指标卡、折线图、柱状图或表格，每个面板展示一个指标，指标卡以外还需指定一个分组维度。每个面板默认最多 200 行，上限 1,000 行。查看 `data.truncated` 判断是否截断。
- `report.run(context, input, signal)` 返回 `{ charts }` 或抛出 `ReportError`。`report.handle(request, context)` 接受最大 16 KiB 的 JSON POST。可发送 `{}` 或 `{"filters":[{"field":"channel","op":"eq","value":"Slack"}]}`。最多 16 个筛选项，维度必须显式开启 `filterable: true`。支持 `eq`，数字和时间维度还支持 `gte`、`lt`。驱动返回的日期维度请规范成 ISO 自然日，数字维度转成数值。
- 宿主负责身份、跨站请求防护、限流、事务一致性和驱动取消。各条语句顺序执行，默认共用 5 秒，`timeoutMs` 上限为 60,000。取消后 SDK 停止等待和派发后续查询。要中止正在运行的 SQL，需要驱动响应 `signal` 或设置数据库超时。示例只在派发前检查取消状态。
- 上线前用两个工作区核对独立 SQL 总数、伪造权限筛选和撤权结果。PostgreSQL 和 SQLite 已有端到端用例。其他方言需要自行验证驱动绑定方式和结果类型。

需要托管看板定义、iframe 会话或发布审批时，可使用 [FlashBoard 服务](https://flashboard.mintlify.app/first-dashboard)。

### 合并查询与翻页

三个汇总指标和一张分组图可以只执行两条 SQL。分组维度、行数上限一致且合并后的指标依赖没有超限时，多个面板共用一次查询。每个面板只接收自己的列。

分组图返回 `data.truncated` 时，保留筛选条件并发送 `{"page":{"chartId":"source","index":1}}` 读取第二页。响应只包含目标面板。页码从零开始，按维度排序，最大偏移量为 100,000。根据 `page.canAdvance` 判断能否继续。每次翻页都会重查成员权限。实时数据变更可能使行的位置改变，可以缩小筛选范围。大分类列表的搜索和表格切换只处理当前页，不会额外查询数据库。

## 安装工具的隐私设置

首次在交互终端使用时，**回车默认开启，输入 n 持续拒绝，输入 s 跳过本次**。CLI、安装工具和本地 MCP 共用当前系统账号的选择。JSON 模式、管道和 MCP 不弹提示，也不会自行开启。启动前设置 `DO_NOT_TRACK=1` 可暂停。运行 `flashboard-sdk telemetry preview` 离线查看字段，`telemetry reset` 更换标识，`telemetry disable` 删除本地标识并持续关闭。历史事件不会被撤回。服务端 SDK、React 组件和生成的报表不发送产品使用事件。

默认接收端为 Cloudflare Worker，转发到 PostHog 美国区。每条事件只包含随机标识、入口、预设操作和结果、版本、操作系统与架构。入口可见网络地址，上游不接收原始 IP、请求头、路径、SQL、业务记录、提示词或凭证。安装成功仅表示完成了接入命令，不能证明实际使用或独立采用。
