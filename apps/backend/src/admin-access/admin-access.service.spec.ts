import { BadRequestException, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { AdminAccessService } from './admin-access.service';

const INVITEE = 'invitee@example.test';
const OLD_TOKEN = 'old-invite-token';

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

type InviteRow = {
  id: string;
  accessProfileId: string;
  email: string;
  tokenHash: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  createdByUserId?: string;
};

function build(options?: {
  nodeEnv?: string;
  env?: Record<string, string | undefined>;
  profile?: { id: string; userId: string; status: string } | null;
  user?: { id: string; email?: string | null; fullName?: string | null; role?: string } | null;
  invitations?: InviteRow[];
}) {
  const invitations = options?.invitations ?? [];
  const email = { send: jest.fn(async () => true) };
  const audit = {
    log: jest.fn(async () => ({ id: 'audit-1' })),
    list: jest.fn(async () => []),
  };
  const permissions = { getEffectivePermissions: jest.fn(async () => ({ permissions: [] })) };
  const profile = options && 'profile' in options ? options.profile ?? null : null;
  const user = options && 'user' in options ? options.user ?? null : null;

  const prisma = {
    user: {
      findMany: jest.fn(async () => []),
      findUnique: jest.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        if (!user) return null;
        if (where.id && where.id !== user.id) return null;
        if (where.email && where.email !== user.email) return null;
        return user;
      }),
      update: jest.fn(async () => user),
    },
    adminAccessProfile: {
      findUnique: jest.fn(async ({ where }: { where: { userId?: string; id?: string } }) => {
        if (!profile) return null;
        if (where.userId && where.userId !== profile.userId) return null;
        if (where.id && where.id !== profile.id) return null;
        return profile;
      }),
      update: jest.fn(),
    },
    adminInvitation: {
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { accessProfileId: string; acceptedAt: null };
          data: { expiresAt: Date };
        }) => {
          let count = 0;
          for (const row of invitations) {
            if (row.accessProfileId === where.accessProfileId && row.acceptedAt == null) {
              row.expiresAt = data.expiresAt;
              count += 1;
            }
          }
          return { count };
        },
      ),
      create: jest.fn(async ({ data }: { data: Omit<InviteRow, 'id' | 'acceptedAt'> }) => {
        const row: InviteRow = {
          id: `inv-${invitations.length + 1}`,
          acceptedAt: null,
          ...data,
        };
        invitations.push(row);
        return row;
      }),
      findUnique: jest.fn(async ({ where }: { where: { tokenHash: string } }) => {
        const row = invitations.find((item) => item.tokenHash === where.tokenHash);
        if (!row) return null;
        return {
          ...row,
          accessProfile: {
            id: profile?.id,
            userId: profile?.userId,
            status: profile?.status,
            user: {
              id: user?.id,
              email: user?.email,
              fullName: user?.fullName,
            },
          },
        };
      }),
      update: jest.fn(async () => ({})),
    },
    $transaction: jest.fn(async (ops: unknown) => ops),
  };

  const service = new AdminAccessService(
    prisma as any,
    email as any,
    {
      get: (key: string) =>
        key === 'NODE_ENV' ? options?.nodeEnv ?? 'production' : options?.env?.[key],
    } as any,
    permissions as any,
    audit as any,
    { bumpAccessVersion: jest.fn() } as any,
  );

  return { service, prisma, email, audit, invitations };
}

function sentMail(email: { send: jest.Mock }) {
  expect(email.send).toHaveBeenCalled();
  return email.send.mock.calls.map((call) => call[0] as { html: string; text: string; to: string; subject: string });
}

