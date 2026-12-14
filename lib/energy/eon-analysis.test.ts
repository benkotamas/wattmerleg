import { describe, expect, it } from "vitest";
import { buildEonAnalysis, type EonInterval } from "./eon-analysis";
import type { SettlementPeriod } from "../types";
import { localIsoDate, zonedMidnightUtc } from "../weather/date";

const quarter = 900000;
function period(start: string, exact = true): SettlementPeriod {
  const opening = zonedMidnightUtc(start).toISOString();
  return { id: "p", start_date: start, opening_reading_at: exact ? opening : null,
    end_date: null, opening_consumption_meter_kwh: 1000, opening_production_meter_kwh: 2000,
    closing_consumption_meter_kwh: null, closing_production_meter_kwh: null,
    status: "open", created_at: opening };
}
function rows(start: number, count: number): EonInterval[] {
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(start + i * quarter);
    return { interval_start_utc: date.toISOString(), local_date: localIsoDate(date), import_kwh: "1.25", export_kwh: 0.5 };
  });
}
describe("E.ON analysis read model", () => {
  it("uses interval totals, creates virtual daily endpoints and keeps the original meters untouched", () => {
    const p = period("2026-08-31"), start = Date.parse(p.opening_reading_at!);
    const result = buildEonAnalysis(p, rows(start, 192), start + 192 * quarter)!;
    expect(result.usableForAnalysis).toBe(true);
    expect(result.coveragePercent).toBe(100);
    expect(result.readings).toHaveLength(3);
    expect(result.readings.at(-1)?.consumption_meter_kwh).toBe(1240);
    expect(result.readings.at(-1)?.production_meter_kwh).toBe(2096);
    expect(result.cutoffAt).toBe(zonedMidnightUtc("2026-09-02").toISOString());
    expect(p.opening_consumption_meter_kwh).toBe(1000);
  });
  it("rejects large gaps for primary analysis and does not invent energy", () => {
    const p = period("2026-08-04"), start = Date.parse(p.opening_reading_at!);
    const result = buildEonAnalysis(p, rows(start, 96).filter((_, i) => i !== 10), start + 96 * quarter)!;
    expect(result.missingIntervals).toBe(1);
    expect(result.usableForAnalysis).toBe(false);
    expect(result.readings.at(-1)?.consumption_meter_kwh).toBe(1118.75);
  });
  it("discloses a small gap while retaining E.ON as the primary source", () => {
    const p = period("2026-08-04"), start = Date.parse(p.opening_reading_at!);
    const result = buildEonAnalysis(p, rows(start, 960).filter((_, i) => i !== 10), start + 960 * quarter)!;
    expect(result.missingIntervals).toBe(1);
    expect(result.usableForAnalysis).toBe(true);
  });
  it("supports 92- and 100-interval daylight-saving days", () => {
    for (const [day, count] of [["2026-03-29", 92], ["2026-10-25", 100]] as const) {
      const p = period(day), start = Date.parse(p.opening_reading_at!);
      const result = buildEonAnalysis(p, rows(start, count), start + count * quarter)!;
      expect(result.coveragePercent).toBe(100);
      expect(result.readings).toHaveLength(2);
    }
  });
  it("flags stale and date-only opening data", () => {
    const p = period("2026-08-04", false), start = zonedMidnightUtc(p.start_date).getTime();
    const result = buildEonAnalysis(p, rows(start, 96), start + 4 * 86400000)!;
    expect(result.boundaryApproximate).toBe(true);
    expect(result.stale).toBe(true);
  });
  it("excludes unfinished intervals and handles empty data", () => {
    const p = period("2026-08-04"), start = Date.parse(p.opening_reading_at!);
    expect(buildEonAnalysis(p, [], start + quarter)).toBeNull();
    expect(buildEonAnalysis(p, rows(start, 2), start + quarter + 1000)?.availableIntervals).toBe(1);
  });
  it("rejects duplicates and invalid quantities", () => {
    const p = period("2026-08-04"), start = Date.parse(p.opening_reading_at!);
    const [row] = rows(start, 1);
    expect(() => buildEonAnalysis(p, [row, row], start + quarter)).toThrow("DUPLICATE_EON_INTERVAL");
    expect(() => buildEonAnalysis(p, [{ ...row, import_kwh: -1 }], start + quarter)).toThrow("INVALID_EON_INTERVAL");
  });
});
