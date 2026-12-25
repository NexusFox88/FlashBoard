import { createHash, randomUUID } from "node:crypto";
import { dirname, relative, resolve, sep } from "node:path";
import { lstat, open, readFile, realpath, rm } from "node:fs/promises";
import { ApiError, type FlashboardClient } from "@flash_board/client";
import {
  draftInputSchema,
  releaseOptionsSchema,
  type ReleaseDraft,
} from "@flash_board/schema";
import { z } from "zod";
import {
  encode,
  envFile,
  inspectChanges,
  manifest,
  readProject,
  validate,
} from "./project.js";

type Files = Map<string, string>;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const reviewSchema = z
  .object({
    format: z.literal(1),
    environment: z.string(),
    target: digest,
    dashboard: z.string(),
    files: z.record(z.string(), digest),
    draftId: z.string().uuid(),
    version: z.number().int().positive(),
    draftDigest: digest,
    edits: z
      .array(
        z.object({ key: z.string(), id: z.string().min(1).max(128) }).strict(),
      )
      .min(1)
      .max(50),
    affected: z.array(z.string()),
  })
  .strict();
type Review = z.infer<typeof reviewSchema>;
const fingerprint = (d: ReleaseDraft) =>
  hash(encode({ input: d.input, base: d.base, connections: d.connectionPins }));
const snapshot = (files: Files) =>
  Object.fromEntries([...files].map(([path, text]) => [path, hash(text)]));

