type InviteRow = {
  id?: string;
  role: string;
  declinedAt?: Date | string | null;
  revokedAt?: Date | string | null;
  createdAt?: Date | string | null;
  claimedUserId?: string | null;
  claimedAt?: Date | string | null;
  consumedAt?: Date | string | null;
  email?: string | null;
  name?: string | null;
  phone?: string | null;
};

type ParticipantRow = {
  id?: string;
  userId: string;
  role?: string;
  leftAt?: Date | string | null;
  joinedAt?: Date | string | null;
  visibleFrom?: Date | string | null;
};

function timeOf(value?: Date | string | null) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function newest<T extends { createdAt?: Date | string | null }>(rows: T[]) {
  return [...rows].sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt))[0] || null;
}

export function currentProviderInvite<T extends InviteRow>(job: { invitations?: T[] | null }) {
  return newest((job.invitations || []).filter((row) => row.role === 'provider' && !row.declinedAt && !row.revokedAt));
}

export function currentHomeownerInvite<T extends InviteRow>(job: { invitations?: T[] | null }) {
  const open = (job.invitations || []).filter((row) => row.role === 'homeowner' && !row.revokedAt);
  return newest(open) || newest((job.invitations || []).filter((row) => row.role === 'homeowner'));
}

export function participantFor<T extends ParticipantRow>(job: { participants?: T[] | null }, userId: string) {
  const rows = (job.participants || []).filter((row) => row.userId === userId);
  const active = rows.find((row) => !row.leftAt);
  if (active) return active;
  return [...rows].sort((a, b) => timeOf(b.joinedAt) - timeOf(a.joinedAt))[0] || null;
}

export function claimedProviderUserId(job: { activeProviderUserId?: string | null; invitations?: InviteRow[] | null }) {
  if (job.activeProviderUserId) return null;
  return currentProviderInvite(job)?.claimedUserId || null;
}
