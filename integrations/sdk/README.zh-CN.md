# 在现有 Node.js 应用中加入看板

[English](https://github.com/NexusFox88/FlashBoard/tree/main/integrations/sdk) · [指标模型](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/example.mjs) · [SQLite 示例](https://github.com/NexusFox88/FlashBoard/blob/main/integrations/sdk/demo.mjs)

已有数据库连接池、登录和工作区权限时，可以在应用的后端直接执行 FlashBoard 查询。SDK 不监听端口，不创建连接池，也不需要 FlashBoard 的管理令牌。浏览器只接收图表结果。

## 先跑通一份报表

在空目录使用 Node 24。示例使用内置 SQLite 和合成数据，无需安装 React。

```sh
npm init -y
npm install @flash_board/sdk@0.1.0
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

React 19 项目再执行 `npm install @flash_board/react@0.8.1`。样式只需引入一次。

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
