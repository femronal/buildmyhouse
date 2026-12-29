export type CardSide = 'provider' | 'homeowner';
export type ChatType = 'job' | 'project';

export type NextStepCandidate = {
  cardKey: string;
  reason: string;
  side: CardSide;
  stageId?: string | null;
  priority: number;
  actionNow?: boolean;
  money?: boolean;
  oncePerStage?: boolean;
  label: string;
  title: string;
  body: string;
  action: string;
  secondary?: string;
  showHow?: boolean;
  dismissLabel?: string;
  payload?: Record<string, unknown>;
};

export const MONEY_GC = {
  label: 'PAYMENT · ONLY YOU SEE THIS',
  title: 'Payment goes through BuildMyHouse',
  body: 'Do not send your account number in this chat. Account numbers stay blocked here until the job is funded.',
  action: 'Got it',
};

export const MONEY_HO = {
  label: 'PAYMENT · ONLY YOU SEE THIS',
  title: 'Pay through BuildMyHouse, not to a personal account',
  body: 'You pay into BuildMyHouse\'s project account before each stage starts. You choose to fund stage by stage, or the whole project at once.',
  action: 'Got it',
};

export function lagosHour(now = new Date()): number {
  const text = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Lagos' }).format(now);
  return Number(text);
}

export function inQuietHours(now = new Date()): boolean {
  const hour = lagosHour(now);
  return hour >= 21 || hour < 7;
}

export function startOfLagosDay(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(`${parts}T00:00:00+01:00`);
}

export function looksLikeQuotePhoto(text: string): boolean {
  return /\b(?:quote|quotation|price|naira|₦|drum|qty|quantity|labour|labor|workmanship)\b/i.test(text);
}

export function looksLikeInspectionDone(text: string): boolean {
  return /\b(?:inspection (?:is )?(?:done|finished|complete)|i have finished the inspection|visit is done|checked the (?:walls|site|house))\b/i.test(text);
}

