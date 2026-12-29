import {
  agreementProblems,
  canConvert,
  canReassign,
  canSeeMessage,
  detectContact,
  distanceKm,
  draftFromConversation,
  duplicateSystemKind,
  formatArea,
  inspectionOffer,
  splitArea,
  splitContact,
  interpretAiDraft,
  normalizeAgreement,
  priceBreakdown,
  providerMoneyView,
  accountRoleFits,
  blocksSplitNumbers,
  contactAction,
  suggestsDecline,
  providerIsSilent,
  withSafetyInspection,
  withSingleInspectionStage,
} from './job-chat.policy';

const stages = [
  { name: 'Inspection', doneWhen: 'Visit done', amount: 10000, duration: '1 visit' },
  { name: 'Repair', doneWhen: 'Pump runs', amount: 40000, duration: '1 day' },
];

describe('job chat policy', () => {
  it('reads a phone or an email, and splits an area into city and state', () => {
    expect(splitContact('0803 000 0000')).toEqual({ phone: '08030000000' });
    expect(splitContact('Tolu@gmail.com')).toEqual({ email: 'tolu@gmail.com' });
    expect(splitContact('2363883')).toEqual({});
    expect(splitArea('Igando, Lagos')).toEqual({ city: 'Igando', state: 'Lagos' });
  });

  it('does not treat a price or a measurement as a phone number', () => {
    expect(detectContact('The work is ₦50,000')).toBeNull();
    expect(detectContact('about 50000 naira')).toBeNull();
    expect(detectContact('the pipe is 2.5m')).toBeNull();
    expect(detectContact('model XR500')).toBeNull();
  });

  it('blocks a phone, email, WhatsApp link, or a request to take the chat elsewhere', () => {
    expect(detectContact('call me on 08031234567')).toBe('phone');
    expect(detectContact('write ada@example.com')).toBe('email');
    expect(detectContact('https://wa.me/2348031234567')).toBe('link');
    expect(detectContact('whatsapp me when you are free')).toBe('intent');
    expect(detectContact('my email is ada at gmail dot com')).toBe('email');
    expect(detectContact('My account is 0123456789, GTBank')).toBe('bank');
  });

  it('rejects an AI price that was never said and keeps one that was', () => {
    const invented = interpretAiDraft(
      { title: 'Pump', scope: 'Replace the pump', stages: [{ name: 'Repair', doneWhen: 'It runs', amount: 90000, duration: '1 day' }], questions: [], inspectionChoice: 'skipped' },
      'The pump is noisy',
      'undecided',
    );
    expect(invented.agreement).toBeUndefined();
    expect(invented.questions?.join(' ')).toMatch(/price/i);

    const kept = interpretAiDraft(
      { title: 'Pump', scope: 'Replace the pump', exclusions: 'No new tank', materialsBy: 'The artisan buys the pump', stages: [{ name: 'Repair', doneWhen: 'It runs', amount: 40000, duration: '1 day' }], questions: [], inspectionChoice: 'skipped' },
      'Please do it for ₦40,000',
      'undecided',
    );
    expect(kept.questions).toBeUndefined();
    expect(kept.agreement?.contractorAmount).toBe(40000);
  });

  it('does not let an AI draft skip a structural inspection', () => {
    const result = interpretAiDraft(
      { title: 'Wall', scope: 'Fix the crack', stages: [{ name: 'Repair', doneWhen: 'Crack filled', amount: 40000, duration: '2 days' }], questions: [], inspectionChoice: 'skipped' },
      'There is a structural crack. The price is ₦40,000',
      'skipped',
    );
    expect(result.agreement).toBeUndefined();
    expect(result.questions?.join(' ')).toMatch(/inspection/i);
  });

  it('hides the previous artisan from the replacement and later messages from the one who left', () => {
    const homeowner = 'home';
    const previous = { id: 'm1', senderId: 'artisan-a', type: 'text', visibility: 'all', createdAt: new Date('2026-12-01T10:00:00Z'), content: 'my private quote' };
    const photo = { id: 'm2', senderId: homeowner, type: 'image', visibility: 'all', createdAt: new Date('2026-12-01T09:00:00Z'), content: 'photo' };
    const later = { id: 'm3', senderId: homeowner, type: 'text', visibility: 'all', createdAt: new Date('2026-12-02T10:00:00Z'), content: 'hello' };
    const note = { id: 'm4', senderId: 'admin', type: 'text', visibility: 'admins', createdAt: new Date('2026-12-02T11:00:00Z'), content: 'internal' };
    const replacement = { role: 'provider' as const, userId: 'artisan-b', visibleFrom: new Date('2026-12-02T09:00:00Z'), leftAt: null };
    expect(canSeeMessage(replacement, previous, homeowner)).toBe(false);
    expect(canSeeMessage(replacement, photo, homeowner)).toBe(true);
    expect(canSeeMessage(replacement, later, homeowner)).toBe(true);
    expect(canSeeMessage(replacement, note, homeowner)).toBe(false);
    const removed = { ...replacement, userId: 'artisan-a', visibleFrom: new Date('2026-12-01T08:00:00Z'), leftAt: new Date('2026-12-01T12:00:00Z') };
    expect(canSeeMessage(removed, later, homeowner)).toBe(false);
    expect(canSeeMessage({ role: 'homeowner', userId: homeowner }, previous, homeowner)).toBe(true);
  });

  it('asks instead of inventing a price', () => {
    const missing = draftFromConversation({ title: 'Pump', homeownerText: 'The pump is noisy', inspectionChoice: 'skipped' });
    expect(missing.questions?.join(' ')).toMatch(/price/i);
    expect(missing.agreement).toBeUndefined();
  });

  it('builds one inspection stage from an explicit price and does not add the fee twice', () => {
    const draft = draftFromConversation({
      title: 'Pump',
      homeownerText: 'Please repair it for ₦40,000',
      inspectionChoice: 'required',
      inspectionFee: 10000,
    });
    expect(draft.agreement?.stages.filter((stage) => /inspect/i.test(stage.name))).toHaveLength(1);
    expect(draft.agreement?.stages[0].amount).toBe(10000);
    expect(agreementProblems(draft.agreement!)).toEqual([]);
    expect(agreementProblems({ ...draft.agreement!, stages: [...draft.agreement!.stages, draft.agreement!.stages[0]] })).toEqual(
      expect.arrayContaining([expect.stringMatching(/one stage/i)]),
    );
  });

  it('keeps the existing 10 percent fee and 20 percent contingency', () => {
    const money = priceBreakdown(50000, stages);
    expect(money.monitoringFee + money.coordinationFee).toBe(5000);
    expect(money.contingencyFee).toBe(10000);
    expect(money.totalPayable).toBe(65000);
    expect(money.stages.reduce((sum, stage) => sum + (stage.depositDue || 0), 0)).toBe(65000);
  });

  it('refuses activation until the same agreement is approved, the artisan is verified, and funding is confirmed', () => {
    expect(canConvert({ sameVersionApprovedByBoth: false, providerVerified: true, fundingConfirmed: true, projectId: null })).toBe('agreement_pending');
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: false, fundingConfirmed: false, projectId: null })).toBe('verification_pending');
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: true, fundingConfirmed: false, projectId: null })).toBe('funding_pending');
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: true, fundingConfirmed: true, projectId: null })).toBe('ready');
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: true, fundingConfirmed: true, projectId: 'p1' })).toBe('already_active');
  });

  it('stops ordinary replacement after a payment or a project exists', () => {
    expect(canReassign({ fundingDeclaredAt: new Date(), projectId: null })).toMatch(/payment/i);
    expect(canReassign({ fundingDeclaredAt: null, projectId: 'p1' })).toMatch(/project/i);
    expect(canReassign({ fundingDeclaredAt: null, projectId: null })).toBeNull();
  });

  it('does not turn an existing account into a different role', () => {
    expect(accountRoleFits('provider', 'homeowner')).toBe(false);
    expect(accountRoleFits('homeowner', 'general_contractor')).toBe(false);
    expect(accountRoleFits('provider', 'general_contractor')).toBe(true);
    expect(accountRoleFits('homeowner', 'homeowner')).toBe(true);
  });

  it('accepts a manual agreement through the same checks as a generated one', () => {
    const manual = normalizeAgreement({
      title: 'Pump repair',
      scope: 'Replace the coil',
      contractorAmount: 0,
      stages: [{ name: 'Repair', doneWhen: 'Pump runs', amount: 40000, duration: '1 day' }],
      inspectionChoice: 'skipped',
    });
    expect(agreementProblems(manual)).toEqual([]);
    expect(manual.contractorAmount).toBe(40000);
  });

  it('joins a city and state without a trailing comma', () => {
    expect(formatArea('Igando', 'Lagos')).toBe('Igando, Lagos');
    expect(formatArea('Igando', '')).toBe('Igando');
    expect(formatArea(null, 'Lagos')).toBe('Lagos');
    expect(formatArea('Abuja FCT', 'Abuja FCT')).toBe('Abuja FCT');
  });

  it('treats a system kind as already posted', () => {
    expect(duplicateSystemKind(['provider_joined', 'en_route'], 'en_route')).toBe(true);
    expect(duplicateSystemKind(['provider_joined'], 'arrived')).toBe(false);
    expect(duplicateSystemKind([], 'finding_replacement')).toBe(false);
  });

  it('keeps a 20 percent contingency on 150000 and leaves it off the artisan view', () => {
    const work = [{ name: 'The agreed work', doneWhen: 'The work is finished', amount: 150000, duration: 'As agreed' }];
    const money = priceBreakdown(150000, work);
    expect(money.monitoringFee + money.coordinationFee).toBe(15000);
    expect(money.contingencyFee).toBe(30000);
    expect(money.totalPayable).toBe(195000);
    const artisan = providerMoneyView(150000, work);
    expect(artisan.contractorAmount).toBe(150000);
    expect(artisan.stages).toEqual([{ name: 'The agreed work', amount: 150000, doneWhen: 'The work is finished', duration: 'As agreed' }]);
    expect(JSON.stringify(artisan)).not.toMatch(/contingency/i);
  });

  it('still blocks a phone and does not treat a map pin as one', () => {
    expect(detectContact('call me on 08031234567')).toBe('phone');
    expect(detectContact('6.5244, 3.3792')).toBeNull();
    expect(detectContact('https://www.google.com/maps/search/?api=1&query=6.5244,3.3792')).toBeNull();
    expect(detectContact('Landmark: the yellow gate')).toBeNull();
  });

  it('shows a distance only when both pins exist', () => {
    const home = { latitude: 6.5244, longitude: 3.3792 };
    expect(distanceKm(home, null)).toBeNull();
    expect(distanceKm(null, home)).toBeNull();
    expect(distanceKm(home, home)).toBe(0);
    expect(inspectionOffer(null, 10000)).toEqual({ free: false, label: '₦10,000' });
    expect(inspectionOffer(1.4, 10000)).toEqual({ free: true, label: 'Free, you are within 2 km' });
    expect(inspectionOffer(2, 0)).toEqual({ free: true, label: 'Free, you are within 2 km' });
    expect(inspectionOffer(4.2, 10000).free).toBe(false);
    expect(inspectionOffer(4.2, null).label).toBe('Not priced yet');
    const replacement = { role: 'provider' as const, userId: 'artisan-b', visibleFrom: new Date('2026-12-02T09:00:00Z'), leftAt: null };
    const pin = { id: 'pin', senderId: 'home', type: 'location', visibility: 'all', createdAt: new Date('2026-12-01T09:00:00Z'), content: '6.5244, 3.3792' };
    expect(canSeeMessage(replacement, pin, 'home')).toBe(true);
  });

  it('blocks a phone, flags an unclear line, and lets a price through', () => {
    expect(contactAction('08031234567')).toBe('block');
    expect(contactAction('ada@example.com')).toBe('block');
    expect(contactAction('whatsapp me when you are close')).toBe('flag');
    expect(contactAction('Instagram: Petsworld.ng')).toBe('block');
    expect(contactAction('My WhatsApp handle is @ade_builds')).toBe('block');
    expect(contactAction('@ade_builds')).toBe('block');
    expect(contactAction('Petsworld.ng', 'please share your instagram handle')).toBe('block');
    expect(contactAction('okay', 'please share your instagram handle')).toBe('allow');
    expect(contactAction('The coil is ₦50,000')).toBe('allow');
    expect(contactAction('The pipe is 20 mm')).toBe('allow');
    expect(blocksSplitNumbers('365', ['081', '390'])).toBe(true);
    expect(blocksSplitNumbers('365 and the last one now', ['081', '390'])).toBe(true);
    expect(blocksSplitNumbers('1234567', ['0803'])).toBe(true);
    expect(blocksSplitNumbers('390', ['081'])).toBe(false);
    expect(blocksSplitNumbers('36', ['080', '55'])).toBe(false);
    expect(blocksSplitNumbers('55', ['080'])).toBe(false);
    expect(blocksSplitNumbers('365', ['081', 'see you soon', '390'])).toBe(false);
    expect(blocksSplitNumbers('The pipe is 20 mm', ['081', '390'])).toBe(false);
    expect(blocksSplitNumbers('₦10,000', ['081', '390'])).toBe(false);
    expect(suggestsDecline("I'm busy, I can't take this")).toBe(true);
    expect(suggestsDecline('I can come tomorrow')).toBe(false);
  });

  it('forces an inspection on a hand-written structural quote and keeps one inspection stage', () => {
    const handwritten = withSafetyInspection(normalizeAgreement({
      title: 'Wall repair',
      scope: 'There is a structural crack',
      contractorAmount: 40000,
      stages: [{ name: 'Repair', doneWhen: 'The wall is sound', amount: 40000, duration: '2 days' }],
      inspectionChoice: 'skipped',
    }), 'structural crack');
    expect(handwritten.inspectionChoice).toBe('required');
    const booked = withSingleInspectionStage(handwritten, 10000);
    expect(booked.stages.filter((stage) => /inspect/i.test(stage.name))).toHaveLength(1);
    expect(booked.stages[0].amount).toBe(10000);
    expect(agreementProblems({ ...handwritten, inspectionChoice: 'required', inspectionFee: 0, stages: handwritten.stages })).not.toEqual([]);
  });

  it('closes a silent assignment after 15 minutes and keeps a booked inspection open', () => {
    const joinedAt = new Date(Date.now() - 16 * 60 * 1000);
    expect(providerIsSilent({ joinedAt, lastProviderMessageAt: null, agreementOpen: false })).toBe(true);
    expect(providerIsSilent({ joinedAt, lastProviderMessageAt: new Date(), agreementOpen: false })).toBe(false);
    expect(providerIsSilent({ joinedAt, lastProviderMessageAt: null, inspectionStatus: 'accepted', agreementOpen: false })).toBe(false);
    expect(providerIsSilent({ joinedAt: new Date(), lastProviderMessageAt: null, agreementOpen: false })).toBe(false);
  });

  it('creates a draft project only after both approvals and a verified artisan, then activates once', () => {
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: true, fundingConfirmed: false, projectId: null })).toBe('funding_pending');
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: false, fundingConfirmed: true, projectId: null })).toBe('verification_pending');
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: true, fundingConfirmed: true, projectId: null })).toBe('ready');
    expect(canConvert({ sameVersionApprovedByBoth: true, providerVerified: true, fundingConfirmed: true, projectId: 'project-1' })).toBe('already_active');
  });
});
