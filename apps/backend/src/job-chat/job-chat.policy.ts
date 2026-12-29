import { feesOnContractorAmount, stageDepositAmounts } from '../contractors/quote-scope';

export const HOMEOWNER_PAY_LINE =
  'Your contractor\'s pay for each stage is released only after you approve it.';
export const PROVIDER_PAY_LINE =
  'You get paid for each stage after the client approves it, so you don\'t chase anyone.';
export const HOMEOWNER_VISIT_NOTE =
  'After the visit, agree a price you are happy with. Pay only through BuildMyHouse. Paying in the app avoids problems, and it does not add to the job cost.';
export const PROVIDER_VISIT_NOTE =
  'Ask the client to pay through BuildMyHouse. That brings more jobs, a stronger rating, and work with Nigerians abroad. BuildMyHouse does not take a commission from your price.';
export const MONITORING_LINE =
  'BuildMyHouse can read this chat to help if anything goes wrong.';
export const REPLACEMENT_LINE =
  'Your previous artisan is unavailable. We\'re connecting you with another suitable artisan. You can check back shortly.';

export type JobStageDraft = {
  name: string;
  doneWhen: string;
  amount: number;
  duration: string;
};

export type Viewer = {
  role: 'homeowner' | 'provider' | 'admin';
  userId: string;
  participantId?: string;
  visibleFrom?: Date;
  leftAt?: Date | null;
};

export type VisibleMessage = {
  id: string;
  senderId: string;
  type: string;
  visibility: string;
  createdAt: Date;
  content: string;
};

export type ContactKind = 'phone' | 'email' | 'link' | 'intent' | 'bank';