function expectProductionInvite(html: string, text: string) {
  const link = 'https://admin.buildmyhouse.app/accept-invite?token=';
  expect(html).toContain(link);
  expect(text).toContain(link);
  expect(html).not.toContain('localhost');
  expect(text).not.toContain('localhost');
  expect(html).not.toContain('127.0.0.1');
  expect(html).not.toMatch(/href="null/);
  expect(text).not.toMatch(/https?:\/\/null/);
  expect(text).not.toMatch(/\bnull\/accept-invite/);
  expect(html).not.toContain('undefined/accept-invite');
}

describe('AdminAccessService invitation links', () => {
  it('emails a production accept link when the admin URL env is missing', async () => {
    const future = new Date(Date.now() + 60_000);
    const old = {
      id: 'old-1',
      accessProfileId: 'profile-1',
      email: INVITEE,
      tokenHash: hashToken(OLD_TOKEN),
      expiresAt: future,
      acceptedAt: null,
    };
    const { service, email, invitations } = build({ invitations: [old] });

    await (service as any).createAndSendInvitation({
      accessProfileId: 'profile-1',
      email: INVITEE,
      actorUserId: 'actor-1',
      fullName: 'Invitee Example',
    });

    const [mail] = sentMail(email);
    expect(mail.to).toBe(INVITEE);
    expect(mail.subject).toBe('You are invited to the BuildMyHouse admin dashboard');
    expectProductionInvite(mail.html, mail.text);
    expect(old.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(invitations).toHaveLength(2);
    expect(invitations[1].tokenHash).not.toBe(old.tokenHash);
  });

  it('ignores an admin URL set to the string null', async () => {
    const { service, email } = build({ env: { ADMIN_DASHBOARD_URL: 'null' } });

    await (service as any).createAndSendInvitation({
      accessProfileId: 'profile-1',
      email: INVITEE,
      actorUserId: 'actor-1',
      fullName: 'Invitee Example',
    });

    const [mail] = sentMail(email);
    expectProductionInvite(mail.html, mail.text);
  });

  it('strips a trailing slash from the configured admin URL', async () => {
    const { service, email } = build({
      env: { ADMIN_DASHBOARD_URL: 'https://admin.example.test/' },
    });

    await (service as any).createAndSendInvitation({
      accessProfileId: 'profile-1',
      email: INVITEE,
      actorUserId: 'actor-1',
      fullName: 'Invitee Example',
    });

    const [mail] = sentMail(email);
    expect(mail.html).toContain('https://admin.example.test/accept-invite?token=');
    expect(mail.text).toContain('https://admin.example.test/accept-invite?token=');
    expect(mail.html).not.toContain('https://admin.example.test//');
    expect(mail.text).not.toContain('https://admin.example.test//');
  });
});

describe('AdminAccessService resendInvitation', () => {
  const profile = { id: 'profile-1', userId: 'user-1', status: 'invited' };
  const user = {
    id: 'user-1',
    email: INVITEE,
    fullName: 'Invitee Example',
    role: 'admin',
  };

  it('expires the unused token, sends a new production link, and audits the resend', async () => {
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const acceptedExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const old = {
      id: 'old-1',
      accessProfileId: profile.id,
      email: INVITEE,
      tokenHash: hashToken(OLD_TOKEN),
      expiresAt: new Date(future),
      acceptedAt: null as Date | null,
    };
    const accepted = {
      id: 'accepted-1',
      accessProfileId: profile.id,
      email: INVITEE,
      tokenHash: hashToken('already-accepted-token'),
      expiresAt: acceptedExpiry,
      acceptedAt: new Date('2026-01-01T00:00:00Z'),
    };
    const { service, prisma, email, audit, invitations } = build({
      profile,
      user,
      invitations: [old, accepted],
    });

    const before = Date.now();
    const account = await service.resendInvitation('actor-1', 'user-1');

    expect(old.expiresAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(old.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(accepted.expiresAt).toBe(acceptedExpiry);
    expect(invitations).toHaveLength(3);
    expect(email.send).toHaveBeenCalledTimes(1);
    const [mail] = sentMail(email);
    expectProductionInvite(mail.html, mail.text);
    const token = String(mail.text).match(/token=([^\s]+)/)?.[1];
    expect(token).toBeTruthy();
    expect(token).not.toBe(OLD_TOKEN);
    expect(invitations[2].tokenHash).toBe(hashToken(token!));
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'actor-1',
        targetUserId: 'user-1',
        action: 'access.invite.resend',
        summary: `Sent a new admin invitation to ${INVITEE}`,
      }),
    );
    expect(prisma.adminAccessProfile.update).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(account.identity.email).toBe(INVITEE);
    expect(account.accessProfile).toBeUndefined();

    await expect(service.acceptInvitation(OLD_TOKEN, 'a-new-password')).rejects.toThrow(
      'Invitation is invalid or expired',
    );
  });

  it.each(['active', 'revoked'])(
    'rejects a resend when the account is %s and does not send email',
    async (status) => {
      const { service, email, audit } = build({
        profile: { ...profile, status },
        user,
      });

      await expect(service.resendInvitation('actor-1', 'user-1')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      await expect(service.resendInvitation('actor-1', 'user-1')).rejects.toThrow(
        'Only a pending invitation can be resent.',
      );
      expect(email.send).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    },
  );

  it('rejects a resend when the access profile is missing', async () => {
    const { service, email } = build({ profile: null, user });

    await expect(service.resendInvitation('actor-1', 'missing-user')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(email.send).not.toHaveBeenCalled();
  });
});
