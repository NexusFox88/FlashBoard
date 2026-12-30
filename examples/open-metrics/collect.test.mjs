import { test } from "node:test";
import assert from "node:assert/strict";
import { collect, requestOptions } from "./collect.mjs";
const stub = async (url) => {
  if (url.includes("/releases?"))
    return [
      {
        tag_name: "v1",
        assets: [{ download_count: 7 }, { download_count: 2 }],
      },
    ];
  if (url.includes("github.com"))
    return {
      full_name: url.split("/repos/")[1],
      stargazers_count: 2,
      forks_count: 1,
    };
  if (url.endsWith("/usage")) throw Object.assign(Error(), { status: 404 });
  return {
    package: url.slice(url.indexOf("@")),
    start: "2026-12-01",
    end: "2026-12-01",
    downloads: [{ day: "2026-12-01", downloads: 0 }],
  };
};
test("Separate unknown package statistics from measured zeros", async () => {
  const snapshot = await collect(stub);
  assert.equal(snapshot.releases[0].assetDownloads, 9);
  assert.match(snapshot.relay.repo, /relay-ai-usage-dashboard$/);
  assert.equal(snapshot.relay.releases[0].assetDownloads, 9);
  assert.equal(snapshot.npm[0].days[0].downloads, 0);
  assert.equal(snapshot.npm.find((p) => p.id.endsWith("/usage")).days, null);
  await assert.rejects(
    collect((url) =>
      url.includes("npmjs") ? Promise.reject(Error("offline")) : stub(url),
    ),
    /offline/,
  );
});

test("GitHub metrics credentials stay on the API origin and cannot follow redirects", () => {
  const options = requestOptions(
    "https://api.github.com/repos/NexusFox88/FlashBoard",
    "test-only",
  );
  assert.equal(options.headers.authorization, "Bearer test-only");
  assert.equal(options.redirect, "error");
  for (const url of [
    "https://api.npmjs.org/downloads/range/last-month/@flash_board/chatwoot",
    "https://api.github.com.example.org/",
    "http://api.github.com/",
  ]) {
    assert.equal(
      requestOptions(url, "test-only").headers.authorization,
      undefined,
    );
  }
  assert.equal(
    requestOptions("https://api.github.com/").headers.authorization,
    undefined,
  );
});
