import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const packages = [
  "cli",
  "schema",
  "client",
  "react",
  "ai-usage",
  "usage",
  "create-relay",
  "chatwoot",
];
export function requestOptions(url, githubToken) {
  const headers = { "user-agent": "FlashBoard-public-metrics" };
  if (githubToken && new URL(url).origin === "https://api.github.com") {
    headers.authorization = "Bearer " + githubToken;
    return { headers, redirect: "error" };
  }
  return { headers };
}
async function get(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(25000),
    ...requestOptions(url, process.env.METRICS_GITHUB_TOKEN),
  });
  if (!response.ok)
    throw Object.assign(Error("HTTP " + response.status), {
      status: response.status,
    });
  return response.json();
}
function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error("Invalid counter");
  return value;
}
async function repository(read, name) {
  const repo = "https://api.github.com/repos/" + name;
  const info = await read(repo);
  if (info.full_name !== name) throw Error("Unexpected repository");
  const releases = [];
  for (let page = 1; ; page++) {
    const list = await read(repo + "/releases?per_page=100&page=" + page);
    if (!Array.isArray(list)) throw Error("Missing releases");
    for (const item of list.filter((r) => !r.draft)) {
      if (item.assets.length >= 100)
        throw Error("Check paginated release assets");
      releases.push({
        tag: item.tag_name,
        published: item.published_at,
        assetDownloads: item.assets.reduce(
          (n, a) => n + count(a.download_count),
          0,
        ),
      });
    }
    if (list.length < 100) break;
  }
  return {
    repo,
    stars: count(info.stargazers_count),
    forks: count(info.forks_count),
    releases,
  };
}
export async function collect(read = get) {
  const capturedAt = new Date().toISOString();
  const main = await repository(read, "NexusFox88/FlashBoard");
  const relay = await repository(read, "NexusFox88/relay-ai-usage-dashboard");
  const npm = await Promise.all(
    packages.map(async (name) => {
      const id = "@flash_board/" + name;
      const url = "https://api.npmjs.org/downloads/range/last-month/" + id;
      try {
        const result = await read(url);
        if (result.package !== id || !result.downloads?.length)
          throw Error("Unexpected response");
        const days = result.downloads.map(({ day, downloads }) => ({
          day,
          downloads: count(downloads),
        }));
        if (
          days.some(
            ({ day }, i) =>
              day !==
              new Date(Date.parse(result.start) + i * 86400000)
                .toISOString()
                .slice(0, 10),
          ) ||
          days.at(-1).day !== result.end
        )
          throw Error("Incomplete series");
        return { id, url, days };
      } catch (error) {
        if (error.status !== 404) throw error;
        return { id, url, days: null, reason: "No public download series yet" };
      }
    }),
  );
  return {
    capturedAt,
    ...main,
    relay,
    npm,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (let retry = 0; ; retry++) {
    try {
      console.log(JSON.stringify(await collect()));
      break;
    } catch (error) {
      if (retry >= 2) throw error;
      await delay(3000 * (retry + 1));
    }
  }
}
