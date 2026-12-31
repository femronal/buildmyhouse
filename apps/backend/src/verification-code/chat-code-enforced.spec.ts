import { JobChatService } from '../job-chat/job-chat.service';
import { CHAT_CODE_ENFORCED, deviceSessionStillOpen } from './chat-code';

describe('chat code enforcement', () => {
  it('is on for Part B', () => {
    expect(CHAT_CODE_ENFORCED).toBe(true);
  });

  it('rejects an old device session that never passed a code', () => {
    expect(deviceSessionStillOpen({ revokedAt: null, userId: 'u1', codeVerifiedAt: null, codeExpiresAt: null }, 'u1')).toBe(false);
    expect(deviceSessionStillOpen({
      revokedAt: null,
      userId: 'u1',
      codeVerifiedAt: new Date(),
      codeExpiresAt: new Date(Date.now() + 86400000),
    }, 'u1')).toBe(true);
  });

  it('does not issue a session from consumeSignIn before the code', async () => {
    const prisma: any = {
      jobSignInToken: { findUnique: jest.fn() },
    };
    const service = new JobChatService(prisma, { generateToken: jest.fn() } as never, { send: jest.fn() } as never, {} as never, {} as never);
    const token = 'a'.repeat(64);
    prisma.jobSignInToken.findUnique.mockResolvedValue({
      id: 'sign-1',
      tokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
      consumedAt: null,
      expiresAt: new Date(Date.now() + 60000),
      jobChatId: 'job-1',
      email: 'james@example.com',
    });
    await expect(service.consumeSignIn(token, 'b'.repeat(64))).resolves.toEqual({ needsVerification: true, signIn: true });
    expect(prisma.jobSignInToken.updateMany).toBeUndefined();
  });
});
