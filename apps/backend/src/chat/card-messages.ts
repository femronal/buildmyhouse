import { scopeFundedForStage, stripMaterialContacts, stripTeamContacts } from '../projects/stage-item-access';

export type CardPayload = {
  kind: 'material' | 'team' | 'file' | 'scope';
  stageId?: string;
  itemId?: string;
  itemType?: 'media' | 'document';
  contractorId?: string;
};

function editedFlag(createdAt?: Date | string | null, updatedAt?: Date | string | null) {
  if (!createdAt || !updatedAt) return { edited: false, editedAt: null as string | null };
  const created = new Date(createdAt).getTime();
  const updated = new Date(updatedAt).getTime();
  if (!Number.isFinite(created) || !Number.isFinite(updated) || updated - created < 1500) {
    return { edited: false, editedAt: null as string | null };
  }
  return { edited: true, editedAt: new Date(updatedAt).toISOString() };
}

function removedName(content?: string | null) {
  const text = String(content || '').trim();
  const split = text.indexOf(': ');
  return split >= 0 ? text.slice(split + 2) : text || undefined;
}

function readPayload(message: any): CardPayload {
  const raw = message?.payload;
  if (!raw) return {} as CardPayload;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as CardPayload;
    } catch {
      return {} as CardPayload;
    }
  }
  return raw as CardPayload;
}

export async function hydrateCardMessage(prisma: any, message: any, viewer: { userId: string; role?: string }) {
  const payload = readPayload(message);
  if (message?.type !== 'card' && !payload.kind) return message;
  const homeowner = viewer.role === 'homeowner';
  const cardMessage = { ...message, type: 'card', payload };
  if (payload.kind === 'scope') {
    const row = payload.contractorId
      ? await prisma.projectContractor.findUnique({ where: { id: payload.contractorId } })
      : null;
    const stages = Array.isArray(row?.scopeStages) ? row.scopeStages : [];
    return {
      ...cardMessage,
      card: {
        kind: 'scope',
        title: row?.scopeTitle || message.content,
        body: row?.scopeBody || '',
        stages,
        status: row?.scopeStatus || null,
        agreedVersion: Boolean(row?.agreedScopeSnapshot) && row?.scopeStatus !== 'accepted',
        removed: !row || (!row.scopeTitle && !row.scopeBody && !stages.length),
      },
    };
  }

  if (payload.kind === 'material' && payload.itemId) {
    const material = await prisma.stageMaterial.findUnique({
      where: { id: payload.itemId },
      include: { stage: { include: { project: { include: { stages: { orderBy: { order: 'asc' } }, payments: { where: { status: { in: ['completed', 'refunded'] } } } } } } } },
    });
    if (!material) {
      return { ...cardMessage, card: { kind: 'material', removed: true, stageId: payload.stageId, itemId: payload.itemId, name: removedName(message.content) } };
    }
    const funded = await scopeFundedForStage(prisma, material.stage);
    const hideContacts = homeowner && !funded;
    const live = hideContacts ? stripMaterialContacts(material) : material;
    const edit = editedFlag(material.createdAt, material.updatedAt);
    return {
      ...cardMessage,
      card: {
        kind: 'material',
        removed: false,
        stageId: material.stageId,
        stageName: material.stage?.name,
        itemId: material.id,
        name: live.name,
        brand: live.brand,
        photoUrl: live.photoUrl,
        receiptUrl: live.receiptUrl,
        quantity: live.quantity,
        unit: live.unit,
        unitPrice: live.unitPrice,
        totalPrice: live.totalPrice,
        supplier: live.supplier,
        supplierContact: hideContacts ? undefined : live.supplierContact,
        notes: live.notes,
        contactsOpen: funded,
        ...edit,
      },
    };
  }

  if (payload.kind === 'team' && payload.itemId) {
    const member = await prisma.stageTeamMember.findUnique({
      where: { id: payload.itemId },
      include: { stage: { include: { project: { include: { stages: { orderBy: { order: 'asc' } }, payments: { where: { status: { in: ['completed', 'refunded'] } } } } } } } },
    });
    if (!member) {
      return { ...cardMessage, card: { kind: 'team', removed: true, stageId: payload.stageId, itemId: payload.itemId, name: removedName(message.content) } };
    }
    const funded = await scopeFundedForStage(prisma, member.stage);
    const hideContacts = homeowner && !funded;
    const live = hideContacts ? stripTeamContacts(member) : member;
    const edit = editedFlag(member.createdAt, member.updatedAt);
    return {
      ...cardMessage,
      card: {
        kind: 'team',
        removed: false,
        stageId: member.stageId,
        stageName: member.stage?.name,
        itemId: member.id,
        name: live.name,
        role: live.role,
        photoUrl: live.photoUrl,
        dailyRate: live.dailyRate,
        rateType: live.rateType,
        phone: hideContacts ? undefined : live.phone,
        email: hideContacts ? undefined : live.email,
        notes: live.notes,
        contactsOpen: funded,
        ...edit,
      },
    };
  }

  if (payload.kind === 'file' && payload.itemId) {
    if (payload.itemType === 'document') {
      const doc = await prisma.stageDocument.findUnique({
        where: { id: payload.itemId },
        include: { stage: { select: { id: true, name: true } } },
      });
      if (!doc) {
        return { ...cardMessage, card: { kind: 'file', removed: true, stageId: payload.stageId, itemId: payload.itemId, itemType: 'document', name: removedName(message.content) } };
      }
      const edit = editedFlag(doc.createdAt, doc.updatedAt);
      return {
        ...cardMessage,
        card: {
          kind: 'file',
          removed: false,
          stageId: doc.stageId,
          stageName: doc.stage?.name,
          itemId: doc.id,
          itemType: 'document',
          name: doc.name,
          url: doc.url,
          fileType: doc.type,
          ...edit,
        },
      };
    }
    const media = await prisma.stageMedia.findUnique({
      where: { id: payload.itemId },
      include: { stage: { select: { id: true, name: true } } },
    });
    if (!media) {
      return { ...cardMessage, card: { kind: 'file', removed: true, stageId: payload.stageId, itemId: payload.itemId, itemType: 'media', name: removedName(message.content) } };
    }
    const edit = editedFlag(media.createdAt, media.updatedAt || media.createdAt);
    return {
      ...cardMessage,
      card: {
        kind: 'file',
        removed: false,
        stageId: media.stageId,
        stageName: media.stage?.name,
        itemId: media.id,
        itemType: 'media',
        name: media.caption || (media.type === 'video' ? 'Video' : 'Photo'),
        url: media.url,
        thumbnailUrl: media.thumbnailUrl || (media.type === 'photo' ? media.url : null),
        fileType: media.type,
        ...edit,
      },
    };
  }

  return { ...cardMessage, card: { kind: payload.kind, removed: true } };
}

