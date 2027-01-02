import { useEffect, useState } from 'react';
import type { View } from '../lib/releaseReview';

export function getServerSideProps() {
  return process.env.MATRIX_RELEASE_REVIEW_SNAPSHOT ? { props: {} } : { notFound: true };
}

export function ReleaseCard({ row, now }: { row: View; now: number }) {
  const { release, checked, expires } = row;
  const expired = checked && expires && (Date.parse(checked) > now || Date.parse(expires) <= now);
  const status = expired && ['verified', 'failed', 'uncertain'].includes(row.status) ? 'stale' : row.status;
  const labels: Record<string, string> = {
    verified: 'Verified', stale: 'Stale', failed: 'Failed', untested: 'Never tested',
    uncertain: 'Inconclusive', unavailable: 'Unavailable',
  };
  return (
    <section className="mt-5 max-w-3xl rounded-xl border border-emerald-400/20 bg-black/50 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="break-all text-lg font-semibold">{release.publisher}/{release.product_id}</h2>
        <span className={status === 'verified' ? 'text-emerald-300' : 'text-amber-200'}>
          {labels[status] || labels.unavailable}
        </span>
      </div>
      <dl className="mt-6 grid gap-2 text-sm sm:grid-cols-[9rem_1fr]">
        {[
          ['Release', release.version + ' · ' + release.transport],
          ['Artifact', release.artifact_digest],
          ['Checked', checked || 'No observation'],
          ['Expires', expires || 'Unknown'],
          ['Incident', row.incident ? row.incidentState + ' · ' + row.incident : 'None recorded'],
          ['Scope', row.scope === 'read' ? 'Read only' : 'Review'],
        ].map(([label, value]) => (
          <div className="contents" key={label}>
            <dt className="text-emerald-100/60">{label}</dt>
            <dd className="break-all font-mono">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function ReleaseReview() {
  const [row, setRow] = useState<View | null>(null);
  const [message, setMessage] = useState('Loading evidence…');
  const [now, setNow] = useState(Date.now);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setRow(null);
    setMessage('Loading evidence…');
    const timer = setInterval(() => setNow(Date.now()), 1000);
    fetch('/api/hub/release-review', { cache: 'no-store', signal: ctl.signal })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(data => {
        if (!ctl.signal.aborted) { setNow(Date.now()); setRow(data); setMessage(''); }
      })
      .catch(() => { if (!ctl.signal.aborted) setMessage('Evidence unavailable.'); });
    return () => { clearInterval(timer); ctl.abort(); };
  }, [refresh]);
  return (
    <div>
      <h1 className="text-2xl font-semibold">Release evidence</h1>
      <p className="mt-2 text-sm text-emerald-100/70">Operator snapshot · No install or approval access</p>
      <div aria-live="polite">
        {message && <p className="my-4">{message}</p>}
        {row && <ReleaseCard row={row} now={now} />}
      </div>
      <button className="mt-5 rounded-lg border border-emerald-400/40 px-4 py-2"
        onClick={() => setRefresh(n => n + 1)}>Reload snapshot</button>
    </div>
  );
}
