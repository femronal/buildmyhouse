import { PrismaService } from '../prisma/prisma.service';
import { ContactSnapshot } from '../verification-code/verification-code.service';
import { isNigerianMobile, realEmail, toE164 } from '../verification-code/phone';

export async function contactsForJobInvite(
  prisma: PrismaService,
  invite: { email: string | null; phone: string | null; claimedUserId: string | null; jobChatId: string; role: string },
): Promise<ContactSnapshot> {
  const job = await prisma.jobChat.findUnique({ where: { id: invite.jobChatId } });
  const userId = invite.claimedUserId
    || (invite.role === 'homeowner' ? job?.homeownerUserId : job?.activeProviderUserId)
    || null;
  const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
  const start = invite.role === 'homeowner'
    ? await prisma.startRequest.findFirst({ where: { jobChatId: invite.jobChatId }, orderBy: { createdAt: 'desc' } })
    : null;

  const phone = firstNigerian(
    user?.verifiedPhone,
    invite.phone,
    user?.phone,
    invite.role === 'homeowner' ? start?.whatsapp : null,
    user?.backupNigerianPhoneVerifiedAt ? user.backupNigerianPhone : null,
  );
  const email = realEmail(invite.email) || realEmail(user?.email);
  return {
    phone,
    email,
    userId: user?.id || null,
    preferredChannel: user?.preferredChannel || null,
    backupPhone: user?.backupNigerianPhoneVerifiedAt ? toE164(user.backupNigerianPhone) : null,
  };
}

function firstNigerian(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    if (isNigerianMobile(value)) return toE164(value);
  }
  return null;
}