const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const OBFUSCATED_EMAIL = /\b[a-z0-9._%+-]+\s+at\s+[a-z0-9.-]+\s+dot\s+[a-z]{2,}\b/i;
const CONTACT_LINK = /\b(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com|whatsapp\.com|t\.me|telegram\.me|instagram\.com|ig\.me|facebook\.com|fb\.com|fb\.me|m\.me|fb\.watch)\b/i;
const AT_HANDLE = /(?:^|\s)@[A-Za-z0-9._]{3,30}\b/;
const NAMED_HANDLE = /\b(?:my\s+)?(?:instagram|insta|\big\b|facebook|\bfb\b|whatsapp|what'?s\s*app)\s*(?:handle\s*)?(?:is|:|@)\s*@?[A-Za-z0-9][A-Za-z0-9._]{2,30}/i;
const SHARE_CONTEXT = /\b(?:my|your|send|share|drop|add)\b.{0,40}\b(?:instagram|insta|\big\b|facebook|\bfb\b|whatsapp|what'?s\s*app|handle)\b|\b(?:instagram|insta|facebook|whatsapp|handle)\s*(?:is|:|handle)/i;
const CONTACT_INTENT = /\b(?:whatsapp|what'?s\s*app|telegram|signal|snapchat|instagram|facebook|call me|text me|dm me|ping me|reach me|holla me|message me|my number|your number|phone number|drop your|send (?:me )?your (?:number|contact|whatsapp|handle)|add me on|contact me|my handle|your handle)\b/i;
const NOT_A_HANDLE = /^(?:ok|okay|yes|no|thanks|thank you|hello|hi|fine|sure|done|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|lagos|price|naira)$/i;
const PHONE_CANDIDATE = /(?:\+\d[\d\s().-]{7,}\d|\b0[7-9][\d\s().-]{8,}\d\b|\b234[7-9]\d{8,9}\b)/g;

export function contactAction(text: string, recent = ''): 'block' | 'flag' | 'allow' {
  const kind = detectContact(text, recent);
  if (kind === 'phone' || kind === 'email' || kind === 'link' || kind === 'bank') return 'block';
  if (kind === 'intent') return 'flag';
  return 'allow';
}

export function suggestsDecline(text: string): boolean {
  return /\b(?:can'?t take|cannot take|not available|too busy|i(?:'m| am) busy|pass on this|not my (?:kind|type) of work|too far for me)\b/i.test(String(text || ''));
}

export function providerIsSilent(input: {
  joinedAt: Date | null;
  lastProviderMessageAt: Date | null;
  inspectionStatus?: string | null;
  agreementOpen: boolean;
  now?: number;
  minutes?: number;
}): boolean {
  if (!input.joinedAt || input.lastProviderMessageAt || input.agreementOpen) return false;
  if (input.inspectionStatus === 'proposed' || input.inspectionStatus === 'accepted') return false;
  const minutes = input.minutes ?? 15;
  return (input.now ?? Date.now()) - input.joinedAt.getTime() >= minutes * 60 * 1000;
}

function looksLikeSharedHandle(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 40 || /\s/.test(trimmed) || NOT_A_HANDLE.test(trimmed)) return false;
  if (/^@[A-Za-z0-9._]{3,30}$/.test(trimmed)) return true;
  if (/^[A-Za-z0-9][A-Za-z0-9._-]{1,40}\.(?:ng|com)$/i.test(trimmed)) return true;
  return /^[A-Za-z][A-Za-z0-9._]{4,30}$/.test(trimmed);
}

const BANK_NAME = /\b(?:gtbank|gtb|access(?:\s+bank)?|zenith|uba|first\s*bank|fidelity|union\s*bank|stanbic|sterling|wema|polaris|keystone|fcmb|ecobank|jaiz|kuda|opay|palmpay|moniepoint|providus|unity\s*bank|heritage|suntrust|globus|taj\s*bank|lotus)\b/i;
const BANK_WORD = /\b(?:account(?:\s*number)?|acct|a\/c|nuban)\b/i;

export function detectBankAccount(text: string): boolean {
  const value = String(text || '');
  const matches = value.match(/\b\d{10}\b/g) || [];
  for (const match of matches) {
    if (isNigerianPhone(match) || /^0[7-9]/.test(match) || /^234/.test(match)) continue;
    if (/[₦$]|naira/i.test(value) && /(?:₦|naira)\s*[\d,]*/i.test(value) && value.replace(/\D/g, '') === match && match.length !== 10) continue;
    const at = value.indexOf(match);
    const around = value.slice(Math.max(0, at - 28), at + match.length + 28);
    if (BANK_WORD.test(around) || BANK_NAME.test(around) || BANK_NAME.test(value) || BANK_WORD.test(value)) return true;
    if (!isMoneyOrMeasure(value, match) && !/[₦,]/.test(around) && !/\b(?:naira|qty|quantity|mm|cm|kg)\b/i.test(around)) return true;
  }
  return false;
}

export function detectContact(text: string, recent = ''): ContactKind | null {
  const value = String(text || '');
  if (EMAIL.test(value) || OBFUSCATED_EMAIL.test(value)) return 'email';
  if (CONTACT_LINK.test(value) || AT_HANDLE.test(value) || NAMED_HANDLE.test(value)) return 'link';
  if (SHARE_CONTEXT.test(recent) && looksLikeSharedHandle(value)) return 'link';
  if (detectBankAccount(value)) return 'bank';
  const matches = value.match(PHONE_CANDIDATE) || [];
  for (const match of matches) {
    if (isMoneyOrMeasure(value, match)) continue;
    const digits = match.replace(/\D/g, '');
    if (isNigerianPhone(digits) || (match.trim().startsWith('+') && digits.length >= 8 && digits.length <= 15)) {
      return 'phone';
    }
  }
  if (CONTACT_INTENT.test(value)) return 'intent';
  return null;
}

export const CONTACT_BLOCKED_LINE =
  'Phone numbers, email addresses, and social handles cannot be sent in a job chat yet. Edit the message and take them out.';
export const BANK_BLOCKED_LINE =
  'This message was not sent. Bank account numbers cannot be sent in this chat until the job is funded.';

export function isNumberFragment(text: string): boolean {
  const trimmed = String(text || '').trim();
  if (!trimmed || trimmed.length > 6) return false;
  if (/[₦$]|naira|mm\b|cm\b|kg\b/i.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 2 || digits.length > 4) return false;
  return /^[\d\s.-]+$/.test(trimmed);
}

function digitsInRunningLine(text: string): string | null {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  if (/[₦$]|naira|\b(?:mm|cm|km|kg|sqm)\b/i.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 2) return null;
  return digits;
}

export function blocksSplitNumbers(text: string, earlier: string[]): boolean {
  const parts: string[] = [];
  for (const line of [...earlier, text].reverse()) {
    const digits = digitsInRunningLine(line);
    if (!digits) break;
    parts.push(digits);
  }
  const joined = parts.reverse().join('');
  if (isNigerianPhone(joined)) return true;
  if (/^0[7-9]/.test(joined) && joined.length >= 9) return true;
  if (/^234[7-9]/.test(joined) && joined.length >= 12) return true;
  return false;
}

function isMoneyOrMeasure(source: string, match: string): boolean {
  const at = source.toLowerCase().indexOf(match.toLowerCase());
  const before = source.slice(Math.max(0, at - 8), at).toLowerCase();
  const after = source.slice(at + match.length, at + match.length + 5).toLowerCase();
  if (/₦\s*$/.test(before) || /(?:^|\s)(?:ngn|naira)\s*$/.test(before)) return true;
  if (match.includes(',')) return true;
  if (/^\s*(?:mm|cm|km|kg|sqm|m)\b/.test(after)) return true;
  return false;
}

function isNigerianPhone(digits: string): boolean {
  if (/^0[7-9]\d{9}$/.test(digits)) return true;
  if (/^234[7-9]\d{9}$/.test(digits)) return true;
  return false;
}

export function canSeeMessage(viewer: Viewer, message: VisibleMessage, homeownerUserId: string | null): boolean {
  if (message.visibility === 'admins') return viewer.role === 'admin';
  if (viewer.role === 'admin' || viewer.role === 'homeowner') return true;
  if (viewer.leftAt && message.createdAt > viewer.leftAt) return false;
  const from = viewer.visibleFrom || new Date(0);
  if (message.createdAt < from) {
    if (message.type === 'card') return true;
    return message.senderId === homeownerUserId && (message.type === 'image' || message.type === 'file' || message.type === 'location');
  }
  return true;
}

export type AgreementInput = {
  title: string;
  scope: string;
  exclusions?: string;
  materialsBy?: string;
  contractorAmount: number;
  stages: JobStageDraft[];
  inspectionChoice: 'required' | 'skipped' | 'undecided';
  inspectionFee?: number | null;
};

export function normalizeAgreement(input: AgreementInput): AgreementInput {
  const stages = (input.stages || []).map((stage) => ({
    name: clean(stage.name, 'Stage'),
    doneWhen: clean(stage.doneWhen, 'The agreed work for this stage is done.'),
    amount: roundMoney(stage.amount),
    duration: clean(stage.duration, 'As agreed'),
  }));
  const amount = roundMoney(stages.reduce((sum, stage) => sum + stage.amount, 0));
  return {
    title: clean(input.title, 'Job'),
    scope: clean(input.scope, ''),
    exclusions: input.exclusions ? clean(input.exclusions, '') : undefined,
    materialsBy: input.materialsBy,
    contractorAmount: amount,
    stages,
    inspectionChoice: input.inspectionChoice,
    inspectionFee: input.inspectionFee == null ? null : roundMoney(input.inspectionFee),
  };
}

export function agreementProblems(input: AgreementInput): string[] {
  const problems: string[] = [];
  if (!input.scope.trim()) problems.push('The scope of work is missing.');
  if (!input.stages.length) problems.push('Add at least one stage.');
  if (input.stages.some((stage) => !(stage.amount > 0))) problems.push('Every stage needs a price.');
  if (input.inspectionChoice === 'required') {
    const inspectionStages = input.stages.filter((stage) => /inspect/i.test(stage.name));
    if (inspectionStages.length !== 1) problems.push('A required inspection is one stage, not a second charge.');
    if (input.inspectionFee && input.inspectionFee > 0 && inspectionStages[0] && inspectionStages[0].amount !== input.inspectionFee) {
      problems.push('The inspection stage must use the inspection fee once.');
    }
  }
  return problems;
}

export function priceBreakdown(contractorAmount: number, stages: JobStageDraft[]) {
  const fees = feesOnContractorAmount(contractorAmount);
  const deposits = stageDepositAmounts(stages.map((stage) => stage.amount), fees.contractorAmount, fees.totalPayable);
  return {
    ...fees,
    contingencyRate: 0.2,
    feeRate: 0.1,
    homeownerLine: HOMEOWNER_PAY_LINE,
    stages: stages.map((stage, index) => ({ ...stage, depositDue: deposits[index] })),
    firstStageDue: deposits[0] ?? fees.totalPayable,
  };
}

export function providerMoneyView(contractorAmount: number, stages: JobStageDraft[]) {
  return {
    contractorAmount,
    stages: stages.map((stage) => ({ name: stage.name, amount: stage.amount, doneWhen: stage.doneWhen, duration: stage.duration })),
    line: PROVIDER_PAY_LINE,
  };
}

const NAIRA = /(?:₦|ngn|naira)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i;

export function draftFromConversation(input: {
  title: string;
  homeownerText: string;
  inspectionChoice: 'required' | 'skipped' | 'undecided';
  inspectionFee?: number | null;
}): { agreement?: AgreementInput; questions?: string[] } {
  const found = input.homeownerText.match(NAIRA);
  const questions: string[] = [];
  if (!found) questions.push('What price, in naira, did you both agree?');
  if (input.inspectionChoice === 'undecided') questions.push('Does this job need a separate inspection visit first?');
  if (!input.homeownerText.trim()) questions.push('What work should be done?');
  if (questions.length) return { questions: questions.slice(0, 3) };

  const workAmount = roundMoney(found![1].replace(/,/g, ''));
  const stages: JobStageDraft[] = [];
  if (input.inspectionChoice === 'required') {
    const fee = roundMoney(input.inspectionFee || 0);
    if (!(fee > 0)) return { questions: ['What is the inspection fee in naira?'] };
    stages.push({ name: 'Inspection', doneWhen: 'The visit is done and the findings are written down.', amount: fee, duration: '1 visit' });
  }
  stages.push({
    name: input.inspectionChoice === 'required' ? 'The agreed work' : 'Stage 1',
    doneWhen: 'The agreed work is finished.',
    amount: workAmount,
    duration: 'As agreed',
  });
  return {
    agreement: normalizeAgreement({
      title: input.title,
      scope: input.homeownerText.trim().slice(0, 2000),
      contractorAmount: 0,
      stages,
      inspectionChoice: input.inspectionChoice,
      inspectionFee: input.inspectionFee,
    }),
  };
}

const MANDATORY_INSPECTION = /\b(?:gas leak|load-bearing|structural|rewir\w*|foundation|roof structure)\b/i;

export function interpretAiDraft(
  raw: unknown,
  source: string,
  currentChoice: 'required' | 'skipped' | 'undecided',
): { agreement?: AgreementInput; questions?: string[] } {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const asked = Array.isArray(body.questions)
    ? body.questions.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 3)
    : [];
  if (asked.length) return { questions: asked };

  const stages = Array.isArray(body.stages)
    ? body.stages.map((stage) => {
        const row = stage && typeof stage === 'object' ? (stage as Record<string, unknown>) : {};
        return {
          name: String(row.name || ''),
          doneWhen: String(row.doneWhen || ''),
          amount: Number(row.amount),
          duration: String(row.duration || ''),
        };
      })
    : [];
  const invented = stages.filter((stage) => !(stage.amount > 0) || !pricesAreInSource(stage.amount, source));
  if (!stages.length || invented.length) {
    return { questions: ['What price, in naira, did you both agree?'] };
  }

  let inspectionChoice: AgreementInput['inspectionChoice'] =
    body.inspectionChoice === 'required' || body.inspectionChoice === 'skipped' || body.inspectionChoice === 'undecided'
      ? body.inspectionChoice
      : currentChoice;
  if (MANDATORY_INSPECTION.test(source)) inspectionChoice = 'required';

  const agreement = normalizeAgreement({
    title: String(body.title || ''),
    scope: String(body.scope || ''),
    exclusions: body.exclusions ? String(body.exclusions) : undefined,
    materialsBy: body.materialsBy ? String(body.materialsBy) : undefined,
    contractorAmount: 0,
    stages,
    inspectionChoice,
    inspectionFee: body.inspectionFee == null || body.inspectionFee === '' ? null : Number(body.inspectionFee),
  });
  const problems = agreementProblems(agreement);
  if (problems.length) return { questions: problems.slice(0, 3) };
  return { agreement };
}

