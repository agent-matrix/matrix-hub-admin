# Release review

The Pages Router page at /release-review is hidden unless an operator sets
MATRIX_RELEASE_REVIEW_SNAPSHOT on the server. Provide one trusted JSON object
matching Snapshot in src/lib/releaseReview.ts. Bind a tenant and the five
release fields to an LM-014 evidence object and the corresponding LM-011
watch snapshot. The operator must verify that the incident belongs to that
exact release. The browser cannot select a tenant, enter a target or supply
evidence. The API checks a signed session, active verified account and fresh
membership. Responses are private and uncached. Replace or unset the snapshot
on revocation and reload the panel. This snapshot is not a live feed.

The Hub implementation at 88e7dd27eef3549c62f934c024024d4eb09bfd11 exposes
catalog detail reads. It has no reviewed moderation write endpoint.
The deployed adapter therefore has no write port. Tests inject an atomic
compare-and-append contract to simulate a reviewer acknowledgement. It can
never set verification status. A future adapter must bind an authenticated
same-origin request, recheck operator role, evidence expiry, incident and
revision in a single transaction, and store only the scoped reason receipt.
No existing audit table, proxy, database migration or Hub token is used.

Run the following checks on Node 22 from a clean checkout.

```sh
npm ci --ignore-scripts --no-audit --no-fund
./node_modules/.bin/tsc --target es2022 --module commonjs --jsx react-jsx --skipLibCheck --strict --esModuleInterop --rootDir src --outDir .review src/pages/release-review.tsx src/pages/api/hub/release-review.ts
node --test tests/release-review.test.cjs
```

Unset the snapshot to hide the panel. The existing administrative routes
and their data remain unchanged.
