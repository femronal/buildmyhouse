import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProjectChatService } from './project-chat.service';
import { CONTACT_BLOCKED_LINE } from '../job-chat/job-chat.policy';
import * as fs from 'fs';
import * as path from 'path';

function serviceWith(prisma: any, jobs?: any) {
  return new ProjectChatService(
    prisma,
    { generateToken: async () => 'token' } as any,
    { send: async () => true } as any,
    { draftJobAgreementFromChat: async () => null, transcribeJobAudio: async () => null, suggestJobQuote: async () => null } as any,
    { emitNewMessage: () => undefined } as any,
    jobs || {
      createForProjectContractor: async () => ({ id: 'job1', providerLink: 'https://gc.buildmyhouse.app/j/invite', status: 'awaiting_participant' }),
      attachJoinedProvider: async () => ({ id: 'job1', status: 'negotiating' }),
    },
  );
}

describe('project contractor chats', () => {
  const project = {
    id: 'p1',
    name: 'Water Pump',
    city: 'Lagos',
    state: 'Lagos',
    homeownerId: 'home',
    generalContractorId: 'gc1',
    budget: 195000,
    paymentModel: 'pay_by_stage',
    stages: [
      { id: 's1', order: 1, estimatedCost: 100000, depositDue: 130000, projectContractorId: 'primary', status: 'not_started' },
      { id: 'l1', order: 2, estimatedCost: 80000, depositDue: 104000, projectContractorId: 'lawyer', status: 'not_started' },
    ],
    payments: [],
  };

  it('stops a contractor from opening another contractor chat', async () => {
    const prisma: any = {
      project: { findUnique: async () => project },
      projectContractor: {
        findMany: async () => ([
          { id: 'primary', projectId: 'p1', contractorUserId: 'gc1', role: 'GC', name: 'Chinedu', email: 'gc@example.com', conversationId: 'c1', status: 'joined', isPrimary: true, scopeStatus: 'accepted' },
          { id: 'lawyer', projectId: 'p1', contractorUserId: 'gc2', role: 'Lawyer', name: 'Ngozi', email: 'lawyer@example.com', conversationId: 'c2', status: 'joined', isPrimary: false, scopeStatus: null },
        ]),
        findFirst: async ({ where }: any) => (where.isPrimary ? { id: 'primary', projectId: 'p1', isPrimary: true, conversationId: 'c1' } : where.contractorUserId === 'gc2' ? { id: 'lawyer' } : null),
        findUnique: async ({ where }: any) => (where.id === 'lawyer' ? { id: 'lawyer', projectId: 'p1', contractorUserId: 'gc2', conversationId: 'c2', isPrimary: false } : null),
      },
      stage: { updateMany: async () => ({ count: 0 }), count: async () => 2 },
      message: { count: async () => 0, findMany: async () => [], findFirst: async () => null, create: async (args: any) => ({ id: 'scope-card', ...args.data, createdAt: new Date() }), update: async () => ({}) },
      user: { findUnique: async () => ({ id: 'gc1', fullName: 'Chinedu', email: 'gc@example.com' }) },
      conversation: { findMany: async () => [] },
      jobChat: { findUnique: async () => null },
    };
    const chats = serviceWith(prisma);
    await expect(chats.openContractorChat('gc1', 'general_contractor', 'p1', 'lawyer')).rejects.toThrow();
  });

  it('lets the homeowner list every contractor chat', async () => {
    const prisma: any = {
      project: { findUnique: async () => project },
      projectContractor: {
        findMany: async () => ([
          { id: 'primary', projectId: 'p1', contractorUserId: 'gc1', role: 'GC', name: 'Chinedu', email: 'gc@example.com', conversationId: 'c1', status: 'joined', isPrimary: true, scopeStatus: 'accepted' },
          { id: 'lawyer', projectId: 'p1', contractorUserId: 'gc2', role: 'Lawyer', name: 'Ngozi', email: 'lawyer@example.com', conversationId: 'c2', status: 'joined', isPrimary: false, scopeStatus: null },
        ]),
        findFirst: async () => ({ id: 'primary', projectId: 'p1', isPrimary: true, conversationId: 'c1' }),
      },
      stage: { updateMany: async () => ({ count: 0 }), count: async () => 2 },
      message: { count: async () => 1 },
      jobChat: { findUnique: async () => null },
      user: { findUnique: async () => ({ fullName: 'Ada', email: 'ada@example.com', pictureUrl: null }) },
    };
    const chats = serviceWith(prisma);
    const listed = await chats.listContractorChats('home', 'homeowner', 'p1');
    expect(listed.chats.map((chat) => chat.id)).toEqual(['primary', 'lawyer']);
    expect(listed.chats[1].needsJobChat).toBe(true);
    expect(listed.chats[1].jobChatId).toBe('job1');
  });

  it('blocks a phone number in the owner GC chat before that scope is funded', async () => {
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ id: 'primary', projectId: 'p1', conversationId: 'c1', contractorUserId: 'gc1', isPrimary: true }),
      },
      project: {
        findUnique: async () => ({ ...project, payments: [] }),
      },
      message: {
        findMany: async () => [],
        create: async () => {
          throw new Error('should not send');
        },
      },
    };
    const chats = serviceWith(prisma);
    const result = await chats.sendContractorMessage('home', 'homeowner', 'c1', 'Call me on 08031234567');
    expect(result).toMatchObject({ ok: false, code: 'contact_blocked', message: CONTACT_BLOCKED_LINE });
  });

  it('allows a phone number after that scope first stage is funded, with no admin confirmation step', async () => {
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ id: 'primary', projectId: 'p1', conversationId: 'c1', contractorUserId: 'gc1', isPrimary: true }),
      },
      project: {
        findUnique: async () => ({
          ...project,
          payments: [{ stageId: 's1', status: 'completed', amount: 130000 }],
        }),
      },
      message: {
        findMany: async () => [],
        create: async ({ data }: any) => ({ id: 'm1', ...data, sender: { id: 'home', fullName: 'Adaeze', email: 'a@example.com' } }),
      },
      conversation: { update: async () => ({}) },
    };
    const chats = serviceWith(prisma);
    const result = await chats.sendContractorMessage('home', 'homeowner', 'c1', 'Call me on 08031234567');
    expect((result as any).content).toBe('Call me on 08031234567');
  });

  it('does not unblock a lawyer chat because the GC first stage was funded', async () => {
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ id: 'lawyer', projectId: 'p1', conversationId: 'c2', contractorUserId: 'gc2', isPrimary: false }),
      },
      project: {
        findUnique: async () => ({
          ...project,
          payments: [{ stageId: 's1', status: 'completed', amount: 130000 }],
        }),
      },
      message: { findMany: async () => [] },
    };
    const chats = serviceWith(prisma);
    const result = await chats.sendContractorMessage('home', 'homeowner', 'c2', 'Email me at ada@example.com');
    expect(result).toMatchObject({ code: 'contact_blocked' });
  });

  it('lets admin add a contractor and refuses a homeowner', async () => {
    const created: any[] = [];
    const prisma: any = {
      project: { findUnique: async () => project },
      projectContractor: {
        findFirst: async ({ where }: any) => (where.isPrimary ? { id: 'primary', projectId: 'p1', isPrimary: true, conversationId: 'c1' } : null),
        findMany: async () => [],
        create: async ({ data }: any) => {
          created.push(data);
          return { id: 'lawyer', ...data };
        },
        update: async () => ({}),
      },
      user: { findUnique: async () => null },
      jobChat: { findUnique: async () => null },
      conversation: {
        findMany: async () => [],
        create: async () => ({ id: 'c2', participants: [] }),
        update: async () => ({}),
      },
      stage: { updateMany: async () => ({ count: 0 }), count: async () => 1 },
      projectAdminThread: {
        findUnique: async () => ({ id: 't1', conversationId: 'admin1' }),
      },
      message: { create: async () => ({}) },
    };
    const chats = serviceWith(prisma);
    await expect(chats.addContractor('home', 'homeowner', 'p1', { role: 'Lawyer', name: 'Ngozi', email: 'ngozi@example.com' })).rejects.toBeInstanceOf(ForbiddenException);
    const added = await chats.addContractor('admin1', 'admin', 'p1', { role: 'Lawyer', name: 'Ngozi', email: 'ngozi@example.com' });
    expect(added.conversationId).toBe('c2');
    expect(added.jobChatId).toBe('job1');
    expect(created[0].email).toBe('ngozi@example.com');
  });

  it('refuses adding a contractor who is already on the project', async () => {
    const prisma: any = {
      project: { findUnique: async () => project },
      projectContractor: {
        findFirst: async ({ where }: any) => (where.isPrimary ? { id: 'primary', projectId: 'p1', isPrimary: true, conversationId: 'c1' } : { id: 'lawyer', email: 'ngozi@example.com' }),
      },
      user: { findUnique: async () => null },
      stage: { updateMany: async () => ({ count: 0 }), count: async () => 1 },
    };
    const chats = serviceWith(prisma);
    await expect(chats.addContractor('admin1', 'admin', 'p1', { role: 'Lawyer', name: 'Ngozi', email: 'ngozi@example.com' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('finds an existing contractor by email for the admin form', async () => {
    const prisma: any = {
      contractor: {
        findMany: async () => ([{
          userId: 'gc2',
          name: 'Marcus Okunola',
          specialty: 'Electrician',
          location: 'Lagos',
          lgaLabel: 'Ikeja',
          stateLabel: 'Lagos',
          verified: true,
          user: { id: 'gc2', fullName: 'Marcus Okunola', email: 'marcus@example.com' },
        }]),
      },
      artisanListing: { findMany: async () => [] },
    };
    const chats = serviceWith(prisma);
    const rows = await chats.searchContractors('admin', 'marcus@example.com');
    expect(rows).toEqual([expect.objectContaining({ name: 'Marcus Okunola', email: 'marcus@example.com', trade: 'Electrician' })]);
    await expect(chats.searchContractors('homeowner', 'marcus')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('registers the add-contractor route before the person reply route', () => {
    const source = fs.readFileSync(path.join(__dirname, 'project-chat.admin.controller.ts'), 'utf8');
    expect(source.indexOf("@Post(':projectId/contractors')")).toBeGreaterThan(-1);
    expect(source.indexOf("@Post(':projectId/contractors')")).toBeLessThan(source.indexOf("@Post(':projectId/:personId')"));
    expect(source.indexOf("@Get('contractors')")).toBeLessThan(source.indexOf("@Get(':projectId/:personId')"));
    expect(source.indexOf("@Get('general/:personId')")).toBeLessThan(source.indexOf("@Get(':projectId/:personId')"));
    expect(source.indexOf("@Post('general/:personId')")).toBeLessThan(source.indexOf("@Post(':projectId/:personId')"));
    expect(source.indexOf("@Post(':projectId/groups/:groupId/remove')")).toBeLessThan(source.indexOf("@Post(':projectId/:personId')"));
    expect(source.indexOf("@Post(':projectId/groups/:groupId/readmit')")).toBeLessThan(source.indexOf("@Post(':projectId/:personId')"));
    expect(source.indexOf("@Post(':projectId/groups/:groupId/close')")).toBeLessThan(source.indexOf("@Post(':projectId/:personId')"));
  });

  it('keeps admin threads private', async () => {
    const opened: string[] = [];
    const prisma: any = {
      project: { findUnique: async () => project },
      projectContractor: { findFirst: async () => null },
      projectAdminThread: {
        findUnique: async ({ where }: any) => {
          opened.push(where.projectId_userId.userId);
          return { id: 't-' + where.projectId_userId.userId, conversationId: 'c-' + where.projectId_userId.userId, userId: where.projectId_userId.userId };
        },
      },
      message: { findMany: async () => [] },
      user: { findUnique: async ({ where }: any) => ({ id: where.id, fullName: where.id, role: where.id === 'home' ? 'homeowner' : 'general_contractor' }) },
    };
    const chats = serviceWith(prisma);
    const contractorThread = await chats.openAdminThread('gc1', 'general_contractor', 'p1', 'home');
    const homeownerThread = await chats.openAdminThread('home', 'homeowner', 'p1', 'gc1');
    expect(contractorThread.person?.id).toBe('gc1');
    expect(homeownerThread.person?.id).toBe('home');
    expect(opened).toEqual(['gc1', 'home']);
    await expect(chats.openAdminThread('stranger', 'homeowner', 'p1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not return a scope card until a scope is written', async () => {
    const prisma: any = {
      project: { findUnique: async () => project },
      projectContractor: {
        findMany: async () => ([
          { id: 'primary', projectId: 'p1', contractorUserId: 'gc1', role: 'GC', name: 'Chinedu', email: 'gc@example.com', conversationId: 'c1', status: 'joined', isPrimary: true, scopeStatus: 'accepted', scopeTitle: null, scopeBody: null, scopeStages: null },
        ]),
        findFirst: async () => ({ id: 'primary', projectId: 'p1', isPrimary: true, conversationId: 'c1' }),
        findUnique: async () => ({ id: 'primary', projectId: 'p1', contractorUserId: 'gc1', conversationId: 'c1', isPrimary: true, scopeStatus: 'accepted', scopeTitle: null, scopeBody: null, scopeStages: null }),
      },
      stage: { updateMany: async () => ({ count: 0 }), count: async () => 1 },
      message: { count: async () => 0, findMany: async () => [], findFirst: async () => null, create: async (args: any) => ({ id: 'scope-card', ...args.data, createdAt: new Date() }), update: async () => ({}) },
      user: { findUnique: async () => ({ id: 'gc1', fullName: 'Chinedu', email: 'gc@example.com' }) },
      conversation: { findMany: async () => [] },
    };
    const chats = serviceWith(prisma);
    const opened = await chats.openContractorChat('home', 'homeowner', 'p1');
    expect(opened.scope).toBeNull();
  });

  it('returns only that scope stages and money on the dashboard', async () => {
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({
          id: 'lawyer',
          projectId: 'p1',
          contractorUserId: 'gc2',
          conversationId: 'c2',
          isPrimary: false,
          name: 'Ngozi',
          role: 'Lawyer',
          scopeStatus: 'accepted',
          contractorAmount: 80000,
        }),
      },
      project: {
        findUnique: async () => ({
          ...project,
          payments: [{ stageId: 'l1', status: 'completed', amount: 104000 }],
        }),
      },
    };
    const chats = serviceWith(prisma);
    const dash = await chats.scopeDashboard('home', 'homeowner', 'p1', 'lawyer');
    expect(dash.stages.map((stage: any) => stage.id)).toEqual(['l1']);
    expect(dash.contractorAmount).toBe(80000);
  });

  it('creates stages when both people approve a written scope', async () => {
    const stages: any[] = [];
    const row = {
      id: 'lawyer',
      projectId: 'p1',
      contractorUserId: 'gc2',
      conversationId: 'c2',
      isPrimary: false,
      scopeStatus: 'proposed',
      scopeStages: [{ name: 'Title check', amount: 80000, duration: '3 days', doneWhen: 'The report is written.' }],
      contractorAmount: 80000,
      homeownerApprovedAt: null,
      contractorApprovedAt: new Date(),
      scopeTitle: 'Title check',
      scopeBody: 'Check the land title',
      scopeVersion: 1,
    };
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ ...row }),
        update: async ({ data }: any) => Object.assign(row, data),
      },
      project: { findUnique: async () => project },
      stage: {
        deleteMany: async () => ({ count: 0 }),
        findFirst: async () => ({ order: 2 }),
        create: async ({ data }: any) => {
          stages.push(data);
          return data;
        },
      },
      message: { create: async () => ({}) },
    };
    const chats = serviceWith(prisma);
    await chats.approveScope('home', 'lawyer');
    expect(stages).toHaveLength(1);
    expect(stages[0].projectContractorId).toBe('lawyer');
    expect(stages[0].name).toBe('Title check');
    expect(stages[0].doneWhen).toBe('The report is written.');
  });

  it('keeps a funded not_started stage when a rewritten scope is approved', async () => {
    const stages = [{ id: 's-keep', projectId: 'p1', projectContractorId: 'lawyer', name: 'Old title check', order: 2, status: 'not_started', estimatedCost: 80000 }];
    const row = {
      id: 'lawyer',
      projectId: 'p1',
      contractorUserId: 'gc2',
      conversationId: 'c2',
      isPrimary: false,
      scopeStatus: 'proposed',
      scopeStages: [{ name: 'New title check', amount: 90000, duration: '4 days', doneWhen: 'The new report is written.' }],
      contractorAmount: 90000,
      homeownerApprovedAt: null,
      contractorApprovedAt: new Date(),
      scopeTitle: 'Title check',
      scopeBody: 'Check the land title',
      scopeVersion: 2,
    };
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ ...row }),
        update: async ({ data }: any) => Object.assign(row, data),
      },
      project: { findUnique: async () => project },
      stage: {
        findMany: async () => stages,
        findFirst: async () => ({ order: 2 }),
        update: async ({ where, data }: any) => Object.assign(stages.find((stage) => stage.id === where.id), data),
        delete: async () => {
          throw new Error('funded stage should stay');
        },
        create: async () => {
          throw new Error('should update the existing stage');
        },
      },
      payment: { findFirst: async () => ({ id: 'pay1', stageId: 's-keep', status: 'completed' }) },
      message: { create: async () => ({}) },
    };
    const chats = serviceWith(prisma);
    await chats.approveScope('home', 'lawyer');
    expect(stages).toHaveLength(1);
    expect(stages[0].id).toBe('s-keep');
    expect(stages[0].name).toBe('Old title check');
  });

  it('rejects a scope rewrite when work or money is already on it', async () => {
    const row = {
      id: 'lawyer',
      projectId: 'p1',
      contractorUserId: 'gc2',
      conversationId: 'c2',
      isPrimary: false,
      scopeStatus: 'accepted',
      scopeTitle: 'Title check',
      scopeBody: 'Check the land title',
      scopeStages: [{ name: 'Title check', amount: 80000, duration: '3 days', doneWhen: 'The report is written.' }],
      contractorAmount: 80000,
      scopeVersion: 1,
    };
    const prisma: any = {
      projectContractor: { findUnique: async () => row },
      stage: { findMany: async () => [{ id: 's1', status: 'in_progress' }] },
    };
    const chats = serviceWith(prisma);
    await expect(chats.saveScope('gc2', 'general_contractor', 'lawyer', {
      title: 'Title check',
      scope: 'Check the land title again',
      contractorAmount: 80000,
      stages: [{ name: 'Title check', amount: 80000, duration: '3 days', doneWhen: 'The report is written.' }],
      inspectionChoice: 'skipped',
    })).rejects.toThrow('This scope is agreed and work or money is already on it. Ask for a stage change instead.');
  });

  it('keeps the agreed snapshot when the contractor rewrites an accepted scope', async () => {
    const row: any = {
      id: 'lawyer',
      projectId: 'p1',
      contractorUserId: 'gc2',
      conversationId: 'c2',
      isPrimary: false,
      scopeStatus: 'accepted',
      scopeTitle: 'Title check',
      scopeBody: 'Check the land title',
      scopeExclusions: null,
      scopeMaterialsBy: null,
      scopeStages: [{ name: 'Title check', amount: 80000, duration: '3 days', doneWhen: 'The report is written.' }],
      contractorAmount: 80000,
      scopeVersion: 1,
    };
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ ...row }),
        update: async ({ data }: any) => Object.assign(row, data),
      },
      stage: { findMany: async () => [{ id: 's1', status: 'not_started' }] },
      payment: { findFirst: async () => null },
      contractorPayout: { findFirst: async () => null },
      message: {
        create: async () => ({}),
        findFirst: async () => null,
        update: async () => ({}),
      },
    };
    const chats = serviceWith(prisma);
    const saved = await chats.saveScope('gc2', 'general_contractor', 'lawyer', {
      title: 'Title check',
      scope: 'Check the land title and the survey',
      contractorAmount: 90000,
      stages: [{ name: 'Title check', amount: 90000, duration: '4 days', doneWhen: 'The report is written.' }],
      inspectionChoice: 'skipped',
    });
    expect(row.agreedScopeSnapshot.scope).toBe('Check the land title');
    expect(row.scopeStatus).toBe('proposed');
    expect(saved?.agreedVersion).toBe(true);
  });

  it('stops a contractor from sending in another contractor chat', async () => {
    const prisma: any = {
      projectContractor: {
        findUnique: async () => ({ id: 'lawyer', projectId: 'p1', contractorUserId: 'gc2', conversationId: 'c2', isPrimary: false }),
      },
      project: { findUnique: async () => project },
    };
    const chats = serviceWith(prisma);
    await expect(chats.sendContractorMessage('gc1', 'general_contractor', 'c2', 'Hello')).rejects.toThrow();
  });

  it('does not change the job chat funding handoff', () => {
    const source = fs.readFileSync(path.join(__dirname, '../job-chat/job-chat.service.ts'), 'utf8');
    expect(source).toContain('private async copyJobChatIntoProject');
    expect(source).toContain('await this.copyJobChatIntoProject(job, job.projectId)');
    expect(source).toContain("kind: 'pre_job_imported'");
  });
});
