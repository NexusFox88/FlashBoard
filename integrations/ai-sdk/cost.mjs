import { normalizeUsage } from "@flash_board/usage";

export function identifier(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.trim() !== value ||
    value.length > 256 ||
    value.includes("\0")
  )
    throw Error("Expected a stable identifier");
  return value;
}

// USD per million tokens and reported USD are decimal strings. Keep twelve
// decimal places on rates and six more when converting to per-token amounts.
function units(value) {
  if (typeof value !== "string" || !/^\d{1,18}(\.\d{1,12})?$/.test(value))
    throw Error("Expected a nonnegative USD decimal string");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(12, "0"));
}

function decimal(n, scale) {
  const digits = n.toString().padStart(scale + 1, "0");
  return (digits.slice(0, -scale) + "." + digits.slice(-scale)).replace(
    /\.?0+$/,
    "",
  );
}

function split(total, parts) {
  let remaining = total;
  for (const n of parts) {
    if (n == null) continue;
    if (!Number.isSafeInteger(n) || n < 0 || n > remaining)
      throw Error("Inconsistent token breakdown");
    remaining -= n;
  }
  if (parts.every((n) => n != null) && remaining !== 0)
    throw Error("Inconsistent token total");
  // Infer only when the residual is unambiguous.
  const unique = !remaining || parts.filter((n) => n == null).length === 1;
  return parts.map((n) => n ?? (unique ? remaining : null));
}

export function tokenBreakdown(usage) {
  const { input, output } = normalizeUsage("ai-sdk", usage);
  const i = usage.inputTokenDetails;
  const o = usage.outputTokenDetails;
  const [uncached, cacheRead, cacheWrite] = split(input, [
    i?.noCacheTokens,
    i?.cacheReadTokens,
    i?.cacheWriteTokens,
  ]);
  const [text, reasoning] = split(output, [o?.textTokens, o?.reasoningTokens]);
  return { input, output, uncached, cacheRead, cacheWrite, text, reasoning };
}

function estimate(counts, card) {
  if (card == null) return { estimateUsd: null, rateCard: null };
  const rateCard = { version: identifier(card.version) };
  let amount = 0n;
  let complete = true;
  for (const name of [
    "uncached",
    "cacheRead",
    "cacheWrite",
    "text",
    "reasoning",
  ]) {
    const n = counts[name];
    const rate = card[name] == null ? null : units(card[name]);
    rateCard[name] = rate === null ? null : decimal(rate, 12);
    if (n === null || (n > 0 && rate === null)) complete = false;
    else if (n > 0) amount += BigInt(n) * rate;
  }
  return { rateCard, estimateUsd: complete ? decimal(amount, 18) : null };
}

export function attribution(value = {}) {
  const out = {};
  for (const name of ["organizationId", "projectId", "actorId", "payerId"]) {
    if (value[name] != null) out[name] = identifier(value[name]);
  }
  if (value.payer != null) {
    if (!["personal", "organization"].includes(value.payer))
      throw Error("Unknown payer");
    out.payer = value.payer;
  }
  return out;
}

export function gatewayCharge(metadata) {
  const g = metadata?.gateway;
  if (!g) return null;
  if (g.gatewayCost != null)
    return { usd: decimal(units(g.gatewayCost), 12), source: "gateway-total" };
  if (g.cost == null) return null;
  if (g.surchargeCost != null)
    return {
      usd: decimal(units(g.cost) + units(g.surchargeCost), 12),
      source: "gateway-total",
    };
  // Legacy responses can omit surcharges. Do not represent inference as a final bill.
  return { usd: decimal(units(g.cost), 12), source: "gateway-inference" };
}

export function measureStep({ usage, provider, model, rateCard, charge }) {
  const counts = tokenBreakdown(usage);
  const { estimateUsd, rateCard: snapshot } = estimate(counts, rateCard);
  const reportedUsd = charge == null ? null : decimal(units(charge.usd), 12);
  return {
    provider: identifier(provider),
    model: identifier(model),
    ...counts,
    rateCard: snapshot,
    estimateUsd,
    reportedUsd,
    chargeSource: charge == null ? null : identifier(charge.source),
    costUsd: reportedUsd ?? estimateUsd,
    basis:
      reportedUsd != null
        ? "reported"
        : estimateUsd != null
          ? "estimated"
          : "unknown",
  };
}