function conflict(code: string, resource: string): never {
  throw new ApiError(
    409,
    code,
    "Review changes, pull the target into a clean directory and generate a new preview before applying.",
    { resource },
  );
}
function verifyFiles(files: Files, expected: Review["files"]) {
  const actual = snapshot(files);
  for (const file of new Set([
    ...Object.keys(actual),
    ...Object.keys(expected),
  ]))
    if (actual[file] !== expected[file]) conflict("PROJECT_CHANGED", file);
}
// Rebuild the exact server definitions from the same in-memory snapshot used for the diff.
function definitions(local: Files, env: string, edits: Review["edits"]) {
  const { datasets, views, boards } = validate(local);
  const base = manifest(local, envFile(env));
  const ids = new Map(edits.map((e) => [e.key, e.id]));
  const id = (key: string) =>
    base.assets[key]?.id ?? ids.get(key) ?? conflict("MISSING_REFERENCE", key);
  const assets = edits.map(({ key, id: resource }) => {
    const expectedVersion = base.assets[key]?.version ?? 0;
    if (resource !== id(key)) conflict("REVIEW_MISMATCH", key);
    const ds = datasets.get(key);
    if (ds)
      return {
        kind: "dataset",
        id: resource,
        expectedVersion,
        definition: { ...ds, connectionId: base.connections[ds.connectionId] },
      };
    const view = views.get(key);
    if (view) {
      view.datasetId = id(view.datasetId);
      for (const r of view.relationships ?? [])
        r.targetViewId = id(r.targetViewId);
      return {
        kind: "semanticView",
        id: resource,
        expectedVersion,
        definition: view,
      };
    }
    const board = boards.get(key) ?? conflict("MISSING_REFERENCE", key);
    for (const { query } of board.charts) {
      query.datasetId = id(query.datasetId);
      if (query.semantic) query.semantic.viewId = id(query.semantic.viewId);
    }
    const scope = board.permissions?.analytics;
    if (scope) scope.viewId = id(scope.viewId);
    return {
      kind: "dashboard",
      id: resource,
      expectedVersion,
      definition: board,
    };
  });
  return draftInputSchema.parse({ name: "Project " + env, assets });
}
async function reserve(path: string) {
  return open(path, "wx", 0o600).catch(() => {
    throw new ApiError(
      0,
      "OUTPUT_UNAVAILABLE",
      "Choose a new writable review file and a separate private session file.",
    );
  });
}
function validationContext() {
  try {
    return releaseOptionsSchema.parse({
      expectedVersion: 1,
      validation: JSON.parse(process.env.FLASHBOARD_PROJECT_VALIDATION ?? "{}"),
    }).validation;
  } catch {
    throw new ApiError(
      0,
      "INVALID_VALIDATION_CONTEXT",
      "Set FLASHBOARD_PROJECT_VALIDATION to the private validation map keyed by SQL dataset ID.",
    );
  }
}
export async function projectRelease(
  client: FlashboardClient,
  baseUrl: string,
  operation: "preview" | "apply" | "rollback",
  args: string[],
) {
  const [env, first, second, third, fourth] = args;
  const root = (operation === "preview" ? fourth : third) ?? "analytics";
  const name = envFile(env!);
  const target = hash(new URL(baseUrl).href.replace(/\/$/, ""));
  const validation = validationContext();
  if (operation === "preview") {
    const dashboard = first!,
      report = second!,
      session = third!;
    const local = await readProject(root),
      base = manifest(local, name);
    // Do not let a session file land in versioned analytics, even through a directory symlink.
    for (const output of [session, report]) {
      const parent = await realpath(dirname(resolve(output))).catch(
        () => undefined,
      );
      if (
        !parent ||
        !(relative(await realpath(root), parent) + sep).startsWith(".." + sep)
      )
        throw new ApiError(
          0,
          "OUTPUT_UNAVAILABLE",
          "Choose output locations outside the analytics directory. Store sessions privately.",
        );
    }
    const plan = await inspectChanges(client, env!, local);
    if (plan.proposedDeletes.length)
      throw new ApiError(
        409,
        "DELETIONS_PENDING",
        "Restore missing definitions. Project publication never deletes resources.",
      );
    const edits = [...plan.modified, ...plan.added]
      .sort()
      .map((key) => ({ key, id: base.assets[key]?.id ?? randomUUID() }));
    if (!edits.length) return { status: "unchanged", published: false };
    const dashboardId =
      base.assets[dashboard]?.id ?? edits.find((e) => e.key === dashboard)?.id;
    if (!dashboard.startsWith("dashboard.") || !dashboardId)
      conflict("MISSING_REFERENCE", "dashboard");
    const input = definitions(local, env!, edits);
    const output = await reserve(report);
    let secret: Awaited<ReturnType<typeof reserve>> | undefined,
      success = false;
    let draft: ReleaseDraft | undefined;
    try {
      secret = await reserve(session);
      draft = await client.createDraft(input);
      // Reject a dependency edited between the last read and creation of the draft.
      const known = new Map(
        Object.entries(base.assets).map(([k, v]) => [
          k.split(".")[0] + ":" + v.id,
          v.version,
        ]),
      );
      for (const p of draft.base)
        if (p.version !== (known.get(p.kind + ":" + p.id) ?? 0))
          conflict("REMOTE_CHANGED", p.kind + ":" + p.id);
      const options = { expectedVersion: draft.version, validation };
      const checked = await client.checkDraft(draft.id, options);
      const preview = await client.createProjectPreview(draft.id, {
        ...options,
        dashboardId,
      });
      const review: Review = {
        format: 1,
        environment: env!,
        target,
        dashboard,
        files: snapshot(local),
        draftId: draft.id,
        version: draft.version,
        draftDigest: fingerprint(draft),
        edits,
        affected: plan.affected,
      };
      const text = encode(review);
      await secret.writeFile(JSON.stringify(preview) + "\n");
      await output.writeFile(text);
      success = true;
      return {
        status: "preview",
        metricImpact: checked.metricImpact,
        independentReviewRequired: !!checked.binding,
        draftId: draft.id,
        sha256: hash(text),
        expiresAt: preview.expiresAt,
        published: false,
        modified: plan.modified,
        added: plan.added,
        affected: plan.affected,
      };
    } finally {
      await secret?.close();
      await output.close();
      if (!success) {
        if (secret) await rm(session, { force: true });
        await rm(report, { force: true });
        if (draft)
          await client
            .deleteDraft(draft.id, draft.version)
            .catch(() => undefined);
      }
    }
  }
  const stat = await lstat(first!);
  if (!stat.isFile() || stat.size > 1024 * 1024)
    conflict("REVIEW_MISMATCH", "review");
  const text = await readFile(first!, "utf8");
  if (hash(text) !== second) conflict("REVIEW_MISMATCH", "review");
  const review = reviewSchema.parse(JSON.parse(text));
  if (review.target !== target || review.environment !== env)
    conflict("ENVIRONMENT_MISMATCH", name);
  const local = operation === "apply" ? await readProject(root) : undefined;
  if (local) verifyFiles(local, review.files);
  const draft = await client.getDraft(review.draftId);
  const published = draft.status === "published";
  if (
    draft.version !== review.version + (published ? 1 : 0) ||
    fingerprint(draft) !== review.draftDigest
  )
    conflict("DRAFT_CHANGED", draft.id);
  if (published) {
    const release = await client.getRelease(draft.releaseId!);
    if (release.draftId !== draft.id) conflict("REVIEW_MISMATCH", "release");
    if (operation === "rollback") {
      if (release.status === "rolledBack")
        return { status: "unchanged", releaseId: release.rollbackId };
      const restored = await client.rollbackRelease(release.id, {
        expectedVersion: release.version,
        validation,
      });
      return {
        status: "rolledBack",
        releaseId: restored.id,
        rollbackOf: release.id,
      };
    }
    if (release.status !== "applied")
      conflict("RELEASE_ROLLED_BACK", release.id);
    for (const pin of release.after) {
      const revision = await client.getAssetRevision(pin.kind, pin.id);
      if (revision.version !== pin.version)
        conflict("REMOTE_CHANGED", pin.kind + ":" + pin.id);
    }
    return { status: "unchanged", releaseId: release.id };
  }
  if (!local) conflict("NOT_PUBLISHED", draft.id);
  if (encode(definitions(local, env!, review.edits)) !== encode(draft.input))
    conflict("REVIEW_MISMATCH", "definitions");
  try {
    await client.checkDraft(draft.id, {
      expectedVersion: review.version,
      validation,
    });
  } catch (error) {
    if (
      error instanceof ApiError &&
      ["REVISION_CONFLICT", "RELEASE_GRAPH_CHANGED"].includes(error.code)
    ) {
      const resource = z
        .object({ resource: z.string() })
        .safeParse(error.details);
      conflict(
        "REMOTE_CHANGED",
        resource.success ? resource.data.resource : "draft:" + draft.id,
      );
    }
    throw error;
  }
  const changes = await inspectChanges(client, env!, local);
  if (
    changes.proposedDeletes.length ||
    encode([...changes.added, ...changes.modified].sort()) !==
      encode(review.edits.map((e) => e.key))
  )
    conflict("REMOTE_CHANGED", name);
  const { runAcceptance } = await import("./acceptance.js");
  const report = await runAcceptance(root, review, local);
  if (report.exitCode !== 0) return report;
  verifyFiles(await readProject(root), review.files);
  const result = await client.publishDraft(draft.id, {
    expectedVersion: review.version,
    validation,
  });
  return { status: "published", releaseId: result.id };
}