export function pricesAreInSource(amount: number, source: string): boolean {
  const digits = String(Math.round(amount));
  const withCommas = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return source.includes(digits) || source.includes(withCommas);
}

export function withSafetyInspection(input: AgreementInput, source: string): AgreementInput {
  if (!MANDATORY_INSPECTION.test(`${source}\n${input.scope}\n${input.title}`)) return input;
  return { ...input, inspectionChoice: 'required' };
}

export function withSingleInspectionStage(input: AgreementInput, fee: number | null): AgreementInput {
  if (input.inspectionChoice !== 'required') return input;
  const amount = roundMoney(fee || input.inspectionFee || 0);
  if (!(amount > 0)) return input;
  const stages = [
    { name: 'Inspection', doneWhen: 'The visit is done and the findings are written down.', amount, duration: '1 visit' },
    ...input.stages.filter((stage) => !/inspect/i.test(stage.name)),
  ];
  return normalizeAgreement({ ...input, stages, inspectionFee: amount, contractorAmount: 0 });
}

export function replacementBrief(input: { title: string; city: string; state: string; urgency: string; homeownerText: string }): string {
  const reported = input.homeownerText.trim().slice(0, 1200);
  return [
    input.title,
    formatArea(input.city, input.state),
    `Urgency: ${input.urgency}`,
    reported ? `The homeowner reported: ${reported}` : 'The homeowner has not written a description yet.',
    'This is what the homeowner reported. It is not a confirmed diagnosis.',
  ].join('\n');
}

