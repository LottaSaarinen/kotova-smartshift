import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { useAppState } from "@/state/AppStateProvider";
import { Kpi, PageHeader, StatusBadge, notify } from "@/components/app/common";
import { summarizeEmployeeDay } from "@/domain/scheduling/dayRoute";
import { detectScheduleConflicts } from "@/domain/scheduling/conflicts";
import { findRouteSuggestions } from "@/domain/scheduling/routeSuggestions";
import { calculateProfitability } from "@/domain/profitability";
import { assignVisit } from "@/domain/commands";
import { addDays, formatDateFi, formatTime } from "@/domain/time";
import { formatEuro } from "@/domain/money";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Yleiskatsaus – Kotova SmartShift" }] }),
  component: Overview,
});

/** Today's situation: KPIs, each employee's day, conflicts and route improvements. */
function Overview() {
  const { state, run } = useAppState();
  const today = state.demoToday;
  const todays = state.visits.filter((v) => v.date === today);
  const openExc = state.exceptions.filter((e) => e.status !== "resolved");
  const conflicts = detectScheduleConflicts(state, today);
  const suggestions = findRouteSuggestions(state, today, addDays(today, 6));
  const profits = calculateProfitability(state, addDays(today, -28), addDays(today, -1));
  const weak = profits.filter((p) => p.profitClass === "weak" || p.profitClass === "loss");
  const name = (id: string) => state.employees.find((e) => e.id === id)?.name ?? id;
  const cust = (id: string) => state.customers.find((c) => c.id === id)?.name ?? id;

  return (
    <div>
      <PageHeader title="Yleiskatsaus" description={`Tilanne ${formatDateFi(today)}`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Käyntejä tänään" value={todays.filter((v) => v.status !== "cancelled").length} />
        <Kpi label="Avoimet poikkeamat" value={openExc.length} />
        <Kpi label="Aikatauluristiriidat" value={conflicts.length} />
        <Kpi label="Reittiehdotukset (7 pv)" value={suggestions.length} />
        <Kpi label="Heikosti kannattavat" value={weak.length} hint="Edelliset 4 viikkoa" />
      </div>

      {openExc.length > 0 && (
        <div className="mt-4 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          {openExc.length} käyntiä odottaa uudelleenjärjestelyä. <Link to="/poikkeamat" className="font-medium underline">Käsittele poikkeamat</Link>
        </div>
      )}

      <h2 className="mt-8 mb-3 text-lg font-semibold">Työntekijöiden päivä</h2>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {state.employees.map((e) => {
          const sum = summarizeEmployeeDay(state, e, today);
          const visits = todays.filter((v) => v.employeeId === e.id).sort((a, b) => a.start - b.start);
          return (
            <div key={e.id} className="rounded-lg border bg-card p-4">
              <div className="flex items-baseline justify-between">
                <div className="font-medium">{e.name}</div>
                <div className="text-xs text-muted-foreground">Kuormitus {Math.round(sum.utilization * 100)} %</div>
              </div>
              <div className="text-xs text-muted-foreground">Siirtymät {sum.travelMinutes} min / {sum.travelKm} km{sum.missingBreak && " · ⚠️ tauko puuttuu"}</div>
              <ul className="mt-2 space-y-1 text-sm">
                {visits.length === 0 && <li className="text-muted-foreground">Ei käyntejä</li>}
                {visits.map((v) => (
                  <li key={v.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">{formatTime(v.start)} {cust(v.customerId)}</span>
                    <StatusBadge status={v.status} />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {conflicts.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 text-lg font-semibold">Ristiriidat</h2>
          <ul className="space-y-1 text-sm">
            {conflicts.map((c, i) => (
              <li key={i}>{formatDateFi(c.date)} {name(c.employeeId)}: {c.kind === "overlap" ? "päällekkäiset käynnit" : "liian lyhyt siirtymä"} ({c.minutes} min)</li>
            ))}
          </ul>
        </>
      )}

      <h2 className="mt-8 mb-3 text-lg font-semibold">Reittiehdotukset</h2>
      {suggestions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ei säästäviä siirtoja seuraavalle viikolle.</p>
      ) : (
        <ul className="space-y-2">
          {suggestions.map((s) => {
            const v = state.visits.find((x) => x.id === s.visitId)!;
            return (
              <li key={s.visitId} className="flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span>
                  {cust(v.customerId)} {formatDateFi(v.date)}: {name(s.fromEmployeeId)} → {name(s.toEmployeeId)}. Säästö {s.savedTravelMinutes} min, {formatEuro(s.savedCostCents)}.
                </span>
                <Button size="sm" variant="outline" onClick={() => notify(run((st, now) => assignVisit(st, { visitId: v.id, employeeId: s.toEmployeeId, date: v.date, start: v.start, reason: "Reittiehdotus" }, now)), "Käynti siirretty")}>
                  Hyväksy siirto
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
