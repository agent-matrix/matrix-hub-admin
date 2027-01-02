import { getSession } from '../../../lib/auth/session';
import { findUserByEmail, getMembership } from '../../../lib/users';
import { reviewHandler, type Snapshot } from '../../../lib/releaseReview';

export default reviewHandler({
  async actor(req) {
    const session = await getSession(req);
    if (!session?.tenantId || !session.sub) return null;
    const user = await findUserByEmail(session.email);
    if (user?.id !== session.sub || user.status !== 'active' || !user.email_verified) return null;
    const member = await getMembership(user.id, session.tenantId);
    if (!member || member.role !== session.role) return null;
    return { tenant: session.tenantId, user: user.id, role: member.role };
  },
  async current(tenant) {
    // One operator-bound snapshot. Never send the source or proxy a browser-supplied path.
    const source = process.env.MATRIX_RELEASE_REVIEW_SNAPSHOT;
    if (!source || source.length > 16384) return null;
    const row: Snapshot = JSON.parse(source);
    return row.tenant === tenant ? row : null;
  },
  now: Date.now,
});
