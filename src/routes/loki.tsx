import { createFileRoute } from "@tanstack/react-router";
import { useAppState } from "@/state/AppStateProvider";
import { PageHeader } from "@/components/app/common";
import { LOG_EVENT_LABELS } from "@/domain/models/labels";

export const Route = createFileRoute("/loki")({
  head: () => ({ meta: [{ title: "Tapahtumaloki – Kotova SmartShift" }] }),
  component: Log,
});

/** Audit log written by the commands (newest first). */
function Log() {
  const { state } = useAppState();
  return (
    <div>
      <PageHeader title="Tapahtumaloki" description="Jokainen muutos kirjataan: mitä, ennen, jälkeen ja miksi." />
      {state.log.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ei tapahtumia vielä.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left"><tr>{["Aika", "Tapahtuma", "Kohde", "Ennen", "Jälkeen", "Syy"].map((h) => <th key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {state.log.map((l) => (
                <tr key={l.id} className="border-t align-top">
                  <td className="whitespace-nowrap p-2">{new Date(l.timestamp).toLocaleString("fi-FI")}</td>
                  <td className="p-2">{LOG_EVENT_LABELS[l.type]}</td>
                  <td className="p-2">{l.target}</td>
                  <td className="p-2 text-muted-foreground">{l.before ?? "–"}</td>
                  <td className="p-2">{l.after ?? "–"}</td>
                  <td className="p-2 text-muted-foreground">{l.reason ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
