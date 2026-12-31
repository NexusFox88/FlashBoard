import React, { useState } from "react";
import {
  analyticsViewerKey,
  useLocalAnalytics,
} from "@flash_board/sdk/headless";
import { useHydrated } from "./showcase";

type Order = {
  id: string;
  region: "East" | "West";
  amount: number;
  cost: number | null;
};
const orders: readonly Order[] = [
  { id: "A", region: "West", amount: 1000, cost: 500 },
  { id: "A", region: "West", amount: 1000, cost: 500 },
  { id: "B", region: "West", amount: 9000, cost: 8100 },
  { id: "C", region: "East", amount: 2000, cost: null },
];
const workspaces = {
  Paper: orders,
  Brook: [
    { id: "D", region: "East", amount: 6000, cost: 4200 },
    { id: "E", region: "West", amount: 2000, cost: 1800 },
  ] as readonly Order[],
};
const sum = (rows: readonly (typeof orders)[number][]) =>
  rows.reduce((n, r) => n + r.amount, 0);
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (n: number) => usd.format(n / 100);

export function QueryDemo({ zh }: { zh: boolean }) {
  const t = (a: string, b: string) => (zh ? b : a);
  const ready = useHydrated();
  const [step, go] = useState(2);
  const [off, deny] = useState(false);
  const [detail, inspect] = useState(false);
  const [workspace, switchTo] = useState<keyof typeof workspaces>("Paper");
  const key = analyticsViewerKey(
    off
      ? null
      : { userId: "owner", workspaceId: workspace, permissionVersion: 1 },
  );
  const a = useLocalAnalytics(workspaces[workspace], key);
  const rows = [...new Map(a.rows.map((row) => [row.id, row])).values()];
  const priced = rows.filter((r) => r.cost !== null);
  const base = sum(priced);
  const profit = base - priced.reduce((s, r) => s + (r.cost ?? 0), 0);
  const margin = base
    ? new Intl.NumberFormat("en-US", {
        style: "percent",
        maximumFractionDigits: 1,
      }).format(profit / base)
    : "—";
  const region = a.selection[0]?.value;
  const label = (value: string) =>
    value === "East" ? t("East", "东部") : t("West", "西部");
  const steps = [
    t("Query", "查询"),
    t("Single chart", "单图"),
    t("Dashboard", "看板"),
    t("Explain", "指标解释"),
  ];
  const codes = [
    "const orders = await listOrders(team, limit)",
    '<Dashboard chartId="byRegion" {...props} />',
    "<Dashboard {...props} />",
    "eligible: { margin: row => row.cost != null }",
  ];
  function change(i: number) {
    inspect(false);
    go(i);
  }
  return (
    <section
      id="orders"
      className="query-demo"
      aria-label={t("Interactive order example", "交互式订单示例")}
      aria-busy={!ready}
    >
      <div className="qd-controls">
        <div role="group" aria-label={t("Report view", "示例视图")}>
          {steps.map((stepName, i) => (
            <button
              disabled={!ready || off}
              key={stepName}
              aria-pressed={step === i}
              onClick={() => change(i)}
            >
              {stepName}
            </button>
          ))}
        </div>
        <button
          disabled={!ready}
          className="qd-access"
          onClick={() => {
            deny(!off);
            inspect(false);
            a.clear();
          }}
        >
          {off
            ? t("Restore session", "恢复会话")
            : t("End session", "结束会话")}
        </button>
      </div>
      <div className="qd-page">
        {off ? (
          <div className="qd-locked" role="status">
            <strong>403</strong>
            {t(
              "Access ended. The report and filters have been cleared.",
              "会话已结束。看板和筛选已清空。",
            )}
          </div>
        ) : (
          <>
            <div className="qd-kicker">
              <label className="qd-workspace">
                {t("Workspace", "工作区")}
                <select
                  value={workspace}
                  disabled={!ready}
                  onChange={(event) => {
                    switchTo(
                      event.target.value === "Brook" ? "Brook" : "Paper",
                    );
                    inspect(false);
                  }}
                >
                  <option>Paper</option>
                  <option>Brook</option>
                </select>
              </label>
              {region ? (
                <button onClick={() => a.clear()}>
                  {label(String(region))} ×
                </button>
              ) : (
                <span>{t("All regions", "所有地区")}</span>
              )}
            </div>
            <div aria-live="polite">
              {step === 0 || detail ? (
                <>
                  <table>
                    <caption>
                      {detail
                        ? t("Orders used for margin", "计入毛利率的订单")
                        : t(
                            "Source rows before deduplication",
                            "去重前的原始记录",
                          )}
                    </caption>
                    <thead>
                      <tr>
                        {[
                          t("Order", "订单"),
                          t("Region", "地区"),
                          t("Sales", "销售额"),
                          t("Cost", "成本"),
                        ].map((v) => (
                          <th key={v} scope="col">
                            {v}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(detail ? priced : a.rows).map((r, i) => (
                        <tr key={i}>
                          <td>
                            {r.id}
                            {!detail && i > 0 && a.rows[i - 1].id === r.id && (
                              <small> · {t("repeat", "重复")}</small>
                            )}
                          </td>
                          <td>{label(r.region)}</td>
                          <td>{money(r.amount)}</td>
                          <td>
                            {r.cost === null
                              ? t("Unknown", "未知")
                              : money(r.cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {detail && (
                    <button className="qd-link" onClick={() => inspect(false)}>
                      {t("← Back to calculation", "← 返回计算过程")}
                    </button>
                  )}
                </>
              ) : step === 3 ? (
                <div className="qd-equation">
                  <div>
                    <span>{t("Gross margin", "毛利率")}</span>
                    <strong>{margin}</strong>
                    {base ? (
                      <p>
                        {money(profit)} ÷ {money(base)}
                      </p>
                    ) : (
                      <p>
                        {t(
                          "No orders with known cost.",
                          "没有成本已知的订单。",
                        )}
                      </p>
                    )}
                  </div>
                  <div>
                    <dl>
                      {[
                        [t("Included", "纳入"), priced.length],
                        [
                          t("Unknown cost", "成本未知"),
                          rows.length - priced.length,
                        ],
                        [
                          t("Duplicates removed", "重复去除"),
                          a.rows.length - rows.length,
                        ],
                      ].map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                    {base > 0 && (
                      <button className="qd-link" onClick={() => inspect(true)}>
                        {t("View priced orders →", "查看成本已知的订单 →")}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {step === 2 && (
                    <div className="qd-metrics">
                      <div>
                        {t("Revenue", "收入")}
                        <strong>{money(sum(rows))}</strong>
                      </div>
                      <div>
                        {t("Orders", "订单量")}
                        <strong>{rows.length}</strong>
                      </div>
                      <button disabled={!ready} onClick={() => change(3)}>
                        {t("Gross margin", "毛利率")} ↗
                        <strong>{margin}</strong>
                      </button>
                    </div>
                  )}
                  <div className="qd-bars">
                    {(["West", "East"] as const).map((r) => {
                      const total = sum(rows.filter((row) => row.region === r));
                      if (!total) return null;
                      return (
                        <button
                          disabled={!ready}
                          key={r}
                          data-region={r}
                          aria-pressed={region === r}
                          onClick={() =>
                            region ? a.clear() : a.select("region", r)
                          }
                        >
                          <span>{label(r)}</span>
                          <i>
                            <b style={{ width: total / 100 + "%" }} />
                          </i>
                          <span>{money(total)}</span>
                        </button>
                      );
                    })}
                  </div>
                  <small>
                    {t(
                      "Select a region to filter the report. Open Explain to check the margin.",
                      "选择地区筛选看板，打开指标解释核对毛利率。",
                    )}
                  </small>
                </>
              )}
            </div>
          </>
        )}
      </div>
      <div className="qd-code">
        <code>{off ? "403 · ACCESS_DENIED" : codes[step]}</code>
      </div>
      <p className="qd-note">
        {t(
          "Switch workspaces to clear filters and details. These sample orders stay in your browser. On the server, check access before and after the read.",
          "切换工作区会清空筛选和明细。示例订单仅在浏览器中计算。实际接入时，服务端会在读取前后核对权限。",
        )}
      </p>
    </section>
  );
}
