import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  releaseOptionsSchema,
  type ReleaseDraft,
  type ReleaseOptions,
} from "@flash_board/schema";
import { fail } from "./errors.js";
import type { State } from "./metadata.js";
import type { StoredServiceCredential } from "./service-credentials.js";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const profile = z.strictObject({
  environment: z.string().min(1).max(128),
  verifierId: z.string().uuid(),
  sources: z.record(z.string(), digest),
});
const fields = [
  "environment",
  "draft",
  "dependencies",
  "policy",
  "suite",
  "snapshot",
] as const;
export const reviewInput = releaseOptionsSchema.extend({
  binding: z.strictObject({
    environment: digest,
    draft: digest,
    dependencies: digest,
    policy: digest,
    suite: digest,
    snapshot: digest,
  }),
  passed: z.boolean(),
  expiresAt: z.string().datetime(),
});
type Review = z.infer<typeof reviewInput>;
type Binding = Review["binding"];
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const fingerprint = (value: unknown) => hash(JSON.stringify(value));

// Only operator-managed local snapshots. Never accept a path or a snapshot
// label from the publisher. Bound synchronous work inside the commit check.
function read(file: string, limit: number) {
  const stat = lstatSync(file);
  if (!stat.isFile() || !stat.size || stat.size > limit) throw Error();
  return readFileSync(file);
}
export function snapshot(credential: string) {
  const url = new URL(credential);
  if (
    !["sqlite:", "duckdb:"].includes(url.protocol) ||
    url.host ||
    url.search ||
    url.hash
  )
    throw Error();
  const file = fileURLToPath(new URL("file://" + url.pathname));
  if (
    lstatSync(file).mode & 0o222 ||
    ["-wal", "-journal", ".wal"].some((s) => existsSync(file + s))
  )
    throw Error();
  return hash(read(file, 16 * 1024 * 1024));
}
function compare(binding: Binding, current: Binding) {
  for (const field of fields)
    if (binding[field] !== current[field])
      fail(
        409,
        "REVIEW_" + field.toUpperCase() + "_CHANGED",
        "Review inputs changed. Repeat the independent checks.",
      );
}
export class ReleaseProtection {
  // There are at most 100 drafts. A restart requires a new review.
  private decisions = new Map<
    string,
    Pick<Review, "binding" | "passed" | "expiresAt"> & { verifierId: string }
  >();
  constructor(
    private dir: string,
    private credential: (id: string) => string,
  ) {}
  forget(id: string) {
    this.decisions.delete(id);
  }
  publisher(service?: StoredServiceCredential) {
    if (!service || service.scopes.includes("releases:write"))
      fail(
        403,
        "REVIEW_SEPARATION_REQUIRED",
        "Use a dedicated publishing identity without draft write access.",
      );
  }
  private inputs(draft: ReleaseDraft, options: ReleaseOptions) {
    let config: z.infer<typeof profile>, policy: string, suite: string;
    try {
      const load = (name: string) =>
        read(join(this.dir, name + ".json"), 1024 * 1024);
      config = profile.parse(JSON.parse(load("environment").toString()));
      const file = (name: string) => {
        const data = load(name);
        if (!JSON.parse(data.toString())) throw Error();
        return hash(data);
      };
      policy = file("policy");
      suite = file("suite");
    } catch {
      return fail(
        503,
        "REVIEW_CONFIGURATION_INVALID",
        "Check the operator's environment, policy and suite files.",
      );
    }
    let sources;
    try {
      if (!draft.connectionPins.length || draft.connectionPins.length > 8)
        throw Error();
      sources = draft.connectionPins.map(({ id }) => {
        const value = snapshot(this.credential(id));
        if (value !== config.sources[id]) throw Error();
        return [id, value];
      });
    } catch {
      return fail(
        409,
        "REVIEW_SNAPSHOT_UNPROVEN",
        "Seal and verify every connected source before review.",
      );
    }
    return {
      verifierId: config.verifierId,
      binding: {
        environment: fingerprint([config.environment, config.verifierId]),
        draft: fingerprint([
          draft.id,
          draft.version,
          draft.input,
          options.validation,
        ]),
        dependencies: fingerprint([draft.base, draft.connectionPins]),
        policy,
        suite,
        snapshot: fingerprint(sources),
      },
    };
  }
  binding(draft: ReleaseDraft, options: ReleaseOptions) {
    return this.inputs(draft, options).binding;
  }
  record(
    draft: ReleaseDraft,
    input: Review,
    service?: StoredServiceCredential,
  ) {
    const { verifierId, binding } = this.inputs(draft, input);
    if (
      !service ||
      service.id !== verifierId ||
      service.scopes.some(
        (s) =>
          (s.endsWith(":write") && s !== "embeds:write") ||
          s === "releases:publish",
      )
    )
      fail(
        403,
        "REVIEW_VERIFIER_REQUIRED",
        "Only the configured independent verification service can submit a decision.",
      );
    compare(input.binding, binding);
    const ttl = Date.parse(input.expiresAt) - Date.now();
    if (ttl <= 0 || ttl > 900000)
      fail(
        400,
        "INVALID_REVIEW_EXPIRY",
        "A decision must expire within 15 minutes.",
      );
    this.decisions.set(draft.id, {
      binding,
      passed: input.passed,
      expiresAt: input.expiresAt,
      verifierId,
    });
    return {
      draftId: draft.id,
      draftVersion: draft.version,
      passed: input.passed,
      expiresAt: input.expiresAt,
    };
  }
  authorize(state: State, draft: ReleaseDraft, options: ReleaseOptions) {
    const decision =
      this.decisions.get(draft.id) ??
      fail(
        409,
        "REVIEW_REQUIRED",
        "Run independent verification for this draft.",
      );
    if (!decision.passed)
      fail(409, "REVIEW_FAILED", "The independent checks failed.");
    if (Date.parse(decision.expiresAt) <= Date.now())
      fail(409, "REVIEW_EXPIRED", "Repeat the independent checks.");
    const verifier = state.serviceCredentials?.find(
      (c) => c.id === decision.verifierId,
    );
    if (
      !verifier ||
      verifier.revokedAt ||
      Date.parse(verifier.expiresAt) <= Date.now()
    )
      fail(
        403,
        "REVIEW_VERIFIER_INACTIVE",
        "Renew the verification identity and repeat the checks.",
      );
    compare(decision.binding, this.binding(draft, options));
  }
}
