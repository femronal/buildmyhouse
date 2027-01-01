import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MessagingChannelsService } from '../messaging-channels/messaging-channels.service';
import {
  CHAT_CODE_ENFORCED,
  CODE_LENGTH,
  CODE_TTL_MS,
  DEVICE_CODE_TTL_MS,
  MAX_WRONG_PER_CHALLENGE,
  MAX_WRONG_PER_LINK_DAY,
  RESEND_COOLDOWN_MS,
  SMS_FALLBACK_MS,
  envInt,
  phoneCodesDisabled,
} from './chat-code';
import { isNigerianMobile, maskEmail, maskPhone, realEmail, toE164 } from './phone';

export type LinkKind = 'job_invitation' | 'job_sign_in' | 'project_invite' | 'project_access' | 'start' | 'profile_phone' | 'backup_phone' | 'reminder';
export type CodeChannel = 'whatsapp' | 'sms' | 'email';

export type ContactSnapshot = {
  phone: string | null;
  email: string | null;
  userId: string | null;
  preferredChannel: string | null;
  backupPhone: string | null;
};

export type OptionsResult = {
  enforced: boolean;
  defaultChannel: CodeChannel | null;
  channels: CodeChannel[];
  maskedPhone: string | null;
  maskedEmail: string | null;
  useNigerianNumber: boolean;
  needsPhone: boolean;
  alreadyVerified: boolean;
};

@Injectable()
export class VerificationCodeService {
  private readonly logger = new Logger(VerificationCodeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: MessagingChannelsService,
  ) {}

  enforced(): boolean {
    return CHAT_CODE_ENFORCED;
  }

  options(contacts: ContactSnapshot, deviceVerified: boolean): OptionsResult {
    const phone = contacts.phone && isNigerianMobile(contacts.phone) ? toE164(contacts.phone) : null;
    const email = realEmail(contacts.email);
    const available = this.channels.phoneChannelsAvailable();
    const channels: CodeChannel[] = [];
    if (phone && available.whatsapp && !phoneCodesDisabled()) channels.push('whatsapp');
    if (phone && available.sms && !phoneCodesDisabled()) channels.push('sms');
    if (email) channels.push('email');
    const preferred = contacts.preferredChannel as CodeChannel | null;
    let defaultChannel: CodeChannel | null = null;
    if (preferred && channels.includes(preferred)) defaultChannel = preferred;
    else if (phone && channels.includes('whatsapp')) defaultChannel = 'whatsapp';
    else if (email && channels.includes('email')) defaultChannel = 'email';
    else if (channels.includes('sms')) defaultChannel = 'sms';
    else if (channels[0]) defaultChannel = channels[0];
    return {
      enforced: CHAT_CODE_ENFORCED,
      defaultChannel,
      channels,
      maskedPhone: maskPhone(phone),
      maskedEmail: maskEmail(email),
      useNigerianNumber: Boolean(!phone && (available.whatsapp || available.sms)),
      needsPhone: !phone && !email,
      alreadyVerified: deviceVerified,
    };
  }