export async function hydrateConversationCards(prisma: any, messages: any[], viewer: { userId: string; role?: string }) {
  const hydrated = [];
  for (const message of messages) {
    hydrated.push(await hydrateCardMessage(prisma, message, viewer));
  }
  return hydrated;
}

export async function postStageCard(prisma: any, ws: { emitNewMessage?: (conversationId: string, message: any) => void; sendNotification?: (userId: string, payload: any) => Promise<unknown> }, input: {
  stage: any;
  actorId: string;
  kind: 'material' | 'team' | 'file';
  itemId: string;
  itemType?: 'media' | 'document';
  title: string;
}) {
  const stage = input.stage;
  const project = stage.project || await prisma.project.findUnique({
    where: { id: stage.projectId },
    select: { id: true, name: true, homeownerId: true, generalContractorId: true },
  });
  let row = null;
  if (prisma.projectContractor?.findUnique || prisma.projectContractor?.findFirst) {
    row = stage.projectContractorId && prisma.projectContractor.findUnique
      ? await prisma.projectContractor.findUnique({ where: { id: stage.projectContractorId } })
      : await prisma.projectContractor.findFirst?.({ where: { projectId: stage.projectId, isPrimary: true } });
  }
  let message = null;
  if (row?.conversationId && prisma.message?.create) {
    message = await prisma.message.create({
      data: {
        conversationId: row.conversationId,
        senderId: input.actorId,
        content: input.title,
        type: 'card',
        payload: {
          kind: input.kind,
          stageId: stage.id,
          itemId: input.itemId,
          itemType: input.itemType,
          contractorId: row.id,
        },
      },
      include: { sender: { select: { id: true, fullName: true, email: true } } },
    });
    if (prisma.conversation?.update) {
      await prisma.conversation.update({ where: { id: row.conversationId }, data: { updatedAt: new Date() } });
    }
    ws.emitNewMessage?.(row.conversationId, message);
  }
  const otherId = input.actorId === project.homeownerId
    ? (row?.contractorUserId || project.generalContractorId)
    : project.homeownerId;
  if (otherId && otherId !== input.actorId) {
    await ws.sendNotification?.(otherId, {
      type: input.kind === 'material' ? 'stage_material_added' : input.kind === 'team' ? 'stage_team_member_added' : 'stage_file_added',
      title: input.kind === 'material' ? 'Material added' : input.kind === 'team' ? 'Team member added' : 'File added',
      message: input.title,
      data: {
        projectId: project.id,
        stageId: stage.id,
        conversationId: row?.conversationId,
        messageId: message?.id,
        itemId: input.itemId,
      },
    });
  }
  return message;
}