export function canConvert(input: {
  sameVersionApprovedByBoth: boolean;
  providerVerified: boolean;
  fundingConfirmed: boolean;
  projectId: string | null;
}): 'already_active' | 'verification_pending' | 'funding_pending' | 'agreement_pending' | 'ready' {
  if (input.projectId) return 'already_active';
  if (!input.sameVersionApprovedByBoth) return 'agreement_pending';
  if (!input.providerVerified) return 'verification_pending';
  if (!input.fundingConfirmed) return 'funding_pending';
  return 'ready';
}

export function canReassign(input: { fundingDeclaredAt: Date | null; projectId: string | null }): string | null {
  if (input.projectId) return 'This job already has a project. Ordinary replacement has stopped.';
  if (input.fundingDeclaredAt) return 'A payment was already declared. Resolve that payment before replacing the artisan.';
  return null;
}

export function formatArea(city?: string | null, state?: string | null): string {
  const seen = new Set<string>();
  return [city, state]
    .map((part) => String(part || '').trim())
    .filter((part) => {
      if (!part) return false;
      const key = part.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(', ');
}

export function duplicateSystemKind(existingKinds: string[], kind: string): boolean {
  return existingKinds.includes(kind);
}

export function distanceKm(
  from: { latitude: number; longitude: number } | null,
  to: { latitude: number; longitude: number } | null,
): number | null {
  if (!from || !to) return null;
  const values = [from.latitude, from.longitude, to.latitude, to.longitude];
  if (!values.every((value) => Number.isFinite(value))) return null;
  const earth = 6371;
  const dLat = ((to.latitude - from.latitude) * Math.PI) / 180;
  const dLng = ((to.longitude - from.longitude) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((from.latitude * Math.PI) / 180) * Math.cos((to.latitude * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(earth * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function inspectionOffer(distance: number | null, fee: number | null): { free: boolean; label: string } {
  if (distance != null && distance <= 2) return { free: true, label: 'Free, you are within 2 km' };
  if (fee != null && fee > 0) return { free: false, label: `₦${Math.round(fee).toLocaleString('en-NG')}` };
  return { free: false, label: 'Not priced yet' };
}

export function splitContact(value: string): { email?: string; phone?: string } {
  const text = String(value || '').trim();
  if (!text) return {};
  if (text.includes('@')) return { email: text.toLowerCase() };
  const digits = text.replace(/\D/g, '');
  if (digits.length >= 10) return { phone: digits };
  return {};
}

export function splitArea(value: string): { city: string; state: string } {
  const parts = String(value || '').split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) return { city: parts[0], state: parts.slice(1).join(', ') };
  return { city: parts[0] || '', state: '' };
}

export function accountRoleFits(invitationRole: 'homeowner' | 'provider', userRole: string): boolean {
  if (invitationRole === 'homeowner') return userRole === 'homeowner' || userRole === 'admin';
  return userRole === 'general_contractor' || userRole === 'subcontractor' || userRole === 'admin';
}

function clean(value: unknown, fallback: string): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text || fallback;
}

function roundMoney(value: unknown): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return Math.round(amount * 100) / 100;
}
