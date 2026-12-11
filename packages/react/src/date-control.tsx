import React, { useState } from "react";
import {
  dateRangeSpecSchema,
  comparisonBaselineSchema,
  type DateFilterValue,
  type DateFilter,
} from "@flash_board/schema";

const standardPresets = [
  {
    id: "days7",
    label: "Last 7 complete days",
    range: { kind: "relative", unit: "day", count: 7 },
  },
  {
    id: "week",
    label: "Previous week",
    range: { kind: "relative", unit: "week", count: 1 },
  },
  {
    id: "month",
    label: "Previous month",
    range: { kind: "relative", unit: "month", count: 1 },
  },
  {
    id: "quarter",
    label: "Previous quarter",
    range: { kind: "relative", unit: "quarter", count: 1 },
  },
  {
    id: "year",
    label: "Previous year",
    range: { kind: "relative", unit: "year", count: 1 },
  },
] satisfies NonNullable<DateFilter["presets"]>;

/** Draft dates never trigger queries until the complete range has been applied. */
export function DateControl({
  control,
  value: selection,
  onChange,
}: {
  control: DateFilter;
  value: DateFilterValue;
  onChange: (range: DateFilterValue | undefined) => void;
}) {
  const value = selection?.kind === "comparison" ? selection.range : selection;
  const baseline =
    selection?.kind === "comparison"
      ? selection.baseline
      : control.comparison?.baseline;
  const baselineMode =
    typeof baseline === "string"
      ? baseline
      : baseline?.kind === "absolute"
        ? "custom"
        : "saved";
  const [compareMode, setCompareMode] = useState(baselineMode);
  const [previousStart, setPreviousStart] = useState(
    typeof baseline === "object" && baseline.kind === "absolute"
      ? baseline.start
      : "",
  );
  const [previousEnd, setPreviousEnd] = useState(
    typeof baseline === "object" && baseline.kind === "absolute"
      ? baseline.end
      : "",
  );
  const presets = control.presets ?? [
    ...standardPresets,
    ...(["day", "week", "month", "quarter", "year"] as const).map((unit) => ({
      id: `current_${unit}`,
      label: `This ${unit} to date`,
      range: { kind: "current" as const, unit },
    })),
    ...(control.targets.every((t) => t.type === "timestamp")
      ? [
          {
            id: "hours24",
            label: "Last 24 hours",
            range: {
              kind: "rolling" as const,
              unit: "hour" as const,
              count: 24,
            },
          },
        ]
      : []),
  ];
  const equal = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  const match = presets.findIndex((p) => equal(p.range, value));
  const savedRange =
    value && value.kind !== "absolute"
      ? value
      : control.defaultRange && control.defaultRange.kind !== "absolute"
        ? control.defaultRange
        : undefined;
  const initial =
    value === null
      ? "all"
      : match >= 0
        ? `preset:${match}`
        : value.kind === "absolute"
          ? "custom"
          : "saved";
  const [mode, setMode] = useState(initial);
  const [start, setStart] = useState(
    value?.kind === "absolute" ? value.start : "",
  );
  const [end, setEnd] = useState(value?.kind === "absolute" ? value.end : "");
  const [error, setError] = useState("");
  function apply(event: React.FormEvent) {
    event.preventDefault();
    const candidate =
      mode === "all"
        ? null
        : mode === "custom"
          ? { kind: "absolute", start, end }
          : mode === "saved"
            ? savedRange
            : presets[Number(mode.split(":")[1])]?.range;
    if (candidate === null) {
      setError("");
      onChange(null);
      return;
    }
    const parsed = dateRangeSpecSchema.safeParse(candidate);
    if (!parsed.success) {
      setError("Choose valid dates, with the end after the start.");
      return;
    }
    setError("");
    if (control.comparison) {
      const candidateBaseline =
        compareMode === "custom"
          ? { kind: "absolute", start: previousStart, end: previousEnd }
          : compareMode === "saved"
            ? baseline
            : compareMode;
      const parsedBaseline =
        comparisonBaselineSchema.safeParse(candidateBaseline);
      if (!parsedBaseline.success) {
        setError("Choose a valid comparison period.");
        return;
      }
      onChange({
        kind: "comparison",
        range: parsed.data,
        baseline: parsedBaseline.data,
      });
    } else onChange(parsed.data);
  }
  return (
    <form
      className="fb-date-control"
      onSubmit={apply}
      aria-label={`${control.label} date filter`}
    >
      <label className="fb-date-period">
        {control.label}
        <select
          aria-label={control.label}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            setError("");
          }}
        >
          {!control.comparison && (
            <option value="all">All available dates</option>
          )}
          {savedRange && <option value="saved">Saved reporting period</option>}
          {presets.map((preset, i) => (
            <option key={preset.id} value={`preset:${i}`}>
              {preset.label}
            </option>
          ))}
          <option value="custom">Custom dates</option>
        </select>
      </label>
      {mode === "custom" && (
        <>
          <label>
            Start date
            <input
              type="date"
              min="0100-01-01"
              max="9999-12-31"
              aria-label={`${control.label} start date`}
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            End date (exclusive)
            <input
              type="date"
              min="0100-01-01"
              max="9999-12-31"
              aria-label={`${control.label} end date`}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </>
      )}
      {control.comparison && (
        <>
          <label className="fb-date-period">
            Compare with
            <select
              aria-label={`${control.label} compare with`}
              value={compareMode}
              onChange={(e) => {
                setCompareMode(e.target.value);
                setError("");
              }}
            >
              <option value="previous_period">Previous period</option>
              <option value="previous_year">Previous year</option>
              {typeof baseline === "object" && baseline.kind !== "absolute" && (
                <option value="saved">Saved comparison period</option>
              )}
              <option value="custom">Custom comparison dates</option>
            </select>
          </label>
          {compareMode === "custom" && (
            <>
              <label>
                Comparison start
                <input
                  type="date"
                  min="0100-01-01"
                  max="9999-12-31"
                  aria-label={`${control.label} comparison start date`}
                  value={previousStart}
                  onChange={(e) => setPreviousStart(e.target.value)}
                />
              </label>
              <label>
                Comparison end (exclusive)
                <input
                  type="date"
                  min="0100-01-01"
                  max="9999-12-31"
                  aria-label={`${control.label} comparison end date`}
                  value={previousEnd}
                  onChange={(e) => setPreviousEnd(e.target.value)}
                />
              </label>
            </>
          )}
        </>
      )}
      <div className="fb-date-actions">
        <button type="submit" className="fb-small-button">
          Apply dates
        </button>
        <button
          type="button"
          className="fb-small-button"
          onClick={() => {
            const range = control.defaultRange;
            const index = presets.findIndex((p) => equal(p.range, range));
            setMode(
              !range
                ? "all"
                : index >= 0
                  ? `preset:${index}`
                  : range.kind === "absolute"
                    ? "custom"
                    : "saved",
            );
            setStart(range?.kind === "absolute" ? range.start : "");
            setEnd(range?.kind === "absolute" ? range.end : "");
            setError("");
            const base = control.comparison?.baseline;
            setCompareMode(
              typeof base === "string"
                ? base
                : base?.kind === "absolute"
                  ? "custom"
                  : "saved",
            );
            setPreviousStart(
              typeof base === "object" && base.kind === "absolute"
                ? base.start
                : "",
            );
            setPreviousEnd(
              typeof base === "object" && base.kind === "absolute"
                ? base.end
                : "",
            );
            onChange(undefined);
          }}
        >
          Reset dates
        </button>
      </div>
      <p className="fb-date-hint">
        Dates apply within the dashboard’s reporting limits.
      </p>
      {error && (
        <p className="fb-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
