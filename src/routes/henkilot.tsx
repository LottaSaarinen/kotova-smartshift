import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppState } from "@/state/AppStateProvider";
import { PageHeader, notify } from "@/components/app/common";
import { AREA_LABELS, CUSTOMER_STATUS_LABELS, FREQUENCY_LABELS, SERVICE_TYPE_LABELS } from "@/domain/models/labels";
import { formatEuro, parseEuroInput } from "@/domain/money";
import { formatTime } from "@/domain/time";
import { updateCustomerPrice } from "@/domain/commands";
import type { Customer } from "@/domain/models/types";

export const Route = createFileRoute("/henkilot")({
  head: () => ({ meta: [{ title: "Työntekijät ja asiakkaat – Kotova SmartShift" }] }),
  component: People,
});

const DAYS = ["ma", "ti", "ke", "to", "pe", "la", "su"];

function People() {
  const { state } = useAppState();
  return (
    <div className="space-y-8">
      <PageHeader title="Työntekijät ja asiakkaat" />
      <section className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left"><tr>{["Nimi", "Kotialue", "Työaika", "Päivät", "Max/pv", "Osaaminen", "Tuntikulu"].map((h) => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {state.employees.map((e) => (
              <tr key={e.id} className="border-t">
                <td className="p-2 font-medium">{e.name}</td>
                <td className="p-2">{AREA_LABELS[e.homeArea]}</td>
                <td className="p-2">{formatTime(e.workStart)}–{formatTime(e.workEnd)}</td>
                <td className="p-2">{e.workDays.map((d) => DAYS[d - 1]).join(" ")}</td>
                <td className="p-2">{e.maxDailyMinutes} min</td>
                <td className="p-2">{e.skills.map((s) => SERVICE_TYPE_LABELS[s]).join(", ")}</td>
                <td className="p-2">{formatEuro(e.hourlyCostCents, true)}/h</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left"><tr>{["Asiakas", "Alue", "Palvelu", "Tiheys", "Kesto", "Aikaikkuna", "Tila", "Hinta (alv 0)"].map((h) => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{state.customers.map((c) => <CustomerRow key={c.id} customer={c} />)}</tbody>
        </table>
      </section>
    </div>
  );
}

/** Price editing goes through the `updateCustomerPrice` command. */
function CustomerRow({ customer: c }: { customer: Customer }) {
  const { run } = useAppState();
  const [price, setPrice] = useState((c.priceCents / 100).toFixed(2).replace(".", ","));
  const parsed = parseEuroInput(price);
  return (
    <tr className="border-t">
      <td className="p-2 font-medium">{c.name}</td>
      <td className="p-2">{AREA_LABELS[c.area]}</td>
      <td className="p-2">{SERVICE_TYPE_LABELS[c.serviceType]}</td>
      <td className="p-2">{FREQUENCY_LABELS[c.frequency]}</td>
      <td className="p-2">{c.estimatedMinutes} min</td>
      <td className="p-2">{formatTime(c.windowStart)}–{formatTime(c.windowEnd)}</td>
      <td className="p-2">{CUSTOMER_STATUS_LABELS[c.status]}</td>
      <td className="p-2">
        <div className="flex gap-1">
          <Input aria-label={`Hinta ${c.name}`} className="h-8 w-24" value={price} onChange={(e) => setPrice(e.target.value)} />
          <Button size="sm" variant="outline" disabled={parsed === null || parsed === c.priceCents} onClick={() => parsed !== null && notify(run((s, now) => updateCustomerPrice(s, c.id, parsed, now)), "Hinta päivitetty tuleville käynneille")}>Tallenna</Button>
        </div>
      </td>
    </tr>
  );
}
