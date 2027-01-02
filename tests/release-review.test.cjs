const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { reviewHandler } = require('../.review/lib/releaseReview');
const { ReleaseCard } = require('../.review/pages/release-review');

const now = Date.parse('2030-01-02T00:00:00Z');
const release = {
  publisher: 'io.github.example', product_id: 'weather', version: '1.0.0', transport: 'stdio',
  artifact_digest: 'sha256:' + 'a'.repeat(64), secret: 'private-token',
};

function setup(role = 'admin') {
  const events = [];
  const row = {
    tenant: 'alpha', release, watch: { incident: 'sha256:' + 'f'.repeat(64), status: 'open' },
    evidence: { release, status: 'verified', checked_at: '2030-01-01T00:00:00Z',
      expires_at: '2030-01-03T00:00:00Z', proof_ref: 'private-token', runtime: 'python-3.12' },
  };
  const ports = {
    actor: async () => role && ({ user: 'user1', role, tenant: 'alpha' }),
    current: async () => row, now: () => now,
    compareAndAppend: async event => { events.push(event); return true; },
  };
  async function request(body) {
    const res = {
      setHeader(k, v) { assert.equal(k, 'Cache-Control'); assert.match(v, /no-store/); },
      status(code) { this.code = code; return this; },
      json(data) { assert.ok(!JSON.stringify(data).includes('private-token')); return { code: this.code, data }; },
    };
    return reviewHandler(ports)({ method: body ? 'POST' : 'GET', body }, res);
  }
  return { request, row, ports, events };
}

test('renders all proof states and expires an already mounted observation', async () => {
  const { row, request } = setup('viewer');
  for (const [status, label] of Object.entries({
    verified: 'Verified', failed: 'Failed', stale: 'Stale', untested: 'Never tested',
    uncertain: 'Inconclusive', unavailable: 'Unavailable',
  })) {
    row.evidence.status = status;
    const { data } = await request();
    const render = at => renderToStaticMarkup(createElement(ReleaseCard, { row: data, now: at }));
    assert.ok(render(now).includes(label));
    assert.match(render(now), /Read only/);
    if (status === 'verified') assert.match(render(Date.parse(data.expires)), /Stale/);
  }
});

test('direct handler rejects missing and insufficient roles and another tenant', async () => {
  for (const role of ['viewer', 'member', 'other', null]) {
    const { request, events } = setup(role);
    assert.equal((await request({})).code, role ? 403 : 401);
    assert.deepEqual(events, []);
  }
  const { request, row } = setup();
  row.tenant = 'beta';
  assert.equal((await request()).code, 404);
});

test('incident closure invalidates an old decision, reload permits only an audit event', async () => {
  const { request, row, events, ports } = setup();
  const decision = { revision: (await request()).data.revision, reason: 'acknowledge', tenant: 'alpha' };
  row.watch.status = 'closed';
  assert.equal((await request(decision)).code, 409);
  decision.revision = (await request()).data.revision;
  for (const invalid of [{ status: 'verified' }, { tenant: 'beta' }, { reason: '' }]) {
    assert.equal((await request({ ...decision, ...invalid })).code, 400);
  }
  assert.equal((await request(decision)).code, 200);
  assert.deepEqual(events, [{ ...decision, actor: 'user1', at: now }]);
  ports.compareAndAppend = async () => false;
  assert.equal((await request(decision)).code, 409);
  delete ports.compareAndAppend;
  assert.equal((await request(decision)).code, 405);
  assert.equal((await request()).data.scope, 'read');
});

test('mismatched release and backend errors fail closed without credentials', async () => {
  const { request, row, ports } = setup();
  row.evidence.release = { ...release, version: '2.0.0' };
  assert.equal((await request()).data.status, 'unavailable');
  ports.current = async () => { throw Error('private-token'); };
  assert.equal((await request()).code, 503);
});
