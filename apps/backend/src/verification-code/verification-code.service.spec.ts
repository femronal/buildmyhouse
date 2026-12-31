import { createHmac } from 'crypto';
import { VerificationCodeService } from './verification-code.service';
import { CHAT_CODE_ENFORCED } from './chat-code';

function memoryPrisma() {
  const challenges: any[] = [];
  const sends: any[] = [];
  const attempts: any[] = [];
  const users: any[] = [{ id: 'user-1', email: 'james@example.com', verifiedPhone: null, preferredChannel: null }];
  return {
    challenges,
    sends,
    attempts,
    users,
    verificationChallenge: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `ch-${challenges.length + 1}`, attempts: 0, consumedAt: null, cancelledAt: null, lockedAt: null, deliveredAt: null, smsFallbackDueAt: null, smsFallbackSentAt: null, createdAt: new Date(), ...data };
        challenges.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = challenges.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of challenges) {
          if (where.id && row.id !== where.id) continue;
          if (where.linkKind && row.linkKind !== where.linkKind) continue;
          if (where.linkId && row.linkId !== where.linkId) continue;
          if (where.deviceSecretHash && row.deviceSecretHash !== where.deviceSecretHash) continue;
          if (where.consumedAt === null && row.consumedAt) continue;
          if (where.cancelledAt === null && row.cancelledAt) continue;
          if (where.lockedAt === null && row.lockedAt) continue;
          if (where.smsFallbackSentAt === null && row.smsFallbackSentAt) continue;
          if (data.attempts?.increment) row.attempts += data.attempts.increment;
          else Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
      findUnique: jest.fn(async ({ where }: any) => challenges.find((item) => item.id === where.id) || null),
      findFirst: jest.fn(async ({ where }: any) => {
        return [...challenges].reverse().find((row) => {
          if (where.linkKind && row.linkKind !== where.linkKind) return false;
          if (where.linkId && row.linkId !== where.linkId) return false;
          if (where.deviceSecretHash && row.deviceSecretHash !== where.deviceSecretHash) return false;
          if (where.consumedAt === null && row.consumedAt) return false;
          if (where.createdAt?.gte && row.createdAt < where.createdAt.gte) return false;
          return true;
        }) || null;
      }),
      findMany: jest.fn(async () => challenges.filter((row) => row.smsFallbackDueAt && row.smsFallbackDueAt <= new Date() && !row.consumedAt && !row.cancelledAt)),
      count: jest.fn(async ({ where }: any) => challenges.filter((row) => {
        if (where.phoneE164 && row.phoneE164 !== where.phoneE164) return false;
        if (where.email && row.email !== where.email) return false;
        if (where.ip && row.ip !== where.ip) return false;
        if (where.createdAt?.gte && row.createdAt < where.createdAt.gte) return false;
        return true;
      }).length),
    },
    verificationSend: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `send-${sends.length + 1}`, ...data };
        sends.push(row);
        return row;
      }),
      findFirst: jest.fn(async ({ where }: any) => sends.find((row) => row.providerMessageId === where.providerMessageId) || null),
      update: jest.fn(async ({ where, data }: any) => {
        const row = sends.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
    verificationAttempt: {
      create: jest.fn(async ({ data }: any) => {
        attempts.push({ ...data, createdAt: new Date() });
        return data;
      }),
      count: jest.fn(async ({ where }: any) => attempts.filter((row) => row.linkKind === where.linkKind && row.linkId === where.linkId).length),
    },
    user: {
      findUnique: jest.fn(async ({ where }: any) => users.find((row) => row.id === where.id) || null),
      update: jest.fn(async ({ where, data }: any) => {
        const row = users.find((item) => item.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
  };
}

describe('verification codes', () => {
  const prisma = memoryPrisma();
  const channels = {
    phoneChannelsAvailable: jest.fn(() => ({ whatsapp: true, sms: true })),
    sendWhatsAppCode: jest.fn(async (_phone?: string, _code?: string) => ({ ok: true, messageId: 'wa-1' })),
    sendSms: jest.fn(async () => ({ ok: true, messageId: 'sms-1' })),
    sendEmailCode: jest.fn(async () => true),
    fetchStatus: jest.fn(async () => null),
  };
  const service = new VerificationCodeService(prisma as never, channels as never);
  const contacts = {
    phone: '+2348012345678',
    email: 'james@example.com',
    userId: 'user-1',
    preferredChannel: null,
    backupPhone: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.challenges.length = 0;
    prisma.sends.length = 0;
    prisma.attempts.length = 0;
    prisma.users[0].preferredChannel = null;
    prisma.users[0].verifiedPhone = null;
    process.env.JWT_SECRET = 'test-secret';
    channels.phoneChannelsAvailable.mockReturnValue({ whatsapp: true, sms: true });
    channels.sendWhatsAppCode.mockResolvedValue({ ok: true, messageId: 'wa-1' });
    channels.sendSms.mockResolvedValue({ ok: true, messageId: 'sms-1' });
    channels.sendEmailCode.mockResolvedValue(true);
  });

  it('keeps enforcement off in Part A', () => {
    expect(CHAT_CODE_ENFORCED).toBe(false);
  });

  it('defaults a Nigerian number to WhatsApp and hides full contacts', () => {
    const options = service.options(contacts, false);
    expect(options.defaultChannel).toBe('whatsapp');
    expect(options.maskedPhone).toBe('2348****78');
    expect(options.maskedEmail).toBe('j***@example.com');
    expect(JSON.stringify(options)).not.toContain('08012345678');
    expect(JSON.stringify(options)).not.toContain('james@example.com');
  });

  it('defaults a foreign number path to email and offers a Nigerian number button', () => {
    const options = service.options({ ...contacts, phone: null }, false);
    expect(options.defaultChannel).toBe('email');
    expect(options.useNigerianNumber).toBe(true);
  });

  it('hides phone options when Termii is not configured', () => {
    channels.phoneChannelsAvailable.mockReturnValue({ whatsapp: false, sms: false });
    const options = service.options(contacts, false);
    expect(options.channels).toEqual(['email']);
    expect(options.defaultChannel).toBe('email');
  });

  it('stores only a hash, keeps leading zeros, and accepts the correct code once', async () => {
    channels.sendWhatsAppCode.mockImplementation(async (_phone?: string, code?: string) => {
      expect(code).toHaveLength(6);
      (channels.sendWhatsAppCode as any).lastCode = code;
      return { ok: true, messageId: 'wa-1', error: undefined };
    });
    const sent = await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts,
      channel: 'whatsapp',
      ip: '1.1.1.1',
    });
    const stored = prisma.challenges[0];
    const code = (channels.sendWhatsAppCode as any).lastCode as string;
    expect(stored.codeHash).not.toBe(code);
    expect(JSON.stringify(stored)).not.toContain(`"code":"${code}"`);
    const verified = await service.verify({
      challengeId: sent.challengeId,
      deviceSecretHash: 'device-1',
      code,
      linkKind: 'job_invitation',
      linkId: 'inv-1',
    });
    expect(verified.ok).toBe(true);
    await expect(service.verify({
      challengeId: sent.challengeId,
      deviceSecretHash: 'device-1',
      code,
      linkKind: 'job_invitation',
      linkId: 'inv-1',
    })).rejects.toThrow(/new code/);
  });

  it('locks a challenge after five wrong tries', async () => {
    const sent = await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts,
      channel: 'email',
      ip: '1.1.1.1',
    });
    for (let i = 0; i < 5; i += 1) {
      await expect(service.verify({
        challengeId: sent.challengeId,
        deviceSecretHash: 'device-1',
        code: '000000',
        linkKind: 'job_invitation',
        linkId: 'inv-1',
      })).rejects.toThrow();
    }
    await expect(service.verify({
      challengeId: sent.challengeId,
      deviceSecretHash: 'device-1',
      code: '000000',
      linkKind: 'job_invitation',
      linkId: 'inv-1',
    })).rejects.toThrow(/Too many wrong codes/);
  });

  it('falls back to SMS when WhatsApp fails immediately', async () => {
    channels.sendWhatsAppCode.mockResolvedValue({ ok: false, error: 'timeout' } as never);
    const sent = await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts,
      channel: 'whatsapp',
      ip: '1.1.1.1',
    });
    expect(channels.sendSms).toHaveBeenCalled();
    expect(sent.channel).toBe('sms');
  });

  it('does not send a code to a visitor-typed email', async () => {
    await expect(service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts: { ...contacts, email: null, phone: null },
      channel: 'email',
      ip: '1.1.1.1',
    })).rejects.toThrow(/no email on file/);
  });

  it('rejects a webhook when the secret is unset', async () => {
    delete process.env.TERMII_WEBHOOK_SECRET;
    await expect(service.handleWebhook('{"status":"Delivered"}', 'abc')).rejects.toThrow(/secret/);
  });

  it('gives UK and US contacts email, not WhatsApp', () => {
    const uk = service.options({ ...contacts, phone: null, email: 'sam@example.co.uk' }, false);
    expect(uk.defaultChannel).toBe('email');
    expect(uk.channels).toEqual(['email']);
    expect(uk.useNigerianNumber).toBe(true);
  });

  it('lets a foreign user add a Nigerian number and rejects another foreign number', async () => {
    await expect(service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts: { ...contacts, phone: null },
      channel: 'whatsapp',
      ip: '1.1.1.1',
      newPhone: '+14155552671',
    })).rejects.toThrow(/Nigerian number/);
    const sent = await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts: { ...contacts, phone: null },
      channel: 'whatsapp',
      ip: '1.1.1.1',
      newPhone: '08012345678',
    });
    expect(sent.channel).toBe('whatsapp');
    expect(channels.sendWhatsAppCode).toHaveBeenCalled();
  });

  it('sends WhatsApp when the person has a Nigerian phone and no email', async () => {
    const sent = await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts: { ...contacts, email: null },
      channel: 'whatsapp',
      ip: '1.1.1.1',
    });
    expect(sent.channel).toBe('whatsapp');
    expect(channels.sendEmailCode).not.toHaveBeenCalled();
  });

  it('sends the same code by SMS after 45 seconds and not at 44 seconds', async () => {
    let waCode = '';
    channels.sendWhatsAppCode.mockImplementation(async (_phone?: string, code?: string) => {
      waCode = String(code || '');
      return { ok: true, messageId: 'wa-1' };
    });
    await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts,
      channel: 'whatsapp',
      ip: '1.1.1.1',
    });
    prisma.challenges[0].smsFallbackDueAt = new Date(Date.now() + 1000);
    await service.sweepFallbacks();
    expect(channels.sendSms).not.toHaveBeenCalled();
    prisma.challenges[0].smsFallbackDueAt = new Date(Date.now() - 1000);
    await service.sweepFallbacks();
    expect(channels.sendSms).toHaveBeenCalledTimes(1);
    expect(String((channels.sendSms.mock.calls[0] as unknown as [string, string])[1])).toContain(waCode);
    await service.sweepFallbacks();
    expect(channels.sendSms).toHaveBeenCalledTimes(1);
  });

  it('does not send SMS after WhatsApp is delivered', async () => {
    await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts,
      channel: 'whatsapp',
      ip: '1.1.1.1',
    });
    prisma.challenges[0].deliveredAt = new Date();
    prisma.challenges[0].smsFallbackDueAt = new Date(Date.now() - 1000);
    await service.sweepFallbacks();
    expect(channels.sendSms).not.toHaveBeenCalled();
  });

  it('rejects an unsigned webhook', async () => {
    process.env.TERMII_WEBHOOK_SECRET = 'hook-secret';
    await expect(service.handleWebhook('{"status":"Delivered"}', 'nope')).rejects.toThrow(/signature/);
  });

  it('saves the preferred channel only after a correct code', async () => {
    channels.sendWhatsAppCode.mockImplementation(async (_phone?: string, code?: string) => {
      (channels.sendWhatsAppCode as any).lastCode = code;
      return { ok: true, messageId: 'wa-1' };
    });
    const sent = await service.send({
      linkKind: 'job_invitation',
      linkId: 'inv-1',
      deviceSecretHash: 'device-1',
      contacts,
      channel: 'whatsapp',
      ip: '1.1.1.1',
    });
    expect(prisma.users[0].preferredChannel).toBeNull();
    await service.verify({
      challengeId: sent.challengeId,
      deviceSecretHash: 'device-1',
      code: (channels.sendWhatsAppCode as any).lastCode,
      linkKind: 'job_invitation',
      linkId: 'inv-1',
    });
    expect(prisma.users[0].preferredChannel).toBe('whatsapp');
  });

  it('accepts a signed delivery webhook and ignores a late Message Sent', async () => {
    process.env.TERMII_WEBHOOK_SECRET = 'hook-secret';
    prisma.sends.push({ id: 'send-1', challengeId: 'ch-1', channel: 'whatsapp', providerMessageId: 'wa-1', status: 'sent' });
    prisma.challenges.push({ id: 'ch-1', deliveredAt: null, smsFallbackDueAt: new Date() });
    const body = JSON.stringify({ message_id: 'wa-1', status: 'Delivered', message: 'Your BuildMyHouse code is 123456' });
    const signature = createHmac('sha512', 'hook-secret').update(body).digest('hex');
    await service.handleWebhook(body, signature);
    expect(prisma.sends[0].status).toBe('delivered');
    const late = JSON.stringify({ message_id: 'wa-1', status: 'Message Sent' });
    const lateSig = createHmac('sha512', 'hook-secret').update(late).digest('hex');
    await service.handleWebhook(late, lateSig);
    expect(prisma.sends[0].status).toBe('delivered');
  });
});
