import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppState } from "@/state/AppStateProvider";
import { assignVisit, cancelVisit, reportEmployeeObstacle, recordActualTime, startVisit } from "@/domain/commands";
import { validateAssignment } from "@/domain/scheduling/validation";
import { formatDateFi, formatTime, parseTime } from "@/domain/time";
import { formatEuro } from "@/domain/money";
import { IssueList, StatusBadge, notify, selectClass } from "./common";

/**
 * Details and actions for one visit. The move form shows a live result of
 * the same `validateAssignment` the command runs, so the supervisor sees
 * errors before saving; the command still re-validates on save.
 */
export function VisitPanel({ visitId, onClose }: { visitId: string; onClose: () => void }) {
  const { state, run } = useAppState();
  const visit = state.visits.find((v) => v.id === visitId);
  const [employeeId, setEmployeeId] = useState(visit?.employeeId ?? "");
  const [date, setDate] = useState(visit?.date ?? "");
  const [time, setTime] = useState(visit ? formatTime(visit.start) : "");
  const [minutes, setMinutes] = useState(visit ? String(visit.end - visit.start) : "");
  const [reason, setReason] = useState("");
  if (!visit) return null;
  const customer = state.customers.find((c) => c.id === visit.customerId);
  const employee = state.employees.find((e) => e.id === visit.employeeId);
  const editable = visit.status === "planned" || visit.status === "needs_reassignment" || visit.status === "in_progress";
  const start = parseTime(time);
  const preview =
    start !== null && date
      ? validateAssignment(state, { visitId: visit.id, customerId: visit.customerId, employeeId, date, start, end: start + visit.end - visit.start })
      : null;

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">{customer?.name}</div>
          <div className="text-sm text-muted-foreground">
            {formatDateFi(visit.date)} {formatTime(visit.start)}–{formatTime(visit.end)} · {employee?.name}
          </div>
          <div className="mt-1 flex gap-2 text-sm"><StatusBadge status={visit.status} /> {formatEuro(visit.priceCents)}{visit.isRework && " · uusintakäynti"}</div>
          {visit.actualMinutes !== null && <div className="text-sm">Toteutunut: {visit.actualMinutes} min</div>}
          {visit.cancelReason && <div className="text-sm">Peruutuksen syy: {visit.cancelReason}</div>}
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>Sulje</Button>
      </div>

      {editable && (
        <>
          <div className="space-y-2">
            <div className="text-sm font-medium">Siirrä tai vaihda työntekijä</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select aria-label="Työntekijä" className={selectClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
              <Input aria-label="Päivä" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              <Input aria-label="Aloitusaika" placeholder="HH:MM" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            {start === null && <div className="text-sm text-destructive">Anna aika muodossa HH:MM.</div>}
            {preview && <IssueList errors={preview.errors} warnings={preview.warnings} />}
            {preview?.valid && <div className="text-sm text-muted-foreground">✓ Muutos on sallittu.</div>}
            <Button
              size="sm"
              disabled={!preview?.valid}
              onClick={() => start !== null && notify(run((s, now) => assignVisit(s, { visitId: visit.id, employeeId, date, start, reason: "Manuaalinen siirto" }, now)), "Käynti päivitetty")}
            >
              Tallenna muutos
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {visit.status === "planned" && (
              <Button size="sm" variant="outline" onClick={() => notify(run((s, now) => startVisit(s, visit.id, now)), "Käynti aloitettu")}>Aloita käynti</Button>
            )}
            <Input aria-label="Toteutunut työaika (min)" className="w-28" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            <Button size="sm" variant="outline" onClick={() => notify(run((s, now) => recordActualTime(s, visit.id, Number(minutes), now)), "Työaika kirjattu")}>
              Kirjaa toteutunut aika (min)
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Input aria-label="Peruutuksen syy" className="w-64" placeholder="Syy (pakollinen)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button size="sm" variant="destructive" onClick={() => notify(run((s, now) => cancelVisit(s, visit.id, reason, now)), "Asiakkaan peruutus kirjattu, työaika vapautui")}>Asiakas perui</Button>
            {visit.status === "planned" && (
              <Button size="sm" variant="outline" onClick={() => notify(run((s, now) => reportEmployeeObstacle(s, visit.id, reason, now)), "Käynti siirretty poikkeamiin sijaishakuun")}>Työntekijän este</Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
