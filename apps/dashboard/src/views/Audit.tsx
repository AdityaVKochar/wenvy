import { useEffect, useState, type FormEvent } from "react";
import { loadAdminOrganizations, managementRequest, requestMessage, type Organization } from "../management-client";

interface AuditRow {
  id: string;
  createdAt: string;
  actorType: "user" | "service_account" | "github_app" | "system";
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  result: "success" | "denied" | "failed";
}
interface AuditPage {
  events: AuditRow[];
  next: { beforeTime: string; beforeId: string } | null;
}
const actorLabels = {
  user: "Human",
  service_account: "Service account",
  github_app: "GitHub App",
  system: "System"
};

function Ledger({ organizationId }: { organizationId: string }) {
  const [query, setQuery] = useState<Record<string, string>>({});
  const [cursor, setCursor] = useState<AuditPage["next"]>(null);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [next, setNext] = useState<AuditPage["next"]>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError("");
    managementRequest<AuditPage>("audit-events", {
      query: { organizationId, ...query, ...cursor }, signal: controller.signal
    }).then(page => {
      if (controller.signal.aborted) return;
      setRows(previous => cursor ? [...previous, ...page.events] : page.events);
      setNext(page.next);
    }).catch(err => {
      if (!controller.signal.aborted) setError(requestMessage(err));
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [organizationId, query, cursor]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const filters = Object.fromEntries([...new FormData(event.currentTarget)]
      .map(([name, value]) => [name, String(value).trim()]).filter(([, value]) => value));
    for (const key of ["from", "to"]) {
      const value = filters[key];
      if (value) filters[key] = new Date(value).toISOString();
    }
    refresh(filters);
  }

  function refresh(filters: Record<string, string>) {
    setRows([]);
    setNext(null);
    setCursor(null);
    setBusy(true);
    setError("");
    setQuery(filters);
  }

  return (
    <>
      <form className="sync sync__form" onSubmit={search} onReset={() => refresh({})}>
        <label className="field">From<input type="datetime-local" name="from" /></label>
        <label className="field">Through<input type="datetime-local" name="to" /></label>
        <label className="field">Actor type
          <select name="actorType">
            <option value="">All actors</option>
            {Object.entries(actorLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="field">Actor ID<input name="actorId" maxLength={300} /></label>
        <label className="field">Action<input name="action" maxLength={300} /></label>
        <label className="field">Resource type<input name="targetType" maxLength={300} /></label>
        <label className="field">Resource ID<input name="targetId" maxLength={300} /></label>
        <label className="field">Result
          <select name="result">
            <option value="">All results</option>
            {["success", "denied", "failed"].map(result => <option key={result}>{result}</option>)}
          </select>
        </label>
        <button className="sync__button" type="submit">Apply filters</button>
        <button className="chip" type="reset">Clear filters</button>
      </form>
      {busy && <p role="status">Loading audit events…</p>}
      {error && <p className="sync__error" role="alert">{error}</p>}
      {!busy && !error && rows.length === 0 && <p>No matching audit events.</p>}
      {rows.length > 0 && <table className="grid grid--head">
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Resource</th><th>Result</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td><time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time></td>
          <td>{actorLabels[row.actorType]}{row.actorId && <div className="mono">{row.actorId}</div>}</td>
          <td className="mono">{row.action}</td>
          <td>{row.targetType}<div className="mono">{row.targetId}</div></td>
          <td>{row.result}</td>
        </tr>)}</tbody>
      </table>}
      {next && <button type="button" className="chip" disabled={busy} onClick={() => setCursor({ ...next })}>Load more</button>}
    </>
  );
}

export function Audit() {
  const [organizations, setOrganizations] = useState<Organization[] | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    loadAdminOrganizations(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setOrganizations(result);
      setOrganizationId(result[0]?.id ?? "");
    }).catch(err => { if (!controller.signal.aborted) setError(requestMessage(err)); });
    return () => controller.abort();
  }, []);

  return (
    <>
      <div className="vhead"><h1>Audit ledger</h1></div>
      {error && <p className="sync__error" role="alert">{error}</p>}
      {!organizations && !error && <p role="status">Loading organizations…</p>}
      {organizations?.length === 0 && <p>You need organization admin access to view the audit ledger.</p>}
      {!!organizations?.length && <label className="field">Organization
        <select value={organizationId} onChange={event => setOrganizationId(event.target.value)}>
          {organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </label>}
      {organizationId && <Ledger key={organizationId} organizationId={organizationId} />}
    </>
  );
}
