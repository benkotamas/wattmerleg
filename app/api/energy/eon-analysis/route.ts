import { NextResponse } from "next/server";
import { eonImportContext } from "@/lib/eon-import/route-auth";
import { accessFail, noStore } from "@/lib/eon-import/http";
import { buildEonAnalysis, eonPeriodStart, type EonInterval } from "@/lib/energy/eon-analysis";
import type { SettlementPeriod } from "@/lib/types";

export const runtime = "nodejs";
const PAGE_SIZE = 1000;
const unavailable = () => NextResponse.json({ error: { code: "EON_ANALYSIS_UNAVAILABLE" } }, { status: 503, headers: noStore });

export async function GET() {
  const auth = await eonImportContext();
  if (auth.access !== "allowed") return accessFail(auth.access);
  try {
    const periodResult = await auth.client.from("settlement_periods").select("*")
      .eq("user_id", auth.userId).eq("status", "open")
      .order("start_date", { ascending: false }).limit(1).maybeSingle();
    if (periodResult.error) return unavailable();
    if (!periodResult.data) return NextResponse.json({ analysis: null }, { headers: noStore });
    const period = periodResult.data as SettlementPeriod;
    const start = new Date(eonPeriodStart(period)).toISOString();
    const now = Date.now(), end = new Date(Math.floor(now / 900000) * 900000).toISOString();
    const rows: EonInterval[] = [];
    let cursor: string | null = null;
    // Keyset pagination, bounded by the request's initial cutoff. RLS and the
    // explicit owner predicate apply to every page.
    for (;;) {
      let query = auth.client.from("eon_interval_readings")
        .select("interval_start_utc,local_date,import_kwh,export_kwh")
        .eq("user_id", auth.userId).gte("interval_start_utc", start)
        .lt("interval_start_utc", end).order("interval_start_utc", { ascending: true })
        .limit(PAGE_SIZE);
      if (cursor) query = query.gt("interval_start_utc", cursor);
      const result = await query;
      if (result.error || !result.data) return unavailable();
      const page = result.data as EonInterval[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
      const next = page[page.length - 1].interval_start_utc;
      if (cursor && Date.parse(next) <= Date.parse(cursor)) return unavailable();
      cursor = next;
    }
    return NextResponse.json({ analysis: buildEonAnalysis(period, rows, now) }, { headers: noStore });
  } catch {
    return unavailable();
  }
}
