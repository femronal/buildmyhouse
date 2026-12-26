import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { scopeFirstStageFunded, stagesForScope } from '../project-chat/scope-funding';
import {
  CONTACT_BLOCKED_LINE,
  blocksSplitNumbers,
  contactAction,
  detectContact,
} from '../job-chat/job-chat.policy';

export const ADD_ONLY_IN_PROGRESS = 'You can add items only to the stage in progress.';

export type StageActor = { userId: string; role: string };

export async function loadStageForItem(prisma: any, stageId: string) {
  const stage = await prisma.stage.findUnique({
    where: { id: stageId },
    include: {
      project: {
        select: {
          id: true,
          name: true,
          homeownerId: true,
          generalContractorId: true,
          paymentModel: true,
          budget: true,
          stages: { orderBy: { order: 'asc' } },
          payments: { where: { status: { in: ['completed', 'refunded'] } } },
        },
      },
    },
  });
  if (!stage) throw new NotFoundException('Stage not found');
  return stage;
}

export async function scopeRowForStage(prisma: any, stage: { projectId: string; projectContractorId?: string | null; project?: { generalContractorId?: string | null } }) {
  if (stage.projectContractorId && prisma.projectContractor?.findUnique) {
    const row = await prisma.projectContractor.findUnique({ where: { id: stage.projectContractorId } });
    if (row) return row;
  }
  if (prisma.projectContractor?.findFirst) {
    return prisma.projectContractor.findFirst({
      where: { projectId: stage.projectId, isPrimary: true },
    });
  }
  return null;
}

export async function assertCanManageStageItem(
  prisma: any,
  stage: { id: string; projectId: string; projectContractorId?: string | null; project: { homeownerId: string; generalContractorId?: string | null } },
  actor: StageActor,
) {
  if (actor.role === 'admin') return;
  if (actor.role !== 'general_contractor' && actor.role !== 'subcontractor') {
    throw new ForbiddenException('You do not have permission to change this item.');
  }
  const row = await scopeRowForStage(prisma, stage);
  if (row?.contractorUserId === actor.userId) return;
  if (!stage.projectContractorId && stage.project.generalContractorId === actor.userId) return;
  throw new ForbiddenException('You can only change items in your own scope.');
}

export function assertStageInProgress(stage: { status?: string | null }, actor: StageActor) {
  if (actor.role === 'admin') return;
  if (stage.status !== 'in_progress') {
    throw new BadRequestException(ADD_ONLY_IN_PROGRESS);
  }
}

export async function scopeFundedForStage(prisma: any, stage: any) {
  const row = await scopeRowForStage(prisma, stage);
  const project = stage.project;
  if (!project) return false;
  const isPrimary = row ? Boolean(row.isPrimary) : !stage.projectContractorId;
  const stages = row
    ? stagesForScope(project.stages || [], row.id, row.isPrimary)
    : (project.stages || []).filter((item: any) => !item.projectContractorId);
  const totalPayable = stages.reduce((sum: number, item: any) => sum + (Number(item.depositDue ?? item.estimatedCost) || 0), 0);
  return scopeFirstStageFunded({
    isPrimary,
    paymentModel: isPrimary ? project.paymentModel : 'pay_by_stage',
    stages: stages.length ? stages : (isPrimary ? project.stages || [] : []),
    payments: project.payments || [],
    totalPayable: isPrimary ? (project.budget || totalPayable) : totalPayable,
  });
}

export function stripMaterialContacts(material: any) {
  if (!material) return material;
  const { supplierContact, supplierPhone, ...rest } = material;
  return rest;
}

export function stripTeamContacts(member: any) {
  if (!member) return member;
  const { phone, email, ...rest } = member;
  return rest;
}

export async function hideStageContactsForHomeowner(prisma: any, project: any) {
  if (!project?.stages) return project;
  const stages = [];
  for (const stage of project.stages) {
    const funded = await scopeFundedForStage(prisma, { ...stage, project });
    stages.push({
      ...stage,
      contactsOpen: funded,
      materials: funded ? stage.materials : (stage.materials || []).map(stripMaterialContacts),
      teamMembers: funded ? stage.teamMembers : (stage.teamMembers || []).map(stripTeamContacts),
    });
  }
  return { ...project, stages };
}

export function contactBlockOnNotes(notes?: string | null) {
  const text = String(notes || '').trim();
  if (!text) return null;
  const split = blocksSplitNumbers(text, []);
  const contact = detectContact(text, '');
  const action = split ? 'block' : contact ? contactAction(text, '') : 'allow';
  if (action === 'block' && (split || contact)) {
    return { ok: false, code: 'contact_blocked', kind: split ? 'phone' : contact, message: CONTACT_BLOCKED_LINE };
  }
  return null;
}

export async function assertNotesAllowed(prisma: any, stage: any, notes?: string | null) {
  if (await scopeFundedForStage(prisma, stage)) return;
  const blocked = contactBlockOnNotes(notes);
  if (blocked) throw new BadRequestException(blocked.message);
}
