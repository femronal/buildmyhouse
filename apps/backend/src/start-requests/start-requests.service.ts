import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStartRequestDto } from './dto/create-start-request.dto';
import { formatStartReference, randomStartSerial } from './start-request-reference';
import { ReferralsService } from '../referrals/referrals.service';
import { JobChatService } from '../job-chat/job-chat.service';
import {
  buildStartIntakeMessage,
  CONTRACTOR_EMAIL_CODE,
  CONTRACTOR_EMAIL_LINE,
  isValidStartEmail,
  startIntakeCategory,
  startIntakeCity,
  startIntakeState,
  startIntakeTitle,
  startIntakeUrgency,
  type StartAnswerLabels,
  type StartPathId,
} from './start-intake';
import { accountRoleFits } from '../job-chat/job-chat.policy';

@Injectable()
export class StartRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly referrals: ReferralsService,
    private readonly jobs: JobChatService,
  ) {}

  async create(dto: CreateStartRequestDto) {
    const answers = parseObject(dto.answersJson, 'answersJson');
    const utm = dto.utmJson ? parseObject(dto.utmJson, 'utmJson') : undefined;
    const email = dto.email.trim().toLowerCase();
    if (!isValidStartEmail(email)) throw new BadRequestException('Enter a valid email address.');
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { role: true } });
    if (existing && !accountRoleFits('homeowner', existing.role)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: CONTRACTOR_EMAIL_CODE,
        message: CONTRACTOR_EMAIL_LINE,
      });
    }

    if (dto.clientRequestId) {
      const prior = await this.prisma.startRequest.findUnique({ where: { clientRequestId: dto.clientRequestId } });
      if (prior?.jobChatId) {
        const resumed = await this.jobs.resumeStartChat(prior.jobChatId);
        if (!prior.staffNotifiedAt) {
          const notified = await this.jobs.notifyStartStaff(
            { id: prior.jobChatId, title: startIntakeTitle(prior.path as StartPathId, labelsFromAnswers(answers)), city: startIntakeCity(labelsFromAnswers(answers)), state: startIntakeState(labelsFromAnswers(answers)) },
            prior.name,
          );
          if (notified) {
            await this.prisma.startRequest.update({ where: { id: prior.id }, data: { staffNotifiedAt: new Date() } });
          }
        }
        return { id: prior.id, reference: prior.reference, ...resumed, jobChatId: resumed.id };
      }
    }

    const referrerId = await this.referrals.referralIdForLead(dto.referralCode, dto.referralSource, dto.anonymousId);
    const labels = labelsFromAnswers(answers);
    const note = typeof labels.note === 'string' ? labels.note : noteFromIds(answers);
    const path = dto.path as StartPathId;

    let row: { id: string; reference: string } | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reference = formatStartReference(dto.path, randomStartSerial());
      try {
        row = await this.prisma.startRequest.create({
          data: {
            reference,
            path: dto.path,
            answers: answers as Prisma.InputJsonValue,
            name: dto.name.trim(),
            email,
            whatsapp: dto.whatsapp.trim(),
            source: dto.source?.trim() || null,
            referrer: dto.referrer?.trim() || null,
            referrerId,
            utm: utm ? (utm as Prisma.InputJsonValue) : undefined,
            clientRequestId: dto.clientRequestId?.trim() || null,
          },
        });
        break;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          if (dto.clientRequestId) {
            const prior = await this.prisma.startRequest.findUnique({ where: { clientRequestId: dto.clientRequestId } });
            if (prior?.jobChatId) {
              const resumed = await this.jobs.resumeStartChat(prior.jobChatId);
              return { id: prior.id, reference: prior.reference, ...resumed, jobChatId: resumed.id };
            }
          }
          continue;
        }
        throw error;
      }
    }

    if (!row) throw new BadRequestException('Could not save this request. Try again.');

    const chat = await this.jobs.createFromStart({
      title: startIntakeTitle(path, labels),
      serviceCategory: startIntakeCategory(path, labels),
      state: startIntakeState(labels),
      city: startIntakeCity(labels),
      urgency: startIntakeUrgency(path, labels),
      homeownerName: dto.name.trim(),
      homeownerEmail: email,
      homeownerPhone: dto.whatsapp.trim(),
      firstMessage: buildStartIntakeMessage(path, labels, note),
      adminNote: row.reference,
    });

    await this.prisma.startRequest.update({
      where: { id: row.id },
      data: { jobChatId: chat.id },
    });

    const notified = await this.jobs.notifyStartStaff(
      { id: chat.id, title: startIntakeTitle(path, labels), city: startIntakeCity(labels), state: startIntakeState(labels) },
      dto.name.trim(),
    );
    if (notified) {
      await this.prisma.startRequest.update({
        where: { id: row.id },
        data: { staffNotifiedAt: new Date() },
      });
    }

    return {
      id: row.id,
      reference: row.reference,
      jobChatId: chat.id,
      token: chat.token,
      needsVerification: chat.needsVerification,
      inviteToken: chat.inviteToken,
      checkEmail: Boolean((chat as { checkEmail?: boolean }).checkEmail),
    };
  }
}

function labelsFromAnswers(answers: Record<string, unknown>): StartAnswerLabels {
  const labels = answers.labels;
  if (labels && typeof labels === 'object' && !Array.isArray(labels)) {
    const out: StartAnswerLabels = {};
    for (const [key, value] of Object.entries(labels as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) out[key] = value.trim();
    }
    return out;
  }
  return {};
}

function noteFromIds(answers: Record<string, unknown>): string {
  const ids = answers.ids;
  if (ids && typeof ids === 'object' && !Array.isArray(ids)) {
    const note = (ids as Record<string, unknown>).note;
    return typeof note === 'string' ? note : '';
  }
  return '';
}

function parseObject(raw: string, field: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not-object');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new BadRequestException(`${field} must be a JSON object`);
  }
}
