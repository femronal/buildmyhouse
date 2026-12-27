import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  ADD_ONLY_IN_PROGRESS,
  assertCanManageStageItem,
  assertStageInProgress,
  hideStageContactsForHomeowner,
} from './stage-item-access';
import { hydrateCardMessage, postStageCard } from '../chat/card-messages';

describe('stage item access', () => {
  const stage = {
    id: 's-lawyer',
    projectId: 'p1',
    projectContractorId: 'lawyer',
    status: 'in_progress',
    project: { id: 'p1', homeownerId: 'home', generalContractorId: 'gc1', paymentModel: 'pay_by_stage', budget: 1000, stages: [], payments: [] },
  };

  it('lets the contractor who owns the scope add items', async () => {
    const prisma = {
      projectContractor: {
        findUnique: async () => ({ id: 'lawyer', contractorUserId: 'gc2', isPrimary: false }),
      },
    };
    await expect(assertCanManageStageItem(prisma, stage, { userId: 'gc2', role: 'general_contractor' })).resolves.toBeUndefined();
  });

  it('stops a contractor from another scope', async () => {
    const prisma = {
      projectContractor: {
        findUnique: async () => ({ id: 'lawyer', contractorUserId: 'gc2', isPrimary: false }),
      },
    };
    await expect(assertCanManageStageItem(prisma, stage, { userId: 'gc1', role: 'general_contractor' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses adding to a stage that is not in progress', () => {
    expect(() => assertStageInProgress({ status: 'completed' }, { userId: 'gc2', role: 'general_contractor' })).toThrow(ADD_ONLY_IN_PROGRESS);
    expect(() => assertStageInProgress({ status: 'pending_homeowner_approval' }, { userId: 'gc2', role: 'general_contractor' })).toThrow(BadRequestException);
    expect(() => assertStageInProgress({ status: 'not_started' }, { userId: 'gc2', role: 'general_contractor' })).toThrow(BadRequestException);
  });

  it('lets an extra contractor add only inside their own in-progress scope', async () => {
    const prisma = {
      projectContractor: {
        findUnique: async () => ({ id: 'lawyer', contractorUserId: 'gc2', isPrimary: false }),
      },
    };
    await expect(assertCanManageStageItem(prisma, stage, { userId: 'gc2', role: 'general_contractor' })).resolves.toBeUndefined();
    expect(() => assertStageInProgress({ status: 'in_progress' }, { userId: 'gc2', role: 'general_contractor' })).not.toThrow();
    await expect(assertCanManageStageItem(prisma, stage, { userId: 'other', role: 'general_contractor' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('hides team phone and supplier contact from the homeowner before funding', async () => {
    const prisma = {
      projectContractor: {
        findUnique: async () => ({ id: 'primary', isPrimary: true, contractorUserId: 'gc1' }),
      },
    };
    const project = {
      id: 'p1',
      paymentModel: 'pay_by_stage',
      budget: 130000,
      payments: [],
      stages: [{
        id: 's1',
        order: 1,
        projectContractorId: 'primary',
        estimatedCost: 100000,
        depositDue: 130000,
        materials: [{ id: 'm1', name: 'Cement', supplierContact: '08030000000' }],
        teamMembers: [{ id: 't1', name: 'Emeka', phone: '08030000000', email: 'emeka@example.com' }],
      }],
    };
    const hidden = await hideStageContactsForHomeowner(prisma, project);
    expect(hidden.stages[0].materials[0].supplierContact).toBeUndefined();
    expect(hidden.stages[0].teamMembers[0].phone).toBeUndefined();
    expect(hidden.stages[0].teamMembers[0].email).toBeUndefined();
  });

  it('shows team phone and supplier contact after the first stage is funded', async () => {
    const prisma = {
      projectContractor: {
        findUnique: async () => ({ id: 'primary', isPrimary: true, contractorUserId: 'gc1' }),
      },
    };
    const project = {
      id: 'p1',
      paymentModel: 'pay_by_stage',
      budget: 130000,
      payments: [{ stageId: 's1', status: 'completed', amount: 130000 }],
      stages: [{
        id: 's1',
        order: 1,
        projectContractorId: 'primary',
        estimatedCost: 100000,
        depositDue: 130000,
        materials: [{ id: 'm1', name: 'Cement', supplierContact: '08030000000' }],
        teamMembers: [{ id: 't1', name: 'Emeka', phone: '08030000000', email: 'emeka@example.com' }],
      }],
    };
    const shown = await hideStageContactsForHomeowner(prisma, project);
    expect(shown.stages[0].materials[0].supplierContact).toBe('08030000000');
    expect(shown.stages[0].teamMembers[0].phone).toBe('08030000000');
  });
});

describe('stage cards', () => {
  it('posts one card and keeps a removed card in the thread', async () => {
    const created: any[] = [];
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ id: 'primary', conversationId: 'c1', contractorUserId: 'gc1' }),
        findFirst: async () => ({ id: 'primary', conversationId: 'c1', contractorUserId: 'gc1' }),
      },
      message: {
        create: async ({ data }: any) => {
          const row = { id: 'msg1', ...data, createdAt: new Date() };
          created.push(row);
          return row;
        },
      },
      conversation: { update: async () => ({}) },
      stageMaterial: { findUnique: async () => null },
    };
    const ws = { emitNewMessage: jest.fn(), sendNotification: jest.fn() };
    await postStageCard(prisma, ws, {
      stage: { id: 's1', projectId: 'p1', projectContractorId: 'primary', project: { id: 'p1', homeownerId: 'home', generalContractorId: 'gc1' } },
      actorId: 'gc1',
      kind: 'material',
      itemId: 'm1',
      title: 'Material added: Cement',
    });
    expect(created).toHaveLength(1);
    expect(ws.sendNotification).toHaveBeenCalledWith('home', expect.objectContaining({
      data: expect.objectContaining({ conversationId: 'c1', messageId: 'msg1' }),
    }));
    const hydrated = await hydrateCardMessage(prisma, created[0], { userId: 'home', role: 'homeowner' });
    expect(hydrated.card.removed).toBe(true);
    expect(hydrated.card.name).toBe('Cement');
  });

  it('marks an edited material card from the current record', async () => {
    const createdAt = new Date('2026-12-26T10:00:00.000Z');
    const updatedAt = new Date('2026-12-26T11:30:00.000Z');
    const prisma: any = {
      projectContractor: { findUnique: async () => ({ id: 'primary', isPrimary: true }) },
      stageMaterial: {
        findUnique: async () => ({
          id: 'm1',
          stageId: 's1',
          name: 'Cement, Dangote 42.5R',
          quantity: 40,
          unit: 'bags',
          unitPrice: 9500,
          totalPrice: 380000,
          supplier: 'Example Building Supplies',
          supplierContact: '08030000000',
          brand: 'Dangote',
          receiptUrl: '/receipts/cement.pdf',
          photoUrl: '/materials/cement.jpg',
          createdAt,
          updatedAt,
          stage: {
            id: 's1',
            name: 'Framing',
            projectContractorId: 'primary',
            project: {
              paymentModel: 'pay_by_stage',
              budget: 130000,
              stages: [{ id: 's1', order: 1, projectContractorId: 'primary', depositDue: 130000 }],
              payments: [{ stageId: 's1', status: 'completed' }],
            },
          },
        }),
      },
    };
    const hydrated = await hydrateCardMessage(prisma, {
      type: 'card',
      payload: { kind: 'material', itemId: 'm1', stageId: 's1' },
    }, { userId: 'home', role: 'homeowner' });
    expect(hydrated.card.edited).toBe(true);
    expect(hydrated.card.name).toBe('Cement, Dangote 42.5R');
    expect(hydrated.card.supplierContact).toBe('08030000000');
    expect(hydrated.card.receiptUrl).toBe('/receipts/cement.pdf');
    expect(hydrated.card.photoUrl).toBe('/materials/cement.jpg');
    const fromPayload = await hydrateCardMessage(prisma, {
      type: 'text',
      content: 'Material added: Cement, Dangote 42.5R',
      payload: JSON.stringify({ kind: 'material', itemId: 'm1', stageId: 's1' }),
    }, { userId: 'home', role: 'homeowner' });
    expect(fromPayload.type).toBe('card');
    expect(fromPayload.card.photoUrl).toBe('/materials/cement.jpg');
    expect(fromPayload.card.quantity).toBe(40);
  });
});
