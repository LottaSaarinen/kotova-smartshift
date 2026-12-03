import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAppState } from "@/state/AppStateProvider";
import { Kpi, PageHeader, ProfitBadge } from "@/components/app/common";
import {
  calculateProfitability, improvementSuggestions, lifetimeValueCents, periodDays, simulate, targetPriceCents,
  type CustomerProfit,
} from "@/domain/profitability";
import { formatEuro, formatPercent } from "@/domain/money";
import { addDays } from "@/domain/time";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/kannattavuus")({
  head: () => ({ meta: [{ title: "Asiakaskannattavuus – Kotova SmartShift" }] }),
  component: Profitability,
});

type Period = "actual" | "planned";

/** Margin per labour hour (worked minutes, not travel). */
const perHour = (p: { marginCents: number; workedMinutes: number }) =>
  p.workedMinutes > 0 ? Math.round((p.marginCents * 60) / p.workedMinutes) : 0;

/**
 * Customer profitability. "Toteutunut" = last 4 weeks of completed visits
 * with recorded actual minutes; "Suunniteltu" = next 3 weeks with planned
 * durations. Both come from the same `calculateProfitability`.
 */
function Profitability() {
  const { state } = useAppState();
  const today = state.demoToday;
  const [period, setPeriod] = useState<Period>("actual");
  const [from, to] = period === "actual" ? [addDays(today, -28), addDays(today, -1)] : [today, addDays(today, 20)];
  const rows = calculateProfitability(state, from, to).filter((r) => r.visitCount > 0);
  const [selectedId, setSelectedId] = useState("c2");
  const selected = rows.find((r) => r.customer.id === selectedId) ?? rows[0];
  const total = rows.reduce((a, r) => ({ rev: a.rev + r.revenueCents, m: a.m + r.marginCents, min: a.min + r.workedMinutes }), { rev: 0, m: 0, min: 0 });
  const chart = rows.map((r) => ({ name: r.customer.name.replace(/^Asiakas /, ""), kate: Math.round(r.marginCents / 100), cls: r.profitClass }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Asiakaskannattavuus"
        description="Liikevaihto ja kulut alv 0 %. Siirtymäkulut kohdistetaan reiteittäin."
        actions={(["actual", "planned"] as const).map((p) => (
          <button key={p} onClick={() => setPeriod(p)} className={cn("rounded-md border px-3 py-1.5 text-sm", period === p && "bg-primary text-primary-foreground")}>
            {p === "actual" ? "Toteutunut (4 vk)" : "Suunniteltu (3 vk)"}
          </button>
        ))}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Liikevaihto" value={formatEuro(total.rev)} />
        <Kpi label="Kate" value={formatEuro(total.m)} />
        <Kpi label="Kate-%" value={formatPercent(total.rev ? (total.m / total.rev) * 100 : null)} />
        <Kpi label="Kate / työtunti" value={formatEuro(total.min ? Math.round((total.m * 60) / total.min) : 0)} />
      </div>

      <div className="h-72 rounded-lg border bg-card p-3">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={60} />
            <YAxis tick={{ fontSize: 11 }} unit=" €" />
            <Tooltip formatter={(v) => [`${v} €`, "Kate"]} />
            <Bar dataKey="kate">
              {chart.map((c) => <Cell key={c.name} fill={c.kate < 0 ? "var(--destructive)" : c.cls === "good" ? "var(--primary)" : "var(--muted-foreground)"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>{["Asiakas", "Käynnit", "Liikevaihto", "Työ", "Siirtymät", "Muut", "Kate", "Kate-%", "€/työtunti", "Luokka"].map((h) => <th key={h} className="p-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.customer.id} onClick={() => setSelectedId(r.customer.id)} className={cn("cursor-pointer border-t hover:bg-muted/40", selected?.customer.id === r.customer.id && "bg-muted")}>
                <td className="p-2 font-medium">{r.customer.name}</td>
                <td className="p-2">{r.visitCount}</td>
                <td className="p-2">{formatEuro(r.revenueCents)}</td>
                <td className="p-2">{formatEuro(r.laborCents)}</td>
                <td className="p-2">{formatEuro(r.travelCents)}</td>
                <td className="p-2">{formatEuro(r.suppliesCents + r.otherCents + r.complaintCents)}</td>
                <td className="p-2">{formatEuro(r.marginCents)}</td>
                <td className="p-2">{formatPercent(r.marginRatio === null ? null : r.marginRatio * 100)}</td>
                <td className="p-2">{formatEuro(perHour(r))}</td>
                <td className="p-2"><ProfitBadge value={r.profitClass} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && <CustomerDetail key={`${selected.customer.id}${period}`} p={selected} days={periodDays(from, to)} />}
    </div>
  );
}

/** Explanation, suggestions, lifetime value and a what-if simulator for one customer. */
function CustomerDetail({ p, days }: { p: CustomerProfit; days: number }) {
  const [price, setPrice] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [travel, setTravel] = useState(0);
  const sim = simulate(p, { priceChangeRatio: price / 100, minutesChangePerVisit: minutes, travelReductionRatio: travel / 100 });
  const target = targetPriceCents(p);
  const slider = (label: string, value: number, set: (n: number) => void, min: number, max: number, unit: string) => (
    <label className="block text-sm">
      <span className="flex justify-between"><span>{label}</span><b>{value > 0 ? "+" : ""}{value} {unit}</b></span>
      <input aria-label={label} type="range" min={min} max={max} value={value} onChange={(e) => set(Number(e.target.value))} className="w-full accent-primary" />
    </label>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-lg border bg-card p-4 text-sm">
        <h2 className="mb-2 font-semibold">{p.customer.name}</h2>
        <ul className="space-y-1">
          <li>Työaika: suunniteltu {p.plannedMinutes} min, laskennassa {p.workedMinutes} min</li>
          <li>Siirtymät: {p.travelMinutes} min, {formatEuro(p.travelCents, true)}</li>
          <li>Tarvikkeet {formatEuro(p.suppliesCents, true)} · Reklamaatiot {formatEuro(p.complaintCents, true)}</li>
          <li>Kate / työtunti: {formatEuro(perHour(p), true)}</li>
          <li>Asiakkuuden arvioitu arvo (24 kk): <b>{formatEuro(lifetimeValueCents(p, days))}</b></li>
          {target !== null && <li>Tavoitehinta 30 %:n katteella: {formatEuro(target, true)} / käynti</li>}
        </ul>
        <h3 className="mt-3 font-semibold">Kehitysehdotukset</h3>
        <ul className="list-disc pl-5">
          {improvementSuggestions(p).map((s) => <li key={s}>{s}</li>)}
          {improvementSuggestions(p).length === 0 && <li>Asiakkuus on kunnossa.</li>}
        </ul>
      </div>
      <div className="space-y-3 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">Kannattavuussimulaattori</h2>
        {slider("Hinnanmuutos", price, setPrice, -20, 50, "%")}
        {slider("Työaika per käynti", minutes, setMinutes, -60, 60, "min")}
        {slider("Siirtymäkulujen vähennys", travel, setTravel, 0, 100, "%")}
        <div className="grid grid-cols-3 gap-2 text-sm">
          <Kpi label="Liikevaihto" value={formatEuro(sim.revenueCents)} />
          <Kpi label="Kate" value={formatEuro(sim.marginCents)} hint={`nyt ${formatEuro(p.marginCents)}`} />
          <Kpi label="Kate-%" value={formatPercent(sim.marginRatio === null ? null : sim.marginRatio * 100)} />
        </div>
      </div>
    </div>
  );
}
