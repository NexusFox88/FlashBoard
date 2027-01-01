import React, { useState } from "react";
import scores from "../../../examples/platform-ranking/scores.json";
import { Copy, useHydrated } from "./showcase";

const platforms = ["Forum", "Video", "Social"] as const;
type Person = (typeof scores)[number];
type Filter = (typeof platforms)[number] | "All";
const source =
  "https://github.com/NexusFox88/FlashBoard/tree/main/examples/platform-ranking";
const files = source.replace("/tree/", "/blob/");
const command = `mkdir ranking-demo && cd ranking-demo
curl -fLO https://nexusfox88.github.io/FlashBoard/platform-ranking.tar.gz
tar xzf platform-ranking.tar.gz
npm ci && npm test && npm start`;

function rank(pool: Person[], pick: Filter) {
  return pool
    .map((row) => ({
      ...row,
      points: pick === "All" ? row.Social + row.Video + row.Forum : row[pick],
    }))
    .filter((row) => row.points > 0)
    .sort((a, b) => b.points - a.points || (a.user < b.user ? -1 : 1))
    .slice(0, 10);
}

export function PlatformRanking({ zh, base }: { zh: boolean; base: string }) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const ready = useHydrated();
  const [filter, choose] = useState<Filter>("Forum");
  const global = rank(scores, "All");
  const restricted = rank(global, filter);
  const full = rank(scores, filter);
  const totals = platforms.map((p) => scores.reduce((n, r) => n + r[p], 0));
  const missing = full.filter(
    (r) => !restricted.some((x) => x.user === r.user),
  );
  return (
    <article className="sb-study rank-story">
      <h1>
        {t("The winner your top 10 left out", "为什么平台第一名消失了？")}
      </h1>
      <p className="sb-lead">
        {t(
          "Mina ranks eleventh overall and first on Forum. If a click on your Recharts bar only filters the ten rows on screen, she can never win.",
          "Mina 在全站排第 11，在 Forum 排第一。如果点击 Recharts 柱子后只筛选屏幕上的十行，她永远上不了榜。",
        )}
      </p>
      <div className="sb-links">
        <a href={base + "platform-ranking.tar.gz"} download>
          {t("Download the runnable example", "下载可运行示例")} ↓
        </a>
        <a href="#run">{t("Run locally", "本地运行")}</a>
        <a href={source}>{t("Source on GitHub", "查看源码")} ↗</a>
      </div>
      <figure className="rank-lab sb-frame">
        <div className="rank-pick" aria-busy={!ready}>
          <div>
            <strong>{t("Engagement", "互动量")}</strong>
            <button
              type="button"
              disabled={!ready}
              onClick={() => choose("All")}
              aria-pressed={filter === "All"}
            >
              {t("All platforms", "全部平台")}
            </button>
          </div>
          <div role="group" aria-label={t("Rank by platform", "按平台排名")}>
            {platforms.map((p, i) => (
              <button
                type="button"
                disabled={!ready}
                key={p}
                onClick={() => choose(p)}
                aria-pressed={filter === p}
                aria-label={p}
              >
                <span>{totals[i].toLocaleString("en-US")}</span>
                <i style={{ height: (totals[i] / Math.max(...totals)) * 90 }} />
                {p}
              </button>
            ))}
          </div>
        </div>
        <div className="rank-boards" aria-live="polite">
          {[restricted, full].map((list, i) => (
            <div key={i}>
              <strong>
                {i
                  ? t("Filter first", "先筛后排")
                  : t("Limit first", "先取前十")}
              </strong>
              <ol>
                {list.slice(0, 3).map(({ user, points }) => (
                  <li
                    key={user}
                    className={
                      i && missing.some((x) => x.user === user)
                        ? "rank-new"
                        : ""
                    }
                  >
                    <span>{user}</span>
                    <b>{points}</b>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
        <figcaption>
          {missing.length
            ? t(
                `Starting with the global top ten drops ${missing.map((x) => x.user).join(" and ")} from the ${filter} leaderboard.`,
                `先取全站前十会让 ${missing.map((x) => x.user).join(" 和 ")} 从 ${filter} 榜中消失。`,
              )
            : t(
                "Both methods agree for this selection. Choose Forum to expose the bug.",
                "这次结果相同。选择 Forum 即可复现问题。",
              )}
        </figcaption>
      </figure>
      <p>
        {t(
          "Try Video. Both winners are Bea, but Noa disappears from the top ten. A test that checks only the first row would pass. The preview above calculates the first three places in your browser from the same twelve fictional users as the download.",
          "再选 Video。两边的冠军都是 Bea，但前一种算法会漏掉 Noa。只测第一行发现不了这个错误。上图在浏览器中计算并展示前三名，用的是下载项目里同一组 12 位虚构用户。",
        )}
      </p>
      <h2>{t("Change the input to the ranking", "把平台条件放到排名之前")}</h2>
      <p>
        {t(
          "Keep the engagement chart, rewards and global ranking intact. Add one read-only route beside them. Each click changes just the new leaderboard. Count a like, a share, a comment and a view as one point each. Ignore deleted users and count missing counters as zero.",
          "保留互动图、奖励和全站榜三个原有请求，只增加一个只读接口。点击平台时只重算新榜单。点赞、分享、评论和浏览各计一分，已删除用户不参榜，空计数按零处理。",
        )}
      </p>
      <pre tabIndex={0}>
        <code>{`SELECT user_id,
       SUM(COALESCE(likes, 0) + COALESCE(shares, 0)
         + COALESCE(comments, 0) + COALESCE(views, 0)) AS score
FROM engagements
WHERE workspace = $1 AND user_id IS NOT NULL
  AND ($2::text IS NULL OR platform = $2)
GROUP BY user_id
ORDER BY score DESC, user_id::text COLLATE "C" ASC
LIMIT 10`}</code>
      </pre>
      <p>
        {t(
          "Bind $1 from the server’s verified access scope and $2 from the selected platform, or null to reset. Workspace is a fixture column. Use your own permission predicate, return the scope on each row for verification and replace the three example platforms in validRequest with your allowed values. Fay and Noa tie at 110 on Forum, so a stable ID decides who appears first. A dimension page of ten rows does not guarantee the highest ten scores.",
          "服务端从已核验的权限范围绑定 $1，平台选择绑定 $2，清除时传 null。workspace 是示例字段，请换成你的权限条件，查询结果每行需返回权限范围供复核。将 validRequest 里的三个示例平台换成服务端允许的值。Fay 和 Noa 在 Forum 同为 110 分，用稳定的用户 ID 决定先后。按维度分页取十行无法保证拿到得分最高的十人。",
        )}
      </p>
      <h2>{t("Keep the login you already have", "沿用已有登录方式")}</h2>
      <p>
        {t(
          "The download uses Express and the public FlashBoard SDK 0.7.0. PostgreSQL ranks the rows. The SDK checks the allowed filter, verifies each row’s scope and rechecks access before returning the selected detail columns. The adapter uses the SQL position as the records key to preserve order.",
          "下载项目使用 Express 和公开的 FlashBoard SDK 0.7.0。PostgreSQL 负责排名。SDK 校验允许的筛选条件与每行权限范围，返回指定明细列前再次检查权限。适配器将 SQL 的排序位置用作明细键，以保留名次。",
        )}
      </p>
      <p>
        <strong>Bearer · </strong>
        {t(
          "Keep your authenticated fetch helper. Connect a Recharts click to the loader below. It checks the request generation after parsing JSON, even if the host ignores cancellation. Dispose the loader on logout and clear any cached report data on denial.",
          "保留会自动带上令牌的请求函数。将 Recharts 点击事件接到下面的加载器。即便请求函数忽略取消信号，加载器也会在解析 JSON 后核对请求序号。退出时销毁加载器，失权时同步清空已有报表缓存。",
        )}
      </p>
      <pre tabIndex={0}>
        <code>{`const board = connectRanking(apiFetch, setRows, onError);
const onBarClick = (entry) => board.select(entry.payload.platform);
const onReset = () => board.select(null);
board.select(null); // Initial load
const dispose = () => board.cancel(); // Call on logout or unmount`}</code>
      </pre>
      <p>
        <strong>{t("Same-origin cookies · ", "同源 Cookie · ")}</strong>
        {t(
          "Open /?auth=cookie to try useAnalytics with controlled filters. The hook uses same-origin cookies. It has no custom bearer header option. A viewer key resets UI state and carries no access rights.",
          "打开 /?auth=cookie，可试用受控筛选条件和 useAnalytics。该 Hook 使用同源 Cookie，不能自定义 Bearer 请求头。viewerKey 只用于重置界面状态，不授予访问权限。",
        )}
      </p>
      <h2 id="run">
        {t("Reproduce the failure and the fix", "在本地验证两种算法")}
      </h2>
      <p>
        {t(
          "Use Node.js 22.20+ in a fresh folder. The default database runs in memory with PGlite. No cloud account or separate BI service is required.",
          "在新目录用 Node.js 22.20 或更高版本运行。默认通过 PGlite 启动内存数据库，无需云账号或独立 BI 服务。",
        )}
      </p>
      <div className="rank-copy">
        <Copy label={t("Copy commands", "复制命令")} value={command} />
        <pre tabIndex={0}>
          <code>{command}</code>
        </pre>
      </div>
      <ol>
        <li>
          {t(
            "Open http://127.0.0.1:4391. The global view should match the independent reference across all ten rows.",
            "打开 http://127.0.0.1:4391。全站榜十行应与独立计算的参考结果一致。",
          )}
        </li>
        <li>
          {t(
            "Click Forum. Mina leads with 360. Clear the filter and Ari returns with 1,000.",
            "点击 Forum，Mina 以 360 分居首。清除后，Ari 以 1,000 分回到第一。",
          )}
        </li>
        <li>
          {t(
            "Revoke access. Both the old chart and the new ranking must disappear. Restore access and check the global view.",
            "撤销访问，原图与新榜都应消失。恢复权限后检查全站榜。",
          )}
        </li>
      </ol>
      <p>
        {t(
          "We checked all 40 positions against a separate JavaScript calculation on PGlite and PostgreSQL 17. The browser test holds a parsed Forum response until Video wins the race. It also revokes access outside the page and checks that the next request gets a 403. Sessions are simulated. An idle tab still needs a host signal or a refresh to learn of revocation.",
          "我们用独立的 JavaScript 算法逐一核对了 PGlite 和 PostgreSQL 17 的全部 40 个排名位置。浏览器测试暂扣已解析的 Forum 响应，等 Video 先显示再放行，还会在页面外撤权并验证下次请求返回 403。登录使用模拟会话。空闲标签页仍需宿主通知或刷新才能感知撤权。",
        )}
      </p>
      <p>
        {t(
          "For a single ranking, the SQL and a guarded fetch may be enough. The reason to keep the SDK is to reuse the same filter, access and response rules when a second view needs them.",
          "只有一张榜单时，SQL 加带请求序号检查的加载器可能已经够用。第二个视图也需要相同的筛选、权限与响应规则时，才更值得复用 SDK。",
        )}
      </p>
      <div className="sb-links">
        <a href={files + "/ranking.mjs"}>{t("Ranking query", "排名查询")} ↗</a>
        <a href={files + "/bearer.mjs"}>
          {t("Bearer loader", "Bearer 加载器")} ↗
        </a>
        <a href={base + "blog/"}>{t("Engineering blog", "工程博客")} →</a>
      </div>
    </article>
  );
}
