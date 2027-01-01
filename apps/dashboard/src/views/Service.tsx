import { useEffect, useState, type FormEvent } from "react";
import { loadOrganizations, managementRequest, requestMessage, type Organization } from "../management-client";

interface Account { id: string; name: string; status: "active" | "suspended" | "revoked" }
interface Repository { id: string; name: string }
interface Token {
  id: string;
  repoId: string;
  branches: string[];
  capabilities: "pull-only" | "push-and-pull";
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
interface IssuedToken { credential: string; token: Token }

async function repositoryOptions(organizationId: string, signal: AbortSignal) {
  const { teams } = await managementRequest<{ teams: { id: string; name: string }[] }>("teams", {
    query: { organizationId }, signal
  });
  const groups = await Promise.all(teams.map(async team => ({
    name: team.name,
    ...await managementRequest<{ repositories: Repository[] }>("repositories", {
      query: { organizationId, teamId: team.id }, signal
    })
  })));
  return groups;
}

function AccountTokens({ organizationId, account, onAccount }: {
  organizationId: string;
  account: Account;
  onAccount: (account: Account) => void;
}) {
  const [inventory, setInventory] = useState<Token[] | null>(null);
  const [groups, setGroups] = useState<{ name: string; repositories: Repository[] }[]>([]);
  const [issued, setIssued] = useState<IssuedToken | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const scope = { organizationId, accountId: account.id };
  useEffect(() => {
    const controller = new AbortController();
    const query = { organizationId, accountId: account.id };
    Promise.all([
      managementRequest<{ tokens: Token[] }>("service-tokens", { query, signal: controller.signal }),
      repositoryOptions(organizationId, controller.signal)
    ]).then(([result, repos]) => {
      if (controller.signal.aborted) return;
      setInventory(result.tokens);
      setGroups(repos);
    }).catch(err => {
      if (!controller.signal.aborted) setError(requestMessage(err));
    });
    return () => controller.abort();
  }, [organizationId, account.id]);

  async function change(run: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    setIssued(null);
    try { await run(); }
    catch (err) { setError(requestMessage(err)); }
    finally { setBusy(false); }
  }

  async function createToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    await change(async () => {
      const result = await managementRequest<IssuedToken>("service-tokens", { body: {
        ...scope, repoId: fields.get("repository"), capabilities: fields.get("capabilities"),
        branches: String(fields.get("branches")).split(",").map(name => name.trim()).filter(Boolean),
        lifetimeSeconds: Number(fields.get("days")) * 86400
      } });
      setIssued(result);
      setInventory(current => [result.token, ...(current ?? [])]);
    });
  }

  function rotate(token: Token) {
    if (!window.confirm("Issue a replacement credential? Revoke the old token after CI has switched.")) return;
    void change(async () => {
      const result = await managementRequest<IssuedToken>("service-tokens/rotate", { body: {
        ...scope, tokenId: token.id, lifetimeSeconds: 30 * 86400
      } });
      setIssued(result);
      setInventory(current => [result.token, ...(current ?? [])]);
    });
  }

  function revoke(token: Token) {
    if (!window.confirm("Revoke this token? Jobs using it will lose access.")) return;
    void change(async () => {
      const result = await managementRequest<{ token: Token }>("service-tokens/revoke", {
        body: { ...scope, tokenId: token.id }
      });
      setInventory(current => (current ?? []).map(row => row.id === token.id ? result.token : row));
      setNotice("Token revoked.");
    });
  }

  function toggleStatus() {
    const status = account.status === "active" ? "suspended" : "active";
    if (!window.confirm(status === "active" ? "Resume this account?" : "Suspend all tokens on this account?")) return;
    void change(async () => {
      onAccount(await managementRequest<Account>("service-accounts/status", { body: { ...scope, status } }));
      setNotice(status === "active" ? "Account resumed." : "Account suspended.");
    });
  }

