import { API_BASE_URL } from '@/lib/api';
import { trackWebEvent } from '@/lib/analytics';
import {
  buildWhatsAppText,
  getPath,
  labeledAnswers,
  type AnswerMap,
  type PathId,
} from '@/lib/start-project/flow';
import { BUILDMYHOUSE_CONTACT } from '@/lib/home-landing-content';
import { anonymousReferralId, getReferralCode } from '@/lib/referral-code';

export const CONTRACTOR_EMAIL_CODE = 'CONTRACTOR_EMAIL';
export const CONTRACTOR_EMAIL_LINE =
  'This email is already used for a general contractor account. Use another email that is not linked to that contractor account.';

export type StartChatResult = {
  reference: string | null;
  jobChatId: string | null;
  token: string | null;
  needsVerification: boolean;
  inviteToken: string | null;
  alreadyOpen?: boolean;
  checkEmail?: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
};

export function startWhatsAppUrl(text: string): string {
  const phone = BUILDMYHOUSE_CONTACT.phoneTel.replace(/\D/g, '');
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

export async function saveStartRequest(input: {
  pathId: PathId;
  answers: AnswerMap;
  name: string;
  email: string;
  whatsapp: string;
  utm: Record<string, string>;
  referrer: string;
  clientRequestId: string;
}): Promise<StartChatResult | null> {
  const path = getPath(input.pathId);
  if (!path) return null;
  const body = {
    path: input.pathId,
    answersJson: JSON.stringify({
      ids: input.answers,
      labels: labeledAnswers(path, input.answers),
    }),
    name: input.name.trim(),
    email: input.email.trim(),
    whatsapp: input.whatsapp.trim(),
    source: input.pathId,
    referrer: input.referrer || undefined,
    referralCode: getReferralCode() || undefined,
    referralSource: getReferralCode() ? 'link' : undefined,
    anonymousId: anonymousReferralId() || undefined,
    utmJson: Object.keys(input.utm).length ? JSON.stringify(input.utm) : undefined,
    clientRequestId: input.clientRequestId,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_BASE_URL}/start-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as Partial<StartChatResult> & {
      id?: string;
      code?: string;
      message?: string | string[];
    };
    if (!response.ok) {
      const message = Array.isArray(data.message) ? data.message[0] : data.message;
      return {
        reference: null,
        jobChatId: null,
        token: null,
        needsVerification: false,
        inviteToken: null,
        checkEmail: false,
        errorCode: data.code || (message === CONTRACTOR_EMAIL_LINE ? CONTRACTOR_EMAIL_CODE : null),
        errorMessage: message || null,
      };
    }
    return {
      reference: data.reference || null,
      jobChatId: data.jobChatId || null,
      token: data.token || null,
      needsVerification: Boolean(data.needsVerification),
      inviteToken: data.inviteToken || null,
      alreadyOpen: Boolean(data.alreadyOpen),
      checkEmail: Boolean(data.checkEmail),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function messageForDraft(
  pathId: PathId,
  answers: AnswerMap,
  name: string,
  reference?: string | null,
): string {
  return buildWhatsAppText(pathId, answers, { name }, reference);
}

export function trackStart(event: string, params: Record<string, string | number | boolean>) {
  trackWebEvent(event, params);
}