export function looksLikeStageDone(text: string): boolean {
  return /\b(?:stage (?:is )?(?:done|finished|complete)|work is done|job is done|ready for (?:you to )?check|i(?:'m| am) done)\b/i.test(text);
}

export function looksLikePayOutside(text: string): boolean {
  return /\b(?:account number|acct|bank account|pay me direct|send (?:the )?money|forward the money)\b/i.test(text);
}

export function pickCard(candidates: NextStepCandidate[]): NextStepCandidate | null {
  if (!candidates.length) return null;
  return [...candidates].sort((left, right) => left.priority - right.priority)[0];
}

export function jobChatCandidates(input: {
  side: CardSide;
  moneyCard?: boolean;
  agreementProposed?: boolean;
  bothApproved?: boolean;
  hasBankAccount?: boolean;
  inspectionAccepted?: boolean;
  arrivedAt?: boolean;
  inspectionDoneSignal?: boolean;
  photoQuote?: boolean;
  unclearPhoto?: boolean;
  voiceQuote?: boolean;
  textQuote?: boolean;
  quoteAmount?: number | null;
  providerName?: string | null;
  funded?: boolean;
}): NextStepCandidate[] {
  const cards: NextStepCandidate[] = [];
  if (input.moneyCard) {
    const copy = input.side === 'provider' ? MONEY_GC : MONEY_HO;
    cards.push({
      cardKey: input.side === 'provider' ? 'money_gc' : 'money_ho',
      reason: 'A bank account number was typed in the job chat.',
      side: input.side,
      priority: 1,
      money: true,
      actionNow: true,
      showHow: false,
      dismissLabel: 'Got it',
      ...copy,
    });
  }
  if (input.side === 'homeowner' && input.agreementProposed && !input.bothApproved) {
    const amount = input.quoteAmount ? `₦${Math.round(input.quoteAmount).toLocaleString('en-NG')}` : '';
    cards.push({
      cardKey: 'quote_sent',
      reason: 'The artisan sent a quote.',
      side: 'homeowner',
      priority: 2,
      actionNow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: amount ? `${input.providerName || 'Your artisan'} sent his quote: ${amount}` : 'Check the quote',
      body: 'Check the items, the stages and the price. Nothing moves until you approve it here.',
      action: 'Check the quote',
      dismissLabel: 'Not now',
    });
  }
  if (input.side === 'provider' && input.unclearPhoto && !input.agreementProposed) {
    cards.push({
      cardKey: 'unclear_photo',
      reason: 'A photo looks like a quote but cannot be read.',
      side: 'provider',
      priority: 3,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: 'We could not read this photo clearly',
      body: 'If it is your quote, send a clearer photo, or write the quote yourself. We will not guess any price.',
      action: 'Send a clearer photo',
      secondary: 'Write the quote myself',
      dismissLabel: 'Not now',
    });
  }
  if (input.side === 'provider' && input.photoQuote && !input.agreementProposed && !input.unclearPhoto) {
    cards.push({
      cardKey: 'photo_quote',
      reason: 'The artisan sent a photo that looks like a quote.',
      side: 'provider',
      priority: 3,
      showHow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: 'Turn this photo into your quote?',
      body: 'Godson asked for your quote. We can read this photo and fill in the quote form for you. You check it before anything is sent.',
      action: 'Turn this into my quote',
      dismissLabel: 'Not now',
    });
  }
  if (input.side === 'provider' && input.voiceQuote && !input.agreementProposed) {
    cards.push({
      cardKey: 'voice_quote',
      reason: 'The artisan sent a voice note with prices.',
      side: 'provider',
      priority: 3,
      showHow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: 'Turn this voice note into your quote?',
      body: 'We heard prices in your voice note. We can put them into the quote form for you. You check it before anything is sent.',
      action: 'Make my quote from the voice note',
      dismissLabel: 'Not now',
    });
  }
  if (input.side === 'provider' && (input.inspectionDoneSignal || input.arrivedAt) && !input.agreementProposed && !input.photoQuote && !input.voiceQuote) {
    cards.push({
      cardKey: 'inspection_done',
      reason: 'The inspection looks finished and no quote has been sent.',
      side: 'provider',
      priority: 4,
      showHow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: 'Have you finished the inspection?',
      body: 'If you have seen the walls, the next step is your quote. The homeowner approves it here in the app.',
      action: 'Inspection done, make my quote',
      dismissLabel: 'Not yet',
    });
  }
  if (input.side === 'provider' && input.bothApproved && !input.hasBankAccount && !input.funded) {
    cards.push({
      cardKey: 'payout_account',
      reason: 'The quote is agreed and no bank account is saved.',
      side: 'provider',
      priority: 2,
      actionNow: true,
      showHow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: 'Add your bank account so you can be paid',
      body: 'The homeowner agreed to your quote. Add the account BuildMyHouse should pay you into. Do not send it in the chat.',
      action: 'Add bank account',
      dismissLabel: 'Later',
    });
  }
  return cards;
}

export function projectChatCandidates(input: {
  side: CardSide;
  stageId?: string | null;
  stageName?: string | null;
  stageNumber?: number | null;
  stageStatus?: string | null;
  hasMaterial?: boolean;
  hasTeam?: boolean;
  hasFile?: boolean;
  hasPhoto?: boolean;
  hasVideo?: boolean;
  stageDoneSignal?: boolean;
  pastEstimate?: boolean;
  materialsCardClosed?: boolean;
  nextStageId?: string | null;
  nextStageNumber?: number | null;
  nextStageFunded?: boolean;
  payByStage?: boolean;
  scopeAgreed?: boolean;
}): NextStepCandidate[] {
  const cards: NextStepCandidate[] = [];
  const n = input.stageNumber || 1;
  const nextN = input.nextStageNumber || n + 1;
  if (input.side === 'provider' && input.scopeAgreed === false) {
    cards.push({
      cardKey: 'write_scope',
      reason: 'The scope is not agreed yet.',
      side: 'provider',
      priority: 2,
      actionNow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: 'Write the scope',
      body: 'Let BuildMyHouse write the quote from this chat, or write the stages yourself.',
      action: 'Write the scope',
    });
  }
  if (input.side === 'homeowner' && input.stageStatus === 'pending_homeowner_approval') {
    cards.push({
      cardKey: 'stage_review',
      reason: 'The artisan marked the stage ready.',
      side: 'homeowner',
      stageId: input.stageId,
      priority: 2,
      actionNow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: `Stage ${n} is ready for you to check`,
      body: `Look at the photos and video. Approving marks Stage ${n} complete. It does not make a payment.`,
      action: `Review Stage ${n}`,
      dismissLabel: 'Later',
    });
  }
  if (input.side === 'homeowner' && input.payByStage && input.stageStatus === 'completed' && input.nextStageId && !input.nextStageFunded) {
    cards.push({
      cardKey: 'fund_next_stage',
      reason: 'The next stage is not funded yet.',
      side: 'homeowner',
      stageId: input.nextStageId,
      priority: 2,
      actionNow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: `Fund Stage ${nextN} before it starts`,
      body: `Stage ${n} is complete. Fund Stage ${nextN}. The work and payment stay in this BuildMyHouse project account. If you chose to fund the whole project at once, this is already done.`,
      action: `Fund Stage ${nextN}`,
      dismissLabel: 'Later',
    });
  }
  if (input.side === 'provider' && input.stageStatus === 'in_progress' && !input.hasMaterial) {
    cards.push({
      cardKey: 'add_materials',
      reason: 'The stage started and no materials are on it yet.',
      side: 'provider',
      stageId: input.stageId,
      priority: 6,
      oncePerStage: true,
      showHow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: `Stage ${n} has started. Add the materials you're buying for it.`,
      body: 'Tap +, then Material. The homeowner sees what was bought for this stage.',
      action: 'Add materials',
      dismissLabel: 'Not now',
    });
  }
  if (input.side === 'provider' && input.stageStatus === 'in_progress' && input.materialsCardClosed && (!input.hasTeam || !input.hasFile)) {
    cards.push({
      cardKey: 'team_and_files',
      reason: 'The stage is in progress and team or files are missing.',
      side: 'provider',
      stageId: input.stageId,
      priority: 7,
      oncePerStage: true,
      showHow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: `Add your team and files for Stage ${n}`,
      body: 'Add the people working on this stage, and photos, videos or PDFs of the work. Tap + to find them.',
      action: 'Add team member',
      secondary: 'Add files',
      dismissLabel: 'Not now',
    });
  }
  if (input.side === 'provider' && input.stageStatus === 'in_progress' && (input.stageDoneSignal || input.pastEstimate)) {
    cards.push({
      cardKey: 'stage_ready',
      reason: 'The stage looks finished or is past its estimated time.',
      side: 'provider',
      stageId: input.stageId,
      priority: 5,
      oncePerStage: true,
      showHow: true,
      label: 'NEXT STEP · ONLY YOU SEE THIS',
      title: `Done with Stage ${n}? Add your proof and mark it ready.`,
      body: `The homeowner checks your photos and video before approving the stage. A stage needs at least one photo and one video.`,
      action: input.hasPhoto && input.hasVideo ? 'Mark stage ready' : 'Add proof photos and video',
      dismissLabel: 'Not yet',
      payload: { hasPhoto: Boolean(input.hasPhoto), hasVideo: Boolean(input.hasVideo) },
    });
  }
  return cards;
}