  return (
    <>
      <section className="sync">
        <div className="sync__head">
          <h2>{account.name}</h2>
          <button className="chip" disabled={busy || account.status === "revoked"} onClick={toggleStatus}>
            {account.status === "active" ? "Suspend account" : "Resume account"}
          </button>
        </div>
        <p className="sync__note">Account status {account.status}</p>
        {error && <p className="sync__error" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {account.status === "active" && (
          <form onSubmit={createToken} className="sync__form">
            <label className="field">Repository
              <select aria-label="Repository" name="repository" defaultValue="" required>
                <option value="">Select repository</option>
                {groups.map(group => <optgroup label={group.name} key={group.name}>
                  {group.repositories.map(repo => <option key={repo.id} value={repo.id}>{repo.name}</option>)}
                </optgroup>)}
              </select>
            </label>
            <label className="field">Capability
              <select aria-label="Capability" name="capabilities" defaultValue="pull-only">
                <option value="pull-only">Pull only</option>
                <option value="push-and-pull">Push and pull</option>
              </select>
            </label>
            <label className="field">Branch patterns
              <input name="branches" defaultValue="main" placeholder="main, release/*" required />
            </label>
            <label className="field">Expires in days
              <input type="number" name="days" defaultValue={30} min={1} max={90} required />
            </label>
            <button type="submit" className="sync__button" disabled={busy || inventory === null}>Issue token</button>
          </form>
        )}
        {issued && <div className="sync">
          <label className="field">New credential
            <input readOnly autoComplete="off" type="text" value={issued.credential} onFocus={event => event.currentTarget.select()} />
          </label>
          <p className="sync__note">Copy the credential to your CI secret store now. It is shown once.</p>
          <button className="chip" onClick={() => setIssued(null)}>Hide credential</button>
        </div>}
      </section>
      {inventory === null ? (!error && <p role="status">Loading tokens…</p>) :
        inventory.length === 0 ? <p>No tokens have been issued.</p> :
          <table className="grid grid--head">
            <thead><tr><th>Token</th><th>Grants</th><th>Status</th><th>Last used</th><th>Actions</th></tr></thead>
            <tbody>{inventory.map(token => {
              const ended = !!token.revokedAt || (!!token.expiresAt && Date.parse(token.expiresAt) <= Date.now());
              const status = token.revokedAt ? "Revoked" : ended ? "Expired" : account.status === "active" ? "Active" : account.status;
              const repo = groups.flatMap(group => group.repositories).find(row => row.id === token.repoId);
              return <tr key={token.id}>
                <td className="mono">{token.id}</td>
                <td>{repo?.name ?? token.repoId} · {token.capabilities} · {token.branches.join(", ")}</td>
                <td>{status}{token.expiresAt && <p>{new Date(token.expiresAt).toLocaleString()}</p>}</td>
                <td>{token.lastUsedAt ? new Date(token.lastUsedAt).toLocaleString() : "Never"}</td>
                <td>
                  <button className="chip" disabled={busy || ended || account.status !== "active"} onClick={() => rotate(token)}>Rotate</button>
                  <button className="chip" disabled={busy || !!token.revokedAt} onClick={() => revoke(token)}>Revoke</button>
                </td>
              </tr>;
            })}</tbody>
          </table>}
    </>
  );
}

function OrganizationAccounts({ organizationId }: { organizationId: string }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    managementRequest<{ accounts: Account[] }>("service-accounts", { query: { organizationId }, signal: controller.signal })
      .then(({ accounts }) => { if (!controller.signal.aborted) setAccounts(accounts); })
      .catch(err => { if (!controller.signal.aborted) setError(requestMessage(err)); });
    return () => controller.abort();
  }, [organizationId]);

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("name");
    setBusy(true);
    setError("");
    try {
      const account = await managementRequest<Account>("service-accounts", { body: { organizationId, name } });
      setAccounts(current => [...(current ?? []), account]);
      setSelected(account.id);
      form.reset();
    } catch (err) { setError(requestMessage(err)); }
    finally { setBusy(false); }
  }

  const account = accounts?.find(candidate => candidate.id === selected);
  return (
    <>
      {error && <p role="alert" className="sync__error">{error}</p>}
      {!accounts && !error && <p role="status">Loading accounts…</p>}
      <section className="sync">
        <form className="email-form" onSubmit={createAccount}>
          <label className="field">Account name<input name="name" required maxLength={100} /></label>
          <button type="submit" className="sync__button" disabled={busy || accounts === null}>Create service account</button>
        </form>
        {accounts?.length === 0 && <p>No service accounts yet.</p>}
        {!!accounts?.length && <label className="field">Service account
          <select aria-label="Service account" value={selected} onChange={event => setSelected(event.target.value)}>
            <option value="">Select account</option>
            {accounts.map(candidate => <option value={candidate.id} key={candidate.id}>{candidate.name}</option>)}
          </select>
        </label>}
      </section>
      {account && <AccountTokens key={account.id} {...{ organizationId, account }}
        onAccount={updated => setAccounts(current => (current ?? []).map(item => item.id === updated.id ? updated : item))} />}
    </>
  );
}

export function Service() {
  const [organizations, setOrganizations] = useState<Organization[] | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    loadOrganizations(controller.signal).then(({ organizations }) => {
      if (controller.signal.aborted) return;
      const authorized = organizations.filter(org => org.role === "owner" || org.role === "admin");
      setOrganizations(authorized);
      setSelected(authorized[0]?.id ?? "");
    }).catch(err => { if (!controller.signal.aborted) setError(requestMessage(err)); });
    return () => controller.abort();
  }, []);

  return (
    <>
      <div className="vhead"><h1>Service accounts</h1><p>Manage repository credentials for CI.</p></div>
      {error && <p className="sync__error" role="alert">{error}</p>}
      {!organizations && !error && <p role="status">Loading organizations…</p>}
      {organizations?.length === 0 && <p>You need organization admin access to manage service accounts.</p>}
      {!!organizations?.length && <label className="field">Organization
        <select aria-label="Organization" value={selected} onChange={event => setSelected(event.target.value)}>
          {organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </label>}
      {selected && <OrganizationAccounts key={selected} organizationId={selected} />}
    </>
  );
}
