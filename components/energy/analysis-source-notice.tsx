import type { EonAnalysis } from "@/lib/energy/eon-analysis";

export function AnalysisSourceNotice({ source, analysis, error }: { source: "eon" | "manual"; analysis: EonAnalysis | null; error: boolean }) {
  const cutoff = analysis ? new Intl.DateTimeFormat("hu-HU", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Budapest" }).format(new Date(analysis.cutoffAt)) : null;
  const coverage = analysis ? analysis.coveragePercent.toLocaleString("hu-HU", { maximumFractionDigits: 2 }) : null;
  return <section className="card mb-4 p-4 text-sm">
    <p className="font-black">{source === "eon" ? "Elsődleges adatforrás: E.ON távleolvasás" : "Tartalék adatforrás: kézi mérőállások"}</p>
    {analysis && <p className="mt-1 text-slate-600">E.ON-adatok eddig: {cutoff} · lefedettség az utolsó adatig: {coverage}%.</p>}
    {source === "manual" && <p className="mt-2 text-amber-800">{error ? "Az E.ON-adatok lekérése sikertelen." : analysis ? "Az E.ON-lefedettség 99,5% alatti." : "Az aktuális időszakhoz nincs E.ON-adat."} A statisztika és az előrejelzés átmenetileg kézi adatokból készül.</p>}
    {analysis && analysis.missingIntervals > 0 && <p className="mt-2 text-amber-800">{analysis.missingIntervals} hiányzó 15 perces intervallum. Az E.ON összeg csak a beérkezett méréseket tartalmazza; az előrejelzés emiatt bizonytalanabb.</p>}
    {analysis?.stale && <p className="mt-2 text-amber-800">Az E.ON-adat több mint 48 órája nem frissült; az eredmények a fenti időpontig érvényesek.</p>}
    {analysis?.boundaryApproximate && <p className="mt-2 text-amber-800">A nyitóhatár naptári napra vagy teljes 15 perces intervallumra igazított; a határnál lehet eltérés.</p>}
    {source === "eon" && <p className="mt-2 text-slate-600">Az aktuális időszak hálózati adatai E.ON-ból, a korábbi időszakok és a hivatalos zárások a meglévő mérőállásokból származnak.</p>}
  </section>;
}
