export const SCOPE_LOCKED_LINE =
  'This scope is agreed and work or money is already on it. Ask for a stage change instead.';

export const SCOPE_REWRITE_LINE =
  'The contractor changed the agreed scope. The agreed version stays in place until you approve the new one.';

export type ScopeSnapshot = {
  title?: string | null;
  scope?: string | null;
  exclusions?: string | null;
  materialsBy?: string | null;
  stages?: Array<Record<string, unknown>> | unknown;
  contractorAmount?: number | null;
  version?: number | null;
};

export function snapshotJson(row: Parameters<typeof snapshotFromRow>[0]) {
  return JSON.parse(JSON.stringify(snapshotFromRow(row)));
}

export function snapshotFromRow(row: {
  scopeTitle?: string | null;
  scopeBody?: string | null;
  scopeExclusions?: string | null;
  scopeMaterialsBy?: string | null;
  scopeStages?: unknown;
  contractorAmount?: number | null;
  scopeVersion?: number | null;
}): ScopeSnapshot {
  return {
    title: row.scopeTitle || null,
    scope: row.scopeBody || null,
    exclusions: row.scopeExclusions || null,
    materialsBy: row.scopeMaterialsBy || null,
    stages: row.scopeStages || [],
    contractorAmount: row.contractorAmount ?? null,
    version: row.scopeVersion ?? null,
  };
}

export async function stageHasMoneyOrWork(prisma: any, stage: { id: string; status?: string | null }) {
  if (stage.status && stage.status !== 'not_started') return true;
  if (prisma.payment?.findFirst) {
    const paid = await prisma.payment.findFirst({
      where: { stageId: stage.id, status: { in: ['completed', 'refunded'] } },
    });
    if (paid) return true;
  }
  if (prisma.contractorPayout?.findFirst) {
    const payout = await prisma.contractorPayout.findFirst({ where: { stageId: stage.id } });
    if (payout) return true;
  }
  return false;
}

export async function stageIsEmpty(prisma: any, stageId: string) {
  if (await stageHasMoneyOrWork(prisma, { id: stageId, status: 'not_started' })) return false;
  const checks = [
    prisma.stageMedia?.count ? prisma.stageMedia.count({ where: { stageId } }) : 0,
    prisma.stageMaterial?.count ? prisma.stageMaterial.count({ where: { stageId } }) : 0,
    prisma.stageTeamMember?.count ? prisma.stageTeamMember.count({ where: { stageId } }) : 0,
    prisma.stageDocument?.count ? prisma.stageDocument.count({ where: { stageId } }) : 0,
  ];
  const counts = await Promise.all(checks);
  return counts.every((count) => !count);
}

export async function scopeHasMoneyOrWork(
  prisma: any,
  row: { id: string; projectId: string; isPrimary: boolean },
) {
  if (!prisma.stage?.findMany) return false;
  const stages = await prisma.stage.findMany({
    where: row.isPrimary
      ? { projectId: row.projectId, OR: [{ projectContractorId: row.id }, { projectContractorId: null }] }
      : { projectContractorId: row.id },
  });
  for (const stage of stages) {
    if (await stageHasMoneyOrWork(prisma, stage)) return true;
  }
  return false;
}
