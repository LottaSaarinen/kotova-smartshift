import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAppState } from "@/state/AppStateProvider";
import { PageHeader } from "@/components/app/common";
import { VisitPanel } from "@/components/app/VisitPanel";
import { summarizeEmployeeDay } from "@/domain/scheduling/dayRoute";
import { addDays, formatDateFi, formatTime, isoWeekday } from "@/domain/time";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/vuorot")({
  head: () => ({ meta: [{ title: "Vuorosuunnittelu – Kotova SmartShift" }] }),
  component: Schedule,
});

const STATUS_STYLE: Record<string, string> = {
  planned: "border-primary/30 bg-primary/5",
  in_progress: "border-primary bg-primary/15",
  completed: "border-border bg-muted text-muted-foreground",
  cancelled: "border-border bg-muted text-muted-foreground line-through",
  needs_reassignment: "border-destructive bg-destructive/10",
};

/** Week calendar: employees × weekdays. Clicking a visit opens its action panel. */
function Schedule() {
  const { state } = useAppState();
  const monday = addDays(state.demoToday, 1 - isoWeekday(state.demoToday));
  const [weekStart, setWeekStart] = useState(monday);
  const [selected, setSelected] = useState<string | null>(null);
  const days = [0, 1, 2, 3, 4].map((d) => addDays(weekStart, d));
  const cust = (id: string) => state.customers.find((c) => c.id === id)?.name ?? id;

  return (
    <div>
      <PageHeader
        title="Vuorosuunnittelu"
        description={`Viikko ${formatDateFi(days[0]!)} – ${formatDateFi(days[4]!)}`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setWeekStart(addDays(weekStart, -7))}>← Edellinen</Button>
            <Button variant="outline" size="sm" onClick={() => setWeekStart(monday)}>Tämä viikko</Button>
            <Button variant="outline" size="sm" onClick={() => setWeekStart(addDays(weekStart, 7))}>Seuraava →</Button>
          </>
        }
      />
      {selected && <div className="mb-4"><VisitPanel key={selected} visitId={selected} onClose={() => setSelected(null)} /></div>}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[900px] table-fixed text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="w-40 p-2 text-left font-medium">Työntekijä</th>
              {days.map((d) => (
                <th key={d} className={cn("p-2 text-left font-medium", d === state.demoToday && "text-primary")}>{formatDateFi(d)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state.employees.map((e) => (
              <tr key={e.id} className="border-b align-top last:border-0">
                <td className="p-2 font-medium">{e.name}</td>
                {days.map((d) => {
                  const visits = state.visits.filter((v) => v.employeeId === e.id && v.date === d).sort((a, b) => a.start - b.start);
                  const sum = summarizeEmployeeDay(state, e, d);
                  const absent = state.absences.some((a) => a.employeeId === e.id && d >= a.startDate && d <= a.endDate);
                  return (
                    <td key={d} className={cn("space-y-1 p-1.5", absent && "bg-destructive/5")}>
                      {absent && <div className="text-xs font-medium text-destructive">Poissa</div>}
                      {visits.map((v) => (
                        <button
                          key={v.id}
                          onClick={() => setSelected(v.id)}
                          className={cn("block w-full rounded border px-2 py-1 text-left", STATUS_STYLE[v.status], selected === v.id && "ring-2 ring-ring")}
                        >
                          <div className="text-xs">{formatTime(v.start)}–{formatTime(v.end)}</div>
                          <div className="truncate text-xs font-medium">{cust(v.customerId)}</div>
                        </button>
                      ))}
                      {sum.visitCount > 0 && (
                        <div className="text-[11px] text-muted-foreground">
                          {Math.round(sum.utilization * 100)} % · siirt. {sum.travelMinutes} min{sum.missingBreak && " · ei taukoa"}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