  async send(input: {
    linkKind: LinkKind;
    linkId: string;
    deviceSecretHash: string;
    contacts: ContactSnapshot;
    channel: CodeChannel;
    ip: string | null;
    newPhone?: string | null;
    purpose?: string;
    source?: 'person' | 'admin';
    adminId?: string | null;
  }) {
    const purpose = input.purpose || 'sign_in';
    await this.assertLinkNotLocked(input.linkKind, input.linkId);
    const phoneOnFile = input.contacts.phone && isNigerianMobile(input.contacts.phone) ? toE164(input.contacts.phone) : null;
    const email = realEmail(input.contacts.email);
    let destinationPhone = phoneOnFile;
    let destinationEmail = email;
    let channel = input.channel;

    if (input.newPhone) {
      const added = toE164(input.newPhone);
      if (!added || !isNigerianMobile(added)) throw new BadRequestException('Use a Nigerian number that starts with 07, 08 or 09.');
      destinationPhone = added;
      if (channel === 'email') channel = 'whatsapp';
    }

    if (channel === 'email') {
      if (!destinationEmail) throw new BadRequestException('This chat has no email on file.');
    } else {
      if (!destinationPhone) throw new BadRequestException('This chat has no Nigerian number on file.');
      const available = this.channels.phoneChannelsAvailable();
      if (channel === 'whatsapp' && !available.whatsapp) channel = available.sms ? 'sms' : 'email';
      if (channel === 'sms' && !available.sms) channel = available.whatsapp ? 'whatsapp' : 'email';
      if (channel === 'email' && !destinationEmail) throw new BadRequestException('Phone codes are not available right now. Ask BuildMyHouse for help.');
    }

    const recent = await this.prisma.verificationChallenge.findFirst({
      where: {
        linkKind: input.linkKind,
        linkId: input.linkId,
        deviceSecretHash: input.deviceSecretHash,
        createdAt: { gte: new Date(Date.now() - RESEND_COOLDOWN_MS) },
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recent && recent.channel === channel && !(channel === 'sms' && recent.channel === 'whatsapp')) {
      const wait = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - recent.createdAt.getTime())) / 1000));
      throw new BadRequestException(`Send a new code in ${wait} seconds`);
    }

    await this.assertHourlyLimits(destinationPhone, destinationEmail, input.ip);

    await this.prisma.verificationChallenge.updateMany({
      where: { linkKind: input.linkKind, linkId: input.linkId, deviceSecretHash: input.deviceSecretHash, consumedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });

    const code = String(randomInt(0, 1_000_000)).padStart(CODE_LENGTH, '0');
    const challenge = await this.prisma.verificationChallenge.create({
      data: {
        linkKind: input.linkKind,
        linkId: input.linkId,
        userId: input.contacts.userId,
        deviceSecretHash: input.deviceSecretHash,
        purpose,
        channel,
        phoneE164: destinationPhone,
        email: destinationEmail,
        pendingPhone: input.newPhone ? destinationPhone : null,
        codeHash: 'pending',
        codeCipher: 'pending',
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
        ip: input.ip,
      },
    });
    const codeHash = this.hashCode(challenge.id, code);
    await this.prisma.verificationChallenge.update({
      where: { id: challenge.id },
      data: { codeHash, codeCipher: this.encryptCode(code) },
    });

    const sent = await this.deliver(challenge.id, channel, destinationPhone, destinationEmail, code, input.source || 'person', input.adminId || null);
    if (!sent.ok && channel === 'whatsapp') {
      const fallback = await this.fallbackSms(challenge.id, true);
      if (!fallback.ok && destinationEmail) {
        await this.deliver(challenge.id, 'email', destinationPhone, destinationEmail, code, 'fallback');
        await this.prisma.verificationChallenge.update({ where: { id: challenge.id }, data: { channel: 'email', smsFallbackDueAt: null } });
        return this.sendResult(challenge.id, 'email', destinationPhone, destinationEmail);
      }
      if (fallback.ok) return this.sendResult(challenge.id, 'sms', destinationPhone, destinationEmail);
    }
    if (!sent.ok && channel !== 'email' && destinationEmail) {
      await this.deliver(challenge.id, 'email', destinationPhone, destinationEmail, code, 'fallback');
      await this.prisma.verificationChallenge.update({ where: { id: challenge.id }, data: { channel: 'email' } });
      return this.sendResult(challenge.id, 'email', destinationPhone, destinationEmail);
    }
    if (!sent.ok) throw new BadRequestException('The code was not sent. Try again.');
    return this.sendResult(challenge.id, channel, destinationPhone, destinationEmail);
  }

  async status(challengeId: string, deviceSecretHash: string) {
    const challenge = await this.loadChallenge(challengeId, deviceSecretHash);
    if (!challenge.consumedAt && !challenge.cancelledAt && challenge.channel === 'whatsapp' && challenge.smsFallbackDueAt && challenge.smsFallbackDueAt <= new Date()) {
      await this.fallbackSms(challenge.id, false);
    }
    const fresh = await this.prisma.verificationChallenge.findUnique({ where: { id: challenge.id } });
    return {
      challengeId: challenge.id,
      channel: fresh?.channel || challenge.channel,
      delivered: Boolean(fresh?.deliveredAt),
      smsFallback: Boolean(fresh?.smsFallbackSentAt),
      expired: (fresh?.expiresAt || challenge.expiresAt) < new Date(),
    };
  }

  async verify(input: { challengeId: string; deviceSecretHash: string; code: string; linkKind: LinkKind; linkId: string }) {
    await this.assertLinkNotLocked(input.linkKind, input.linkId);
    const challenge = await this.loadChallenge(input.challengeId, input.deviceSecretHash);
    if (challenge.linkKind !== input.linkKind || challenge.linkId !== input.linkId) {
      throw new ForbiddenException('This code is not for this chat.');
    }
    if (challenge.cancelledAt || challenge.consumedAt) throw new BadRequestException('Ask for a new code.');
    if (challenge.expiresAt < new Date()) throw new BadRequestException('This code has expired. Send a new code.');
    if (challenge.lockedAt) throw new ForbiddenException('Too many wrong codes. Ask for a new one.');

    const bumped = await this.prisma.verificationChallenge.updateMany({
      where: { id: challenge.id, lockedAt: null, consumedAt: null, cancelledAt: null },
      data: { attempts: { increment: 1 } },
    });
    if (bumped.count !== 1) throw new ForbiddenException('Too many wrong codes. Ask for a new one.');
    const current = await this.prisma.verificationChallenge.findUnique({ where: { id: challenge.id } });
    if (!current) throw new NotFoundException('Ask for a new code.');
    if (current.attempts > MAX_WRONG_PER_CHALLENGE) {
      await this.prisma.verificationChallenge.update({ where: { id: current.id }, data: { lockedAt: new Date() } });
      throw new ForbiddenException('Too many wrong codes. Ask for a new one.');
    }

    const expected = Buffer.from(current.codeHash);
    const incoming = Buffer.from(this.hashCode(current.id, String(input.code || '').trim()));
    const match = expected.length === incoming.length && timingSafeEqual(expected, incoming);
    if (!match) {
      await this.prisma.verificationAttempt.create({
        data: { linkKind: input.linkKind, linkId: input.linkId, challengeId: current.id },
      });
      if (current.attempts >= MAX_WRONG_PER_CHALLENGE) {
        await this.prisma.verificationChallenge.update({ where: { id: current.id }, data: { lockedAt: new Date() } });
      }
      const left = Math.max(0, MAX_WRONG_PER_CHALLENGE - current.attempts);
      throw new BadRequestException(left === 1 ? 'That code is not right. You have 1 try left.' : `That code is not right. You have ${left} tries left.`);
    }

    const taken = await this.prisma.verificationChallenge.updateMany({
      where: { id: current.id, consumedAt: null, cancelledAt: null },
      data: { consumedAt: new Date(), smsFallbackDueAt: null },
    });
    if (taken.count !== 1) throw new BadRequestException('Ask for a new code.');

    if (current.userId && current.channel === 'email') {
      await this.prisma.user.update({ where: { id: current.userId }, data: { preferredChannel: current.channel } }).catch(() => undefined);
    }
    if (current.userId && (current.channel === 'whatsapp' || current.channel === 'sms') && current.phoneE164) {
      const user = await this.prisma.user.findUnique({ where: { id: current.userId } });
      if (user) {
        const data: Record<string, unknown> = { preferredChannel: current.channel };
        if (current.pendingPhone) {
          if (current.purpose === 'backup_phone') {
            data.backupNigerianPhone = current.pendingPhone;
            data.backupNigerianPhoneVerifiedAt = new Date();
          } else {
            data.verifiedPhone = current.pendingPhone;
            data.phoneVerifiedAt = new Date();
            data.phone = current.pendingPhone;
          }
        } else if (!user.verifiedPhone) {
          data.verifiedPhone = current.phoneE164;
          data.phoneVerifiedAt = new Date();
        }
        await this.prisma.user.update({ where: { id: current.userId }, data });
      }
    }

    return {
      ok: true,
      channel: current.channel as CodeChannel,
      phoneE164: current.phoneE164,
      email: current.email,
      userId: current.userId,
      pendingPhone: current.pendingPhone,
      deviceExpiresAt: new Date(Date.now() + DEVICE_CODE_TTL_MS),
    };
  }

  async handleWebhook(rawBody: string, signature: string | undefined) {
    const secret = String(process.env.TERMII_WEBHOOK_SECRET || '').trim();
    if (!secret) throw new ForbiddenException('Webhook secret is not set.');
    if (!this.validSignature(rawBody, signature, secret)) throw new ForbiddenException('Invalid signature.');
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      throw new BadRequestException('Invalid payload.');
    }
    delete payload.message;
    const messageId = String(payload.message_id || payload.id || '');
    const status = String(payload.status || '');
    if (!messageId) return { ok: true };
    const send = await this.prisma.verificationSend.findFirst({ where: { providerMessageId: messageId } });
    if (!send) {
      if (this.prisma.chatReminderSend?.findFirst) {
        const reminderSend = await this.prisma.chatReminderSend.findFirst({ where: { providerMessageId: messageId } });
        if (reminderSend) {
          const deliveredReminder = /delivered/i.test(status);
          const failedReminder = /fail|reject|expired|dnd/i.test(status);
          if (deliveredReminder) {
            await this.prisma.chatReminderSend.update({ where: { id: reminderSend.id }, data: { status: 'delivered', fallbackDueAt: null } });
          } else if (failedReminder && reminderSend.status !== 'delivered' && reminderSend.channel === 'whatsapp') {
            await this.prisma.chatReminderSend.update({ where: { id: reminderSend.id }, data: { status: 'failed', fallbackDueAt: new Date() } });
          } else if (reminderSend.status !== 'delivered') {
            await this.prisma.chatReminderSend.update({ where: { id: reminderSend.id }, data: { status: status || reminderSend.status } });
          }
        }
      }
      return { ok: true };
    }
    const delivered = /delivered/i.test(status);
    const failed = /fail|reject|expired|dnd/i.test(status);
    if (delivered) {
      await this.prisma.verificationSend.update({ where: { id: send.id }, data: { status: 'delivered', deliveredAt: new Date() } });
      await this.prisma.verificationChallenge.update({
        where: { id: send.challengeId },
        data: { deliveredAt: new Date(), smsFallbackDueAt: null },
      });
    } else if (failed && send.status !== 'delivered') {
      await this.prisma.verificationSend.update({ where: { id: send.id }, data: { status: 'failed' } });
      if (send.channel === 'whatsapp') await this.fallbackSms(send.challengeId, true);
    } else if (send.status !== 'delivered') {
      await this.prisma.verificationSend.update({ where: { id: send.id }, data: { status: status || send.status } });
    }
    return { ok: true };
  }

  async sweepFallbacks() {
    const due = await this.prisma.verificationChallenge.findMany({
      where: {
        channel: 'whatsapp',
        consumedAt: null,
        cancelledAt: null,
        smsFallbackSentAt: null,
        smsFallbackDueAt: { lte: new Date() },
        expiresAt: { gt: new Date() },
      },
      take: 50,
    });
    for (const row of due) {
      if (row.providerMessageId) {
        const status = await this.channels.fetchStatus(row.providerMessageId);
        if (status && /delivered/i.test(status)) {
          await this.prisma.verificationChallenge.update({
            where: { id: row.id },
            data: { deliveredAt: new Date(), smsFallbackDueAt: null },
          });
          continue;
        }
      }
      await this.fallbackSms(row.id, false);
    }
  }

  async cancelOutstanding(where: { userId?: string | null; linkKind?: string; linkIds?: string[] }) {
    const filters: Array<Record<string, unknown>> = [];
    if (where.userId) filters.push({ userId: where.userId });
    if (where.linkKind && where.linkIds?.length) filters.push({ linkKind: where.linkKind, linkId: { in: where.linkIds } });
    if (!filters.length) return;
    await this.prisma.verificationChallenge.updateMany({
      where: { OR: filters, consumedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });
  }

  hashCode(challengeId: string, code: string): string {
    return createHmac('sha256', this.secret()).update(`${challengeId}:${code}`).digest('hex');
  }

  private secret(): string {
    const dedicated = String(process.env.VERIFICATION_CODE_SECRET || '').trim();
    if (dedicated) return dedicated;
    const jwt = String(process.env.JWT_SECRET || '').trim();
    if (!jwt) throw new Error('JWT_SECRET is required to hash verification codes.');
    return createHmac('sha256', jwt).update('buildmyhouse-verification-code').digest('hex');
  }

  private async deliver(challengeId: string, channel: CodeChannel, phone: string | null, email: string | null, code: string, source: 'person' | 'admin' | 'fallback' = 'person', adminId: string | null = null) {
    let result: { ok: boolean; messageId?: string; error?: string } = { ok: false };
    if (channel === 'whatsapp' && phone) result = await this.channels.sendWhatsAppCode(phone, code);
    else if (channel === 'sms' && phone) {
      result = await this.channels.sendSms(phone, `Your BuildMyHouse code is ${code}. It expires in 10 minutes. Don't share it.`);
    } else if (channel === 'email' && email) {
      result = { ok: await this.channels.sendEmailCode(email, code) };
    }
    await this.prisma.verificationSend.create({
      data: {
        challengeId,
        channel,
        providerMessageId: result.messageId || null,
        status: result.ok ? 'sent' : 'failed',
        error: result.ok ? null : String(result.error || 'send_failed').replace(/\d{6}/g, '******').slice(0, 180),
        source,
        adminId,
      },
    });
    if (result.ok) {
      await this.prisma.verificationChallenge.update({
        where: { id: challengeId },
        data: {
          channel,
          providerMessageId: result.messageId || null,
          smsFallbackDueAt: channel === 'whatsapp' ? new Date(Date.now() + SMS_FALLBACK_MS) : null,
        },
      });
    }
    return result;
  }

  private async fallbackSms(challengeId: string, immediate: boolean) {
    const challenge = await this.prisma.verificationChallenge.findUnique({ where: { id: challengeId } });
    if (!challenge || challenge.consumedAt || challenge.cancelledAt || challenge.expiresAt < new Date()) return { ok: false };
    if (challenge.channel === 'email' || challenge.smsFallbackSentAt) return { ok: false };
    if (!immediate && challenge.smsFallbackDueAt && challenge.smsFallbackDueAt > new Date()) return { ok: false };
    if (challenge.deliveredAt) return { ok: false };
    const claimed = await this.prisma.verificationChallenge.updateMany({
      where: { id: challengeId, smsFallbackSentAt: null, consumedAt: null, cancelledAt: null },
      data: { smsFallbackSentAt: new Date(), channel: 'sms', smsFallbackDueAt: null },
    });
    if (claimed.count !== 1) return { ok: false };
    if (!challenge.phoneE164) return { ok: false };
    const code = this.decryptCode(challenge.codeCipher);
    if (!code) return { ok: false };
    return this.deliver(challengeId, 'sms', challenge.phoneE164, challenge.email, code, 'fallback');
  }

  private encryptCode(code: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.cipherKey(), iv);
    const encrypted = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  private decryptCode(payload?: string | null): string | null {
    if (!payload || payload === 'pending') return null;
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return null;
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.cipherKey(), Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  private cipherKey(): Buffer {
    return createHmac('sha256', this.secret()).update('buildmyhouse-verification-cipher').digest();
  }

  private sendResult(challengeId: string, channel: CodeChannel, phone: string | null, email: string | null) {
    return {
      challengeId,
      channel,
      maskedPhone: maskPhone(phone),
      maskedEmail: maskEmail(email),
      expiresInSeconds: CODE_TTL_MS / 1000,
    };
  }

  private async loadChallenge(challengeId: string, deviceSecretHash: string) {
    const challenge = await this.prisma.verificationChallenge.findUnique({ where: { id: challengeId } });
    if (!challenge || challenge.deviceSecretHash !== deviceSecretHash) throw new NotFoundException('Ask for a new code.');
    return challenge;
  }

  private async assertHourlyLimits(phone: string | null, email: string | null, ip: string | null) {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const phoneLimit = envInt('VERIFICATION_HOURLY_PHONE_LIMIT', 5);
    const emailLimit = envInt('VERIFICATION_HOURLY_EMAIL_LIMIT', 5);
    const ipLimit = envInt('VERIFICATION_HOURLY_IP_LIMIT', 20);
    if (phone) {
      const count = await this.prisma.verificationChallenge.count({ where: { phoneE164: phone, createdAt: { gte: since } } });
      if (count >= phoneLimit) throw new BadRequestException('Too many codes. Wait and try again.');
    }
    if (email) {
      const count = await this.prisma.verificationChallenge.count({ where: { email, createdAt: { gte: since } } });
      if (count >= emailLimit) throw new BadRequestException('Too many codes. Wait and try again.');
    }
    if (ip) {
      const count = await this.prisma.verificationChallenge.count({ where: { ip, createdAt: { gte: since } } });
      if (count >= ipLimit) throw new BadRequestException('Too many codes. Wait and try again.');
    }
  }

  private async assertLinkNotLocked(linkKind: string, linkId: string) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const wrong = await this.prisma.verificationAttempt.count({
      where: { linkKind, linkId, createdAt: { gte: since } },
    });
    if (wrong >= MAX_WRONG_PER_LINK_DAY) throw new ForbiddenException('This link is locked for today. Ask BuildMyHouse for a new link.');
  }

  private validSignature(rawBody: string, signature: string | undefined, secret: string): boolean {
    if (!signature) return false;
    const digest = createHmac('sha512', secret).update(rawBody).digest();
    const incoming = signature.trim();
    const candidates = [digest.toString('hex'), digest.toString('base64')];
    return candidates.some((candidate) => {
      const left = Buffer.from(candidate);
      const right = Buffer.from(incoming);
      return left.length === right.length && timingSafeEqual(left, right);
    });
  }
}
