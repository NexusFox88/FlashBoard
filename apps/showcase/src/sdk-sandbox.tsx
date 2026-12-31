import React, { useState, useEffect } from "react";
import type { openSandbox, Run, Output } from "./sdk-sql";
import { Copy } from "./showcase";

const initial: Run = {
  team: 1,
  expanded: false,
  index: 0,
  revoked: false,
  forged: false,
  action: "",
};
type Engine = Awaited<ReturnType<typeof openSandbox>>;
export function Sandbox({ zh, base }: { zh: boolean; base: string }) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const [engine, ready] = useState<Engine>();
  const [run, set] = useState(initial);
  const [output, show] = useState<Output>();
  const [failed, fail] = useState(false);
  const [inspect, tab] = useState<"SQL" | "Model">("SQL");
  const [search, find] = useState("");
  const [retry, reset] = useState(0);
  useEffect(() => {
    let closed = false,
      current: Engine | undefined;
    import("./sdk-sql")
      .then((m) => m.openSandbox())
      .then((db) => {
        if (closed) db.close();
        else {
          current = db;
          ready(db);
        }
      })
      .catch(() => {
        if (!closed) fail(true);
      });
    return () => {
      closed = true;
      current?.close();
    };
  }, [retry]);
  useEffect(() => {
    if (!engine) return;
    let current = true;
    engine
      .run(run)
      .then((o) => {
        if (current) show(o);
      })
      .catch(() => {
        if (current) fail(true);
      });
    return () => {
      current = false;
    };
  }, [engine, run]);
  function change(next: Partial<Run>) {
    find("");
    show(undefined);
    set({ ...run, index: 0, action: "", forged: false, ...next });
  }
  const charts = output?.result?.charts;
  const rows = charts?.find((p) => p.id === "breakdown");
  const visible = rows?.data.rows.filter((r) =>
    String(r.action).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const max = Math.max(
    1,
    ...(rows?.data.rows ?? []).map((r) => Number(r.total)),
  );
  const statement = output?.statements
    .map(
      (s, i) =>
        "-- " +
        (i + 1) +
        "   " +
        JSON.stringify(s.values) +
        "\n" +
        s.text.replace(
          / (FROM|WHERE|GROUP BY|ORDER BY|LIMIT|OFFSET) /gi,
          "\n$1 ",
        ),
    )
    .join("\n\n");
  const snippet =
    inspect === "SQL" ? statement : JSON.stringify(engine?.definition, null, 2);
  return (
    <>
      <h1>
        {zh ? (
          <>
            操作看板，
            <wbr />
            <span style={{ whiteSpace: "nowrap" }}>查看实际 SQL。</span>
          </>
        ) : (
          "Run the dashboard. Inspect the SQL."
        )}
      </h1>
      <p className="sb-lead">
        {t(
          "Switch accounts to see which rows each member can read. Filter the dashboard or revoke access. SQLite runs the sample queries in your browser.",
          "切换账号，查看每位成员能读到哪些数据。试着筛选看板或模拟撤权，观察 SQL 和结果的变化。示例数据由浏览器内的 SQLite 查询。",
        )}
      </p>
      <div className="sb-frame" id="query">
        <div className="sb-tools">
          <div role="group" aria-label={t("Account", "账号")}>
            {["Alice · Paper", "Bob · Brook"].map((name, i) => (
              <button
                key={name}
                aria-pressed={run.team === i + 1}
                onClick={() => change({ ...initial, team: i + 1 })}
              >
                {name}
              </button>
            ))}
          </div>
          <button
            disabled={run.team !== 1 || run.revoked}
            aria-pressed={run.expanded}
            onClick={() => change({ expanded: !run.expanded })}
          >
            {t("204 categories", "204 个分类")}
          </button>
          <button
            disabled={run.revoked}
            onClick={() => change({ forged: !run.forged })}
          >
            {run.forged
              ? t("Reset request", "重置请求")
              : t("Try a forged filter", "尝试伪造筛选")}
          </button>
          <button
            className="sb-deny"
            onClick={() => change({ revoked: !run.revoked })}
          >
            {run.revoked
              ? t("Restore access", "恢复权限")
              : t("Revoke access", "撤销权限")}
          </button>
        </div>
        <div className="sb-workspace">
          <section
            className="sb-report"
            aria-label={t("Activity dashboard", "活动看板")}
          >
            <header>
              <strong>{t("My activity", "我的活动")}</strong>
              {run.action && (
                <button onClick={() => change({})}>{run.action} ×</button>
              )}
            </header>
            {failed ? (
              <div role="alert">
                {t("SQLite could not start.", "SQLite 加载失败。")}{" "}
                <button
                  onClick={() => {
                    fail(false);
                    ready(undefined);
                    reset((n) => n + 1);
                  }}
                >
                  {t("Retry", "重试")}
                </button>
              </div>
            ) : !output ? (
              <p role="status">{t("Opening the report…", "正在打开报表…")}</p>
            ) : !charts ? (
              <div className="sb-empty" role="status">
                <b>{output.status}</b>
                <h2>
                  {output.status === 403
                    ? t("Membership revoked", "成员权限已撤销")
                    : output.status === 400
                      ? t("Team filter rejected", "已拒绝团队筛选")
                      : t("Query failed", "查询失败")}
                </h2>
                <p>
                  {output.status === 403
                    ? t(
                        "The host returned no membership. Restore access to run the report again.",
                        "应用未返回有效成员身份。恢复权限后可重新查询。",
                      )
                    : output.status === 400
                      ? t(
                          "The request included team_id = 2. Only the host can set the scope.",
                          "请求包含 team_id = 2。只有宿主应用可以设置权限范围。",
                        )
                      : t("Reset the sample and retry.", "重置示例后再试。")}
                </p>
                <button onClick={() => change({ revoked: false })}>
                  {t("Return to report", "返回看板")}
                </button>
              </div>
            ) : (
              <>
                {run.index === 0 ? (
                  <div className="sb-kpis">
                    {[
                      t("Events", "事件数"),
                      t("Distinct actions", "操作种类"),
                    ].map((name, i) => (
                      <div key={name}>
                        {name}
                        <strong>
                          {String(charts[i].data.rows[0][charts[i].y])}
                        </strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p>
                    {t(
                      "Only this breakdown was requested.",
                      "本次仅查询分类明细。",
                    )}
                  </p>
                )}
                {run.expanded && !run.action && (
                  <div className="sb-pager">
                    <input
                      type="search"
                      placeholder={t("Search this page", "在本页查找")}
                      aria-label={t("Search this page", "在本页查找")}
                      value={search}
                      onChange={(e) => find(e.target.value)}
                    />
                    <span>
                      {rows?.page &&
                        `${rows.page.index * rows.page.size + 1}–${rows.page.index * rows.page.size + rows.data.rowCount}`}
                    </span>
                    <button
                      onClick={() => change({ index: run.index ? 0 : 1 })}
                    >
                      {run.index ? t("Back", "上一页") : t("Next", "下一页")}
                    </button>
                  </div>
                )}
                <div className="sb-bars" key={run.index + run.action + search}>
                  {visible?.map(({ action, total }) => (
                    <button
                      key={String(action)}
                      onClick={() => change({ action: String(action) })}
                    >
                      <span>{String(action).replaceAll("_", " ")}</span>
                      <b>{String(total)}</b>
                      <i>
                        <span
                          style={{ width: (Number(total) * 100) / max + "%" }}
                        />
                      </i>
                    </button>
                  ))}
                  {!visible?.length && (
                    <p>{t("No matches on this page.", "本页没有匹配项。")}</p>
                  )}
                </div>
                <small>
                  {t(
                    "Select a row to filter the entire report.",
                    "点击分类可筛选整个看板。",
                  )}
                </small>
              </>
            )}
          </section>
          <section
            className="sb-inspector"
            aria-label={t("Inspector", "检查器")}
          >
            <header>
              <div>
                {(["SQL", "Model"] as const).map((k) => (
                  <button
                    key={k}
                    aria-pressed={inspect === k}
                    onClick={() => tab(k)}
                  >
                    {k === "Model" ? t("Model", "模型") : k}
                  </button>
                ))}
              </div>
              {snippet && (
                <Copy
                  value={
                    inspect === "SQL"
                      ? (output?.statements.map((s) => s.text).join(";\n") ??
                        "")
                      : snippet
                  }
                  label={t("Copy", "复制")}
                />
              )}
            </header>
            <div className="sb-status" role="status">
              {output && (
                <>
                  <strong>{output.status}</strong>
                  <span>
                    {output.statements.length}{" "}
                    {t(
                      output.statements.length === 1
                        ? "SQL statement"
                        : "SQL statements",
                      "条 SQL",
                    )}
                  </span>
                </>
              )}
            </div>
            <pre tabIndex={0}>
              {snippet ||
                (output ? t("No SQL dispatched.", "未执行 SQL。") : "…")}
            </pre>
          </section>
        </div>
      </div>
      <div className="sb-notes">
        <section>
          <h2>{t("Why 25 events?", "为什么是 25 条？")}</h2>
          <p>
            {t(
              "Alice’s team has 26 events. Alice also has 26 events across teams. Only 25 match both IDs. A sign-in filter narrows those to 14.",
              "Alice 所在团队有 26 条记录，她本人跨团队也有 26 条。同时满足两个条件的是 25 条，其中登录 14 次。",
            )}
          </p>
        </section>
        <section>
          <h2>{t("Where does authorization run?", "谁来校验权限？")}</h2>
          <p>
            {t(
              "This demo simulates login locally. In your app, keep membership checks, the model and the database connection on the server.",
              "这里在本地模拟登录。真实应用需要将成员校验、模型和数据库连接留在服务端。",
            )}
          </p>
        </section>
      </div>
      <div className="sb-links">
        <a href={base + (zh ? "zh/" : "") + "nextjs-embedded-analytics/"}>
          {t("Add to Next.js", "接入 Next.js")} →
        </a>
        <a href={base + (zh ? "zh/" : "") + "flashboard-vs-drizzle-cube/"}>
          {t("Reproduce with PostgreSQL", "在 PostgreSQL 上复现")} →
        </a>
        <a href={base + "tools/"}>
          {t("Try your own data", "试用自己的数据")} →
        </a>
        <a href={base + "components/"}>
          {t("Browse React components", "浏览 React 组件")} →
        </a>
      </div>
    </>
  );
}
