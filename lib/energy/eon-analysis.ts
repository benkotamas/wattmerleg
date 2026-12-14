import type { MeterReading, SettlementPeriod } from "../types";
import { zonedMidnightUtc } from "../weather/date";

const INTERVAL_MS = 15 * 60 * 1000;
const MIN_COVERAGE = 99.5;

export interface EonInterval {
  interval_start_utc: string;
  local_date: string;
  import_kwh: number | string;
  export_kwh: number | string;
}

export interface EonAnalysis {
  periodId: string;
  periodStartAt: string;
  cutoffAt: string;
  coveragePercent: number;
  missingIntervals: number;
  availableIntervals: number;
  stale: boolean;
  boundaryApproximate: boolean;
  usableForAnalysis: boolean;
  readings: MeterReading[];
}

// These are virtual cumulative points for the existing forecast engine only.
// Never persist them or use them for editing, official readings or closing.
export function eonPeriodStart(period: SettlementPeriod): number {
  return period.opening_reading_at
    ? Date.parse(period.opening_reading_at)
    : zonedMidnightUtc(period.start_date).getTime();
}

export function buildEonAnalysis(period: SettlementPeriod, rows: EonInterval[], now = Date.now()): EonAnalysis | null {
  const opening = eonPeriodStart(period);
  if (!Number.isFinite(opening)) throw new Error("INVALID_EON_PERIOD_START");
  const first = Math.ceil(opening / INTERVAL_MS) * INTERVAL_MS;
  const lastAllowedEnd = Math.floor(now / INTERVAL_MS) * INTERVAL_MS;
  const sorted = rows.map(row => {
    const start = Date.parse(row.interval_start_utc);
    const consumption = Number(row.import_kwh), production = Number(row.export_kwh);
    if (!Number.isFinite(start) || start % INTERVAL_MS !== 0 ||
        !Number.isFinite(consumption) || consumption < 0 ||
        !Number.isFinite(production) || production < 0 ||
        (typeof row.import_kwh !== "number" && (typeof row.import_kwh !== "string" || !row.import_kwh.trim())) ||
        (typeof row.export_kwh !== "number" && (typeof row.export_kwh !== "string" || !row.export_kwh.trim()))) throw new Error("INVALID_EON_INTERVAL");
    return { start, consumption, production, date: row.local_date };
  }).filter(row => row.start >= first && row.start + INTERVAL_MS <= lastAllowedEnd)
    .sort((a, b) => a.start - b.start);
  if (!sorted.length) return null;
  let previous = -Infinity;
  let consumption = Number(period.opening_consumption_meter_kwh);
  let production = Number(period.opening_production_meter_kwh);
  if (!Number.isFinite(consumption) || !Number.isFinite(production) || consumption < 0 || production < 0) throw new Error("INVALID_OPENING_METERS");
  const point = (at: number): MeterReading => ({
    id: "eon-virtual-" + period.id + "-" + at,
    reading_at: new Date(at).toISOString(),
    consumption_meter_kwh: consumption,
    production_meter_kwh: production,
    note: "Virtuális E.ON összesítés – nem hivatalos mérőállás",
    settlement_period_id: period.id,
    created_at: new Date(at).toISOString(),
    updated_at: new Date(at).toISOString(),
  });
  const readings = [point(first)];
  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    if (row.start <= previous) throw new Error("DUPLICATE_EON_INTERVAL");
    previous = row.start;
    // Do not redistribute energy across a missing day/month boundary.
    // The zero-change virtual endpoint separates unknown coverage from the
    // observed day; the missing-interval notice remains mandatory.
    if (i > 0 && sorted[i - 1].date !== row.date && Date.parse(readings[readings.length - 1].reading_at) < row.start) {
      readings.push(point(row.start));
    }
    consumption += row.consumption;
    production += row.production;
    // Keep an exact endpoint at the end of each local day and at the cutoff.
    if (i === sorted.length - 1 || sorted[i + 1].date !== row.date) {
      readings.push(point(row.start + INTERVAL_MS));
    }
  }
  const cutoff = previous + INTERVAL_MS;
  const expected = (cutoff - first) / INTERVAL_MS;
  const missing = expected - sorted.length;
  const coverage = sorted.length / expected * 100;
  const stale = now - cutoff > 48 * 60 * 60 * 1000;
  return {
    periodId: period.id, periodStartAt: new Date(first).toISOString(),
    cutoffAt: new Date(cutoff).toISOString(), coveragePercent: coverage,
    missingIntervals: missing, availableIntervals: sorted.length,
    stale, boundaryApproximate: !period.opening_reading_at || first !== opening,
    // Small gaps are explicitly disclosed. Larger gaps must not silently
    // become zero consumption in the existing forecast/statistics engine.
    usableForAnalysis: coverage >= MIN_COVERAGE,
    readings,
  };
}
