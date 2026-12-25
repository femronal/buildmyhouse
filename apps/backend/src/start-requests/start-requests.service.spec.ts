import { StartRequestsService } from './start-requests.service';

describe('start requests intake', () => {
  const prisma = {
    startRequest: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
  };
  const referrals = { referralIdForLead: jest.fn().mockResolvedValue(null) };
  const jobs = {
    createFromStart: jest.fn(),
    notifyStartStaff: jest.fn(),
    resumeStartChat: jest.fn(),
  };

  const service = new StartRequestsService(prisma as never, referrals as never, jobs as never);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue(null);
  });

  it('saves the email, opens one job chat, and emails staff once', async () => {
    prisma.startRequest.findUnique.mockResolvedValue(null);
    prisma.startRequest.create.mockResolvedValue({ id: 'req-1', reference: 'BMH-R-1001' });
    prisma.startRequest.update.mockResolvedValue({});
    jobs.createFromStart.mockResolvedValue({
      id: 'job-1',
      reference: 'JCABC123',
      token: 'session-token',
      needsVerification: false,
      inviteToken: 'invite',
    });
    jobs.notifyStartStaff.mockResolvedValue(true);

    const result = await service.create({
      path: 'repair',
      answersJson: JSON.stringify({
        ids: { type: 'plumbing', note: 'nothing' },
        labels: {
          type: 'Plumbing',
          urgency: 'Within a month',
          state: 'Abuja FCT',
          access: 'Family or caretaker',
          'visit-day': 'Tomorrow',
          'visit-time': 'Afternoon',
          note: 'nothing',
        },
      }),
      name: 'James',
      email: 'James@example.com',
      whatsapp: '+2348012345678',
      clientRequestId: 'client-1',
    });

    expect(prisma.startRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: 'james@example.com', clientRequestId: 'client-1' }),
      }),
    );
    expect(jobs.createFromStart).toHaveBeenCalledWith(
      expect.objectContaining({
        homeownerEmail: 'james@example.com',
        firstMessage:
          'Plumbing. Within a month. Abuja FCT. Access: Family or caretaker. Visit: Tomorrow, Afternoon.',
      }),
    );
    expect(jobs.notifyStartStaff).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ jobChatId: 'job-1', token: 'session-token', needsVerification: false });
  });

  it('does not create a second chat when the same request is retried', async () => {
    prisma.startRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      reference: 'BMH-R-1001',
      jobChatId: 'job-1',
      staffNotifiedAt: new Date(),
      name: 'James',
      path: 'repair',
    });
    jobs.resumeStartChat.mockResolvedValue({
      id: 'job-1',
      reference: 'JCABC123',
      token: null,
      needsVerification: false,
      inviteToken: null,
      alreadyOpen: true,
    });

    const result = await service.create({
      path: 'repair',
      answersJson: JSON.stringify({ labels: { type: 'Plumbing', state: 'Lagos' } }),
      name: 'James',
      email: 'james@example.com',
      whatsapp: '+2348012345678',
      clientRequestId: 'client-1',
    });

    expect(jobs.createFromStart).not.toHaveBeenCalled();
    expect(jobs.notifyStartStaff).not.toHaveBeenCalled();
    expect(result.jobChatId).toBe('job-1');
  });

  it('rejects an email that already belongs to a general contractor', async () => {
    prisma.user.findUnique.mockResolvedValue({ role: 'general_contractor' });

    await expect(
      service.create({
        path: 'repair',
        answersJson: JSON.stringify({ labels: { type: 'Plumbing', state: 'Lagos' } }),
        name: 'James',
        email: 'gc@example.com',
        whatsapp: '+2348012345678',
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CONTRACTOR_EMAIL' }),
    });
    expect(prisma.startRequest.create).not.toHaveBeenCalled();
    expect(jobs.createFromStart).not.toHaveBeenCalled();
  });
});
