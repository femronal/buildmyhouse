import { NextStepService } from './next-step.service';
import { projectMoney } from './contractor-home';

type Row = Record<string, any>;

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (key === 'OR') return (value as Row[]).some((part) => matches(row, part));
    if (key === 'AND') return (value as Row[]).every((part) => matches(row, part));
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      if ('in' in value) return (value.in as unknown[]).includes(row[key]);
      if ('not' in value) return row[key] !== value.not;
      if ('gte' in value) return row[key] && new Date(row[key]).getTime() >= new Date(value.gte).getTime();
      if ('notIn' in value) return !(value.notIn as unknown[]).includes(row[key]);
      if ('some' in value) return Array.isArray(row[key]) && row[key].some((item: Row) => matches(item, value.some));
    }
    return row[key] === value;
  });
}

describe('contractor home next steps', () => {
  const gc = 'gc-1';
  const other = 'gc-2';
  const homeowner = 'ho-1';
  let queryCount = 0;
  const db = {
    projects: [] as Row[],
    chats: [] as Row[],
    participants: [] as Row[],
    messages: [] as Row[],
    cards: [] as Row[],
    users: [] as Row[],
    contractors: [] as Row[],
  };

  const prisma: any = {
    project: {
      findMany: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.projects.filter((row) => matches(row, where)).map((row) => ({
          ...row,
          homeowner: db.users.find((user) => user.id === row.homeownerId) || { id: row.homeownerId, fullName: 'Mulikah Ade' },
          stages: row.stages || [],
          payments: row.payments || [],
          projectContractors: row.projectContractors || [],
          projectRequests: row.projectRequests || [],
        }));
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        const row = db.projects.find((item) => item.id === where.id);
        return row ? { ...row, stages: row.stages || [], payments: row.payments || [], projectContractors: row.projectContractors || [] } : null;
      }),
    },
    jobParticipant: {
      findMany: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.participants.filter((row) => matches(row, where));
      }),
    },
    jobChat: {
      findMany: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.chats.filter((row) => matches(row, where)).map((row) => ({
          ...row,
          agreements: row.agreements || [],
          flags: row.flags || [],
          events: row.events || [],
        }));
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        const row = db.chats.find((item) => item.id === where.id);
        return row ? { ...row, agreements: row.agreements || [], flags: row.flags || [], events: row.events || [], participants: db.participants.filter((part) => part.jobChatId === row.id) } : null;
      }),
    },
    contractor: {
      findUnique: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.contractors.find((row) => row.userId === where.userId) || null;
      }),
    },
    nextStepCard: {
      findMany: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.cards.filter((row) => matches(row, where));
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.cards.find((row) => matches(row, where)) || null;
      }),
      count: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.cards.filter((row) => matches(row, where)).length;
      }),
      create: jest.fn(async ({ data }: any) => {
        queryCount += 1;
        const row = { id: `card-${db.cards.length + 1}`, shownCount: 1, state: 'shown', pushSent: false, createdAt: new Date(), updatedAt: new Date(), ...data };
        db.cards.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        queryCount += 1;
        const row = db.cards.find((item) => item.id === where.id);
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      }),
    },
    message: {
      findMany: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.messages.filter((row) => matches(row, where));
      }),
    },
    user: {
      findMany: jest.fn(async ({ where }: any) => {
        queryCount += 1;
        return db.users.filter((row) => matches(row, where));
      }),
    },
  };
  const ws = { sendNotification: jest.fn() };
  const service = new NextStepService(prisma, ws as never);

  function stage(id: string, order: number, status: string, extra: Row = {}) {
    return {
      id,
      name: extra.name || `Stage ${order}`,
      order,
      status,
      estimatedCost: extra.estimatedCost ?? 100000,
      depositDue: extra.depositDue ?? 100000,
      materials: extra.materials || [],
      teamMembers: extra.teamMembers || [],
      media: extra.media || [],
      documents: extra.documents || [],
      contractorPayouts: extra.contractorPayouts || [],
      projectContractorId: extra.projectContractorId || null,
      startDate: extra.startDate || null,
      estimatedDuration: extra.estimatedDuration || '7 days',
    };
  }

  function project(id: string, extra: Row = {}) {
    return {
      id,
      name: extra.name || id,
      status: extra.status || 'active',
      progress: extra.progress ?? 20,
      archivedAt: extra.archivedAt || null,
      homeownerId: extra.homeownerId || homeowner,
      generalContractorId: extra.generalContractorId === undefined ? gc : extra.generalContractorId,
      paymentModel: extra.paymentModel || 'pay_by_stage',
      budget: extra.budget ?? 300000,
      completedAt: extra.completedAt || null,
      updatedAt: extra.updatedAt || new Date('2026-12-29T10:00:00Z'),
      aiAnalysis: extra.aiAnalysis || null,
      stages: extra.stages || [stage(`${id}-s1`, 1, 'in_progress', { name: 'Tiling' })],
      payments: extra.payments || [{ amount: 100000, status: 'completed' }],
      projectContractors: extra.projectContractors || [{
        id: `${id}-pc`,
        contractorUserId: extra.generalContractorId === undefined ? gc : extra.generalContractorId,
        conversationId: `${id}-conv`,
        isPrimary: true,
        scopeStatus: 'agreed',
        homeownerApprovedAt: new Date(),
        contractorApprovedAt: new Date(),
        scopeTitle: null,
      }],
      projectRequests: extra.projectRequests || [],
    };
  }

  function chat(id: string, extra: Row = {}) {
    return {
      id,
      title: extra.title || id,
      conversationId: extra.conversationId || `${id}-conv`,
      status: extra.status || 'negotiating',
      homeownerUserId: homeowner,
      activeProviderUserId: extra.activeProviderUserId || gc,
      closedAt: extra.closedAt || null,
      projectId: extra.projectId || null,
      inspectionStatus: extra.inspectionStatus || null,
      arrivedAt: extra.arrivedAt || null,
      fundingDeclaredAt: extra.fundingDeclaredAt || null,
      fundingConfirmedAt: extra.fundingConfirmedAt || null,
      updatedAt: extra.updatedAt || new Date('2026-12-29T11:00:00Z'),
      agreements: extra.agreements || [],
      flags: extra.flags || [],
      events: extra.events || [],
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    queryCount = 0;
    db.projects = [];
    db.chats = [];
    db.participants = [];
    db.messages = [];
    db.cards = [];
    db.users = [
      { id: homeowner, fullName: 'Mulikah Ade' },
      { id: gc, fullName: 'Mide V.' },
      { id: other, fullName: 'Other GC' },
    ];
    db.contractors = [{ userId: gc, verified: true, bankAccounts: [{ id: 'bank-1' }] }];
  });

  it('returns projects and open job chats together', async () => {
    db.projects = [project('p1', { name: 'Bathroom Renovation' })];
    db.chats = [chat('j1', { title: 'Washing Machine Repair' })];
    db.participants = [{ jobChatId: 'j1', userId: gc, role: 'provider', leftAt: null }];

    const result = await service.forContractorHome(gc);
    expect(result.jobs.map((job) => job.title).sort()).toEqual(['Bathroom Renovation', 'Washing Machine Repair']);
    expect(result.jobs.some((job) => job.type === 'project')).toBe(true);
    expect(result.jobs.some((job) => job.type === 'job_chat')).toBe(true);
  });

  it('does not duplicate a job after the chat becomes a project', async () => {
    db.projects = [project('p1', { name: 'Bathroom Renovation' })];
    db.chats = [chat('j1', { title: 'Bathroom Renovation', status: 'project_active', projectId: 'p1', fundingConfirmedAt: new Date() })];
    db.participants = [{ jobChatId: 'j1', userId: gc, role: 'provider', leftAt: null }];

    const result = await service.forContractorHome(gc);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].type).toBe('project');
    expect(result.jobs[0].projectId).toBe('p1');
  });

  it('excludes another contractor and homeowner-only projects', async () => {
    db.projects = [
      project('mine', { name: 'Mine' }),
      project('theirs', { name: 'Theirs', generalContractorId: other, projectContractors: [{ id: 'pc-o', contractorUserId: other, conversationId: 'c-o', isPrimary: true, scopeStatus: 'agreed' }] }),
      project('owned', { name: 'Owned', generalContractorId: null, homeownerId: gc, projectContractors: [] }),
    ];
    db.chats = [chat('other-job', { activeProviderUserId: other })];
    db.participants = [{ jobChatId: 'other-job', userId: other, role: 'provider', leftAt: null }];

    const result = await service.forContractorHome(gc);
    expect(result.jobs.map((job) => job.title)).toEqual(['Mine']);
  });

  it('gives an added contractor their own conversation and stages', async () => {
    db.projects = [project('p1', {
      name: 'Shared site',
      generalContractorId: other,
      stages: [
        stage('primary-1', 1, 'in_progress', { projectContractorId: 'pc-primary' }),
        stage('added-1', 1, 'in_progress', { name: 'Pipe replacement', projectContractorId: 'pc-added', materials: [] }),
      ],
      projectContractors: [
        { id: 'pc-primary', contractorUserId: other, conversationId: 'conv-primary', isPrimary: true, scopeStatus: 'agreed' },
        { id: 'pc-added', contractorUserId: gc, conversationId: 'conv-added', isPrimary: false, scopeStatus: 'agreed', scopeTitle: 'Plumbing' },
      ],
    })];

    const result = await service.forContractorHome(gc);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].conversationId).toBe('conv-added');
    expect(result.jobs[0].title).toBe('Plumbing');
    expect(result.jobs[0].stage?.name).toBe('Pipe replacement');
    expect(result.jobs[0].money).toBeNull();
  });

  it('returns a legacy project that has no chat', async () => {
    db.projects = [project('legacy', {
      name: 'Old inspection',
      status: 'inspection',
      projectContractors: [],
      projectRequests: [{ id: 'quote-1', status: 'accepted', stageId: null }],
      stages: [],
    })];

    const result = await service.forContractorHome(gc);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].conversationId).toBeNull();
    expect(result.jobs[0].status?.body).toBe('Visit the site and send your price');
    expect(result.jobs[0].card).toBeNull();
  });

  it('shows the same card on home and in the chat', async () => {
    db.projects = [project('p1', {
      stages: [stage('s1', 1, 'in_progress', { name: 'Tiling', materials: [] })],
    })];

    const home = await service.forContractorHome(gc);
    const chatCard = await service.forProject(gc, 'general_contractor', 'p1', 'p1-conv');
    expect(home.jobs[0].card?.cardKey).toBe('add_materials');
    expect(chatCard.card?.cardKey).toBe(home.jobs[0].card?.cardKey);
    expect(chatCard.card?.title).toBe(home.jobs[0].card?.title);
  });

  it('keeps the daily limit and dismissed cards off the home', async () => {
    const today = new Date();
    db.projects = [
      project('p1', { name: 'One', stages: [stage('s1', 1, 'in_progress', { materials: [{ id: 'm1' }], teamMembers: [] })] }),
      project('p2', { name: 'Two', stages: [stage('s2', 1, 'in_progress', { materials: [{ id: 'm2' }], teamMembers: [] })] }),
      project('p3', { name: 'Three', stages: [stage('s3', 1, 'in_progress', { materials: [{ id: 'm3' }], teamMembers: [] })] }),
      project('p4', { name: 'Four', stages: [stage('s4', 1, 'in_progress', { materials: [{ id: 'm4' }], teamMembers: [] })] }),
    ];
    db.cards = [
      { id: 'd1', userId: gc, conversationId: 'p1-conv', cardKey: 'team_and_files', stageId: 's1', state: 'dismissed', shownCount: 1, lastShownAt: today, updatedAt: today, pushSent: false },
      { id: 'a', userId: gc, conversationId: 'x', cardKey: 'team_and_files', stageId: 'old', state: 'shown', shownCount: 1, lastShownAt: today, updatedAt: today, pushSent: false },
      { id: 'b', userId: gc, conversationId: 'y', cardKey: 'team_and_files', stageId: 'old2', state: 'shown', shownCount: 1, lastShownAt: today, updatedAt: today, pushSent: false },
      { id: 'c', userId: gc, conversationId: 'z', cardKey: 'team_and_files', stageId: 'old3', state: 'shown', shownCount: 1, lastShownAt: today, updatedAt: today, pushSent: false },
    ];

    const result = await service.forContractorHome(gc);
    const first = result.jobs.find((job) => job.projectId === 'p1');
    expect(first?.card).toBeNull();
    expect(result.jobs.filter((job) => job.card?.cardKey === 'team_and_files')).toHaveLength(0);
    expect(result.jobs.every((job) => job.status || job.card)).toBe(true);
  });

  it('does not send notifications from the home', async () => {
    db.chats = [chat('j1', {
      agreements: [{
        status: 'proposed',
        contractorAmount: 80000,
        approvals: [],
      }],
    })];
    db.participants = [{ jobChatId: 'j1', userId: gc, role: 'provider', leftAt: null }];
    db.contractors = [{ userId: gc, verified: true, bankAccounts: [] }];
    db.chats[0].agreements[0].approvals = [{ userId: homeowner }, { userId: gc }];
    db.chats[0].agreements[0].status = 'proposed';

    await service.forContractorHome(gc);
    expect(ws.sendNotification).not.toHaveBeenCalled();
    expect(db.cards.every((card) => !card.pushSent)).toBe(true);
  });

  it('does not ask a fully funded project to fund the next stage', async () => {
    db.projects = [project('full', {
      paymentModel: 'pay_in_full',
      budget: 300000,
      payments: [{ amount: 300000, status: 'completed' }],
      stages: [
        stage('s1', 1, 'completed', { name: 'Prep', depositDue: 100000 }),
        stage('s2', 2, 'not_started', { name: 'Tiling', depositDue: 100000 }),
      ],
    })];

    const result = await service.forContractorHome(gc);
    const text = `${result.jobs[0].card?.body || ''} ${result.jobs[0].status?.body || ''}`;
    expect(text).not.toMatch(/funds Stage 2/i);
  });

  it('asks for stage funding on a pay-by-stage job', async () => {
    db.projects = [project('stage', {
      paymentModel: 'pay_by_stage',
      payments: [{ amount: 100000, status: 'completed' }],
      stages: [
        stage('s1', 1, 'completed', { name: 'Prep', depositDue: 100000 }),
        stage('s2', 2, 'not_started', { name: 'Tiling', depositDue: 100000 }),
      ],
    })];

    const result = await service.forContractorHome(gc);
    expect(result.jobs[0].status?.body).toMatch(/funds Stage 2 before it starts/);
    expect(result.jobs[0].displayState).toBe('other_person');
  });

  it('always shows a paused job as paused, and keeps finished jobs for 48 hours', async () => {
    db.projects = [
      project('paused', { name: 'Paused job', status: 'paused' }),
      project('done', { name: 'Done job', status: 'completed', progress: 100, completedAt: new Date() }),
      project('old', { name: 'Old job', status: 'completed', progress: 100, completedAt: new Date(Date.now() - 72 * 60 * 60 * 1000) }),
    ];

    const result = await service.forContractorHome(gc);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0].displayState).toBe('paused');
    expect(result.jobs[0].status?.body).toBe('Job paused. Talk to BMH.');
    expect(result.finished.map((job) => job.title)).toEqual(['Done job']);
  });

  it('returns exact per-project money and hides missing money', async () => {
    const paid = project('paid', {
      budget: 130000,
      paymentModel: 'pay_in_full',
      stages: [stage('s1', 1, 'in_progress', {
        estimatedCost: 130000,
        materials: [{ payeeKind: 'artisan', status: 'paid', totalPrice: 15000 }],
      })],
    });
    db.projects = [paid];
    db.chats = [chat('j1')];
    db.participants = [{ jobChatId: 'j1', userId: gc, role: 'provider', leftAt: null }];

    const result = await service.forContractorHome(gc);
    const expected = projectMoney(paid);
    const projectCard = result.jobs.find((job) => job.projectId === 'paid' && job.type === 'project');
    const chatCard = result.jobs.find((job) => job.jobChatId === 'j1');
    expect(projectCard?.money).toEqual(expected);
    expect(chatCard?.money).toBeNull();
  });

  it('keeps query count from growing with every job', async () => {
    const load = async (count: number) => {
      db.projects = Array.from({ length: count }, (_, index) => project(`p${index}`, { name: `Job ${index}` }));
      queryCount = 0;
      await service.forContractorHome(gc);
      return queryCount;
    };
    const two = await load(2);
    const ten = await load(10);
    expect(ten).toBeLessThanOrEqual(two + 8);
    expect(ten).toBeLessThan(two * 3);
  });
});
