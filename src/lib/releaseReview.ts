import { createHash } from 'node:crypto';
import type { NextApiRequest, NextApiResponse } from 'next';

type Actor = { tenant: string; user: string; role: string };
type Release = {
  publisher: string; product_id: string; version: string; transport: string; artifact_digest: string;
};
type Observation = {
  status: string; release?: Release; checked_at?: string; expires_at?: string;
  proof_ref?: string; runtime?: string;
};
export type Snapshot = {
  tenant: string; release: Release; evidence: Observation;
  watch: { incident: string | null; status: 'open' | 'closed' | null };
};
export type View = {
  release: Release; status: string; checked: string | null; expires: string | null;
  incident: string | null; incidentState: string | null; revision: string; scope: 'read' | 'review';
};
type Receipt = {
  tenant: string; actor: string; revision: string; reason: string; at: number;
};
type Ports = {
  actor: (req: NextApiRequest) => Promise<Actor | null>;
  current: (tenant: string) => Promise<Snapshot | null>;
  now: () => number;
  // Only for the offline acceptance check. A real sink must atomically recheck
  // membership, revision and expiry before appending an immutable receipt.
  compareAndAppend?: (event: Receipt) => Promise<boolean>;
};

const digest = /^sha256:[a-f0-9]{64}$/;
const slug = /^[A-Za-z0-9][A-Za-z0-9_.+/-]{0,127}$/;
function key(r: Release): Release {
  const { publisher, product_id, version, transport, artifact_digest } = r;
  if (![publisher, product_id, version].every(s => typeof s === 'string' && slug.test(s)) ||
      !['stdio', 'streamable-http', 'sse'].includes(transport) ||
      typeof artifact_digest !== 'string' || !digest.test(artifact_digest)) throw Error('release');
  return { publisher, product_id, version, transport, artifact_digest };
}

function timestamp(value?: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function view(row: Snapshot, canWrite: boolean, now: number): View {
  const release = key(row.release);
  const { evidence: e, watch } = row;
  const { incident, status: incidentState } = watch;
  if (incident === null ? incidentState !== null :
      typeof incident !== 'string' || !digest.test(incident) ||
      (incidentState !== 'open' && incidentState !== 'closed')) throw Error('incident');
  const bound = e.release && JSON.stringify(key(e.release)) === JSON.stringify(release);
  const checked = bound ? timestamp(e.checked_at) : null;
  const expires = bound ? timestamp(e.expires_at) : null;
  let status = 'unavailable';
  if (bound && e.status === 'untested') status = 'untested';
  if (bound && checked && expires && Date.parse(checked) < Date.parse(expires) &&
      ['verified', 'failed', 'stale', 'uncertain'].includes(e.status) &&
      typeof e.proof_ref === 'string' && e.proof_ref.trim() &&
      typeof e.runtime === 'string' && slug.test(e.runtime)) {
    status = Date.parse(checked) <= now && now < Date.parse(expires) ? e.status : 'stale';
  }
  const fields = { release, status, checked, expires, incident, incidentState };
  const revision = createHash('sha256')
    .update(JSON.stringify([row.tenant, fields, e.runtime, e.proof_ref])).digest('hex');
  return { ...fields, revision, scope: canWrite ? 'review' : 'read' };
}

export function reviewHandler(ports: Ports) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const fail = (status: number) => res.status(status).json({ error: 'review_unavailable' });
    try {
      if (!['GET', 'POST'].includes(req.method || '')) return fail(405);
      const actor = await ports.actor(req);
      if (!actor) return fail(401);
      const { tenant, user, role } = actor;
      if (!tenant || !user || !['owner', 'admin', 'member', 'viewer'].includes(role)) return fail(403);
      const eligible = role === 'owner' || role === 'admin';
      if (req.method === 'POST' && !eligible) return fail(403);
      const row = await ports.current(tenant);
      if (!row || row.tenant !== tenant) return fail(404);
      const at = ports.now();
      const data = view(row, eligible && !!ports.compareAndAppend, at);
      if (req.method === 'GET') return res.status(200).json(data);
      if (!ports.compareAndAppend) return fail(405);
      const body = req.body;
      if (!body || Object.keys(body).sort().join() !== 'reason,revision,tenant' ||
          body.tenant !== tenant || !['follow-up', 'acknowledge'].includes(body.reason)) return fail(400);
      if (body.revision !== data.revision || ['stale', 'unavailable'].includes(data.status)) return fail(409);
      const stored = await ports.compareAndAppend({
        actor: user, tenant, revision: data.revision, reason: body.reason, at,
      });
      return stored ? res.status(200).json({ recorded: true }) : fail(409);
    } catch {
      return fail(503);
    }
  };
}
