import { createHmac, timingSafeEqual } from "node:crypto";
export interface PreviousTokenSecret {
  readonly secret: string;
  /** Fixed Unix seconds; checked on every request, not just at startup. */
  readonly expiresAt: number;
}
const invalid = () =>
  new Error(
    "PREVIOUS_TOKEN_SECRETS must be a JSON array of at most two distinct {secret,expiresAt} entries; secrets must contain 32–4096 characters and differ from TOKEN_SECRET; expiresAt must be positive integer Unix seconds no more than one hour ahead",
  );
export function parsePreviousTokenSecrets(
  value: unknown,
  active: string,
  now = Math.floor(Date.now() / 1000),
): readonly PreviousTokenSecret[] {
  try {
    if (typeof value === "string") {
      if (value.length > 65536) throw invalid();
      value = JSON.parse(value);
    }
    if (!Array.isArray(value) || value.length > 2) throw invalid();
    const used = new Set([Buffer.from(active).toString("hex")]);
    return Object.freeze(
      value.map((entry: unknown) => {
        if (
          !entry ||
          typeof entry !== "object" ||
          Array.isArray(entry) ||
          Object.keys(entry).length !== 2 ||
          !Object.hasOwn(entry, "secret") ||
          !Object.hasOwn(entry, "expiresAt")
        )
          throw invalid();
        const { secret, expiresAt } = entry as Record<string, unknown>;
        if (
          typeof secret !== "string" ||
          secret.length < 32 ||
          secret.length > 4096 ||
          typeof expiresAt !== "number" ||
          !Number.isSafeInteger(expiresAt) ||
          expiresAt <= 0 ||
          expiresAt > now + 3600
        )
          throw invalid();
        const encoded = Buffer.from(secret).toString("hex");
        if (used.has(encoded)) throw invalid();
        used.add(encoded);
        return Object.freeze({ secret, expiresAt });
      }),
    );
  } catch {
    throw invalid();
  }
}
export function embedSignature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}
export function verifyEmbedSignature(
  payload: string,
  signature: string,
  active: string,
  previous: readonly PreviousTokenSecret[] = [],
  now = Date.now() / 1000,
): boolean {
  if (!/^[A-Za-z0-9_-]{43}$/.test(signature)) return false;
  const supplied = Buffer.from(signature);
  let matches = Number(
    timingSafeEqual(supplied, Buffer.from(embedSignature(payload, active))),
  );
  for (const key of previous) {
    if (key.expiresAt <= now) continue;
    matches |= Number(
      timingSafeEqual(
        supplied,
        Buffer.from(embedSignature(payload, key.secret)),
      ),
    );
  }
  return matches !== 0;
}
