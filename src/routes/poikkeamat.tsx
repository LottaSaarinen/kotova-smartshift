import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppState } from "@/state/AppStateProvider";
import { IssueList, PageHeader, notify, selectClass } from "@/components/app/common";
import { assignVisit, cancelVisit, describeVisit, markExceptionWaiting, reportAbsence } from "@/domain/commands";
import { findAlternativeSlots, findSubstitutes } from "@/domain/scheduling/substitutes";
import { formatDateFi, formatTime } from "@/domain/time";
import { formatEuro } from "@/domain/money";

export const Route = createFileRoute("/poikkeamat")({
  head: () => ({ meta: [{ title: "Poikkeamat – Kotova SmartShift" }] }),
  component: Exceptions,
});

/** Absence reporting, exception queue, substitute suggestions and notification drafts. */
function Exceptions() {
  const { state, run } = useAppState();
  const [employeeId, setEmployeeId] = useState(state.employees[0]?.id ?? "");
  const [startDate, setStartDate] = useState(state.demoToday);
  const [endDate, setEndDate] = useState(state.demoToday);
  const [reason, setReason] = useState("Sairausloma");
  const open = state.exceptions.filter((e) => e.status !== "resolved");
  const resolved = state.exceptions.filter((e) => e.status === "resolved");

  return (
    <div className="space-y-8">
      <PageHeader title="Poissaolot ja poikkeamat" description="Ilmoita poissaolo; käynnit siirtyvät käsittelyyn ja järjestelmä ehdottaa sijaiset." />
      <section className="rounded-lg border bg-card p-4">
        <h2 className="mb-3 font-semibold">Ilmoita poissaolo</h2>
        <div className="flex flex-wrap items-end gap-2">
          <select aria-label="Poissa oleva työntekijä" className={selectClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            {state.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <Input aria-label="Alkupäivä" type="date" className="w-40" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <Input aria-label="Loppupäivä" type="date" className="w-40" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <Input aria-label="Syy" className="w-48" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button onClick={() => notify(run((s, now) => reportAbsence(s, { employeeId, startDate, endDate, reason }, now)), "Poissaolo ilmoitettu")}>Ilmoita poissaolo</Button>
        </div>
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Avoimet poikkeamat ({open.length})</h2>
        {open.length === 0 && <p className="text-sm text-muted-foreground">Ei avoimia poikkeamia.</p>}
        <div className="space-y-4">{open.map((e) => <ExceptionCard key={e.id} exceptionId={e.id} />)}</div>
      </section>

      {resolved.length > 0 && (
        <section>
          <h2 className="mb-3 font-semibold">Ratkaistut</h2>
          <ul className="space-y-1 text-sm">{resolved.map((e) => <li key={e.id}>{e.id}: {e.resolution}</li>)}</ul>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-semibold">Ilmoitusluonnokset ({state.notifications.length})</h2>
        <p className="mb-2 text-xs text-muted-foreground">Demo ei lähetä viestejä; luonnokset näytetään tässä.</p>
        <ul className="space-y-2">
          {state.notifications.slice(0, 10).map((n) => (
            <li key={n.id} className="rounded-lg border p-3 text-sm">
              <div className="font-medium">{n.recipientType === "customer" ? "Asiakas" : "Työntekijä"}: {n.recipientName} – {n.subject}</div>
              <div className="text-muted-foreground">{n.body}</div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ExceptionCard({ exceptionId }: { exceptionId: string }) {
  const { state, run } = useAppState();
  const [note, setNote] = useState("");
  const exc = state.exceptions.find((e) => e.id === exceptionId)!;
  const visit = state.visits.find((v) => v.id === exc.visitId)!;
  const absent = state.employees.find((e) => e.id === visit.employeeId);
  const analysis = findSubstitutes(state, visit.id);
  const alternatives = analysis.candidates.length === 0 ? findAlternativeSlots(state, visit.id) : [];

  return (
    <div className="rounded-lg border bg-card p-4" data-testid="exception-card">
      <div className="font-medium">{describeVisit(state, visit)}</div>
      <div className="text-sm text-muted-foreground">Alkuperäinen työntekijä: {absent?.name} · tila: {exc.status === "waiting" ? "odottaa" : "avoin"}</div>

      <h3 className="mt-3 text-sm font-semibold">Sijaisehdotukset (paras ensin)</h3>
      {analysis.candidates.length === 0 && <p className="text-sm text-muted-foreground">Kukaan ei voi ottaa käyntiä tälle päivälle.</p>}
      <ol className="mt-2 space-y-2">
        {analysis.candidates.map((c, i) => (
          <li key={c.employee.id} className="flex flex-col gap-2 rounded border p-3 text-sm sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="font-medium">{i + 1}. {c.employee.name} · {formatTime(c.start)}–{formatTime(c.end)} · pisteet {Math.round(c.score * 100)}</div>
              <div className="text-muted-foreground">{c.reasons.join(" · ")}</div>
              <div className="text-muted-foreground">Kustannusvaikutus {c.extraCostCents >= 0 ? "+" : ""}{formatEuro(c.extraCostCents, true)}</div>
              <IssueList errors={[]} warnings={c.warnings} />
            </div>
            <Button size="sm" className="shrink-0" onClick={() => notify(run((s, now) => assignVisit(s, { visitId: visit.id, employeeId: c.employee.id, date: visit.date, start: c.start, reason: "Sijainen hyväksytty" }, now)), `Sijainen ${c.employee.name} hyväksytty`)}>
              Hyväksy sijainen
            </Button>
          </li>
        ))}
      </ol>

      {alternatives.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-semibold">Vaihtoehtoiset ajankohdat</h3>
          <ul className="mt-2 space-y-1">
            {alternatives.map((a) => (
              <li key={`${a.employee.id}${a.date}`} className="flex items-center justify-between gap-2 text-sm">
                <span>{formatDateFi(a.date)} {formatTime(a.start)} · {a.employee.name} (+{a.addedTravelMinutes} min siirtymä)</span>
                <Button size="sm" variant="outline" onClick={() => notify(run((s, now) => assignVisit(s, { visitId: visit.id, employeeId: a.employee.id, date: a.date, start: a.start, reason: "Siirretty toiseen päivään" }, now)), "Käynti siirretty")}>Siirrä</Button>
              </li>
            ))}
          </ul>
        </>
      )}

      {analysis.rejected.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Miksi muut eivät sovi ({analysis.rejected.length})</summary>
          <ul className="mt-1 space-y-1">
            {analysis.rejected.map((r) => <li key={r.employee.id}><b>{r.employee.name}:</b> {r.reasons.map((x) => x.message).join(" ")}</li>)}
          </ul>
        </details>
      )}

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Input aria-label="Huomio tai peruutuksen syy" className="w-64" placeholder="Huomio / syy" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button size="sm" variant="outline" onClick={() => notify(run((s, now) => markExceptionWaiting(s, exc.id, note, now)), "Merkitty odottamaan")}>Odottaa</Button>
        <Button size="sm" variant="destructive" onClick={() => notify(run((s, now) => cancelVisit(s, visit.id, note, now)), "Käynti peruttu")}>Peru käynti</Button>
      </div>
    </div>
  );
}
