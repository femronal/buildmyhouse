import { checkQuoteLines, numberInSource } from './quote-lines';
import { detectBankAccount, detectContact, contactAction } from './job-chat.policy';
import { inQuietHours, jobChatCandidates, pickCard, projectChatCandidates } from '../next-step/next-step.cards';

describe('quote lines and next-step cards', () => {
  it('keeps only numbers found in the source and flags a mismatched drum line', () => {
    const source = '7DRUM OF GREEN MATT is 50,000×8=350,000\n2DRUM OF WHITE MATT is 50,000×2=100,000\nWORKMANSHIP with ladder =180,000';
    const lines = checkQuoteLines([
      { item: 'Drums of green matt', quantity: 7, unitPrice: 50000, amount: 350000 },
      { item: 'Drums of white matt', quantity: 2, unitPrice: 50000, amount: 100000 },
      { item: 'Workmanship with ladder', quantity: 1, unitPrice: 180000, amount: 180000 },
      { item: 'Invented extra', quantity: 1, unitPrice: 99999, amount: 99999 },
    ], source);
    expect(lines[0].flag).toMatch(/× 8/);
    expect(lines[0].flag).toMatch(/7 drums/i);
    expect(lines[0].ask).toMatch(/7 drums/i);
    expect(lines[1].amount).toBe(100000);
    expect(lines[3].unitPrice).toBeNull();
    expect(lines[3].amount).toBeNull();
    expect(numberInSource(630000, source)).toBe(false);
  });

  it('leaves a missing price blank', () => {
    const lines = checkQuoteLines([{ item: 'Paint', quantity: 2, unitPrice: null, amount: null }], '2 drums of paint');
    expect(lines[0].amount).toBeNull();
    expect(lines[0].flag).toMatch(/fill in this amount/i);
  });

  it('blocks a bank account number and still allows prices', () => {
    expect(detectBankAccount('My account is 0123456789, GTBank')).toBe(true);
    expect(detectContact('My account is 0123456789, GTBank')).toBe('bank');
    expect(contactAction('My account is 0123456789, GTBank')).toBe('block');
    expect(detectContact('The work is ₦350,000')).toBeNull();
    expect(detectContact('Your price ₦630,000')).toBeNull();
    expect(detectBankAccount('350,000')).toBe(false);
  });

  it('picks one card by priority and keeps project reminders once per stage', () => {
    const job = jobChatCandidates({
      side: 'provider',
      moneyCard: true,
      photoQuote: true,
      bothApproved: true,
      hasBankAccount: false,
    });
    expect(pickCard(job)?.cardKey).toBe('money_gc');

    const payout = jobChatCandidates({
      side: 'provider',
      bothApproved: true,
      hasBankAccount: false,
    });
    expect(pickCard(payout)?.cardKey).toBe('payout_account');
    expect(pickCard(jobChatCandidates({ side: 'provider', bothApproved: true, hasBankAccount: true }))).toBeNull();

    const materials = projectChatCandidates({
      side: 'provider',
      stageId: 's1',
      stageNumber: 1,
      stageStatus: 'in_progress',
      hasMaterial: false,
      scopeAgreed: true,
    });
    expect(pickCard(materials)?.cardKey).toBe('add_materials');

    const review = projectChatCandidates({
      side: 'homeowner',
      stageNumber: 1,
      stageStatus: 'pending_homeowner_approval',
    });
    expect(pickCard(review)?.cardKey).toBe('stage_review');

    const fund = projectChatCandidates({
      side: 'homeowner',
      stageNumber: 1,
      stageStatus: 'completed',
      nextStageId: 's2',
      nextStageNumber: 2,
      nextStageFunded: false,
      payByStage: true,
    });
    expect(pickCard(fund)?.cardKey).toBe('fund_next_stage');
    expect(pickCard(projectChatCandidates({
      side: 'homeowner',
      stageNumber: 1,
      stageStatus: 'completed',
      nextStageId: 's2',
      nextStageNumber: 2,
      nextStageFunded: true,
      payByStage: true,
    }))).toBeNull();
  });

  it('treats 9 PM to 7 AM Lagos as quiet hours', () => {
    expect(inQuietHours(new Date('2026-12-29T21:30:00+01:00'))).toBe(true);
    expect(inQuietHours(new Date('2026-12-29T06:30:00+01:00'))).toBe(true);
    expect(inQuietHours(new Date('2026-12-29T10:00:00+01:00'))).toBe(false);
  });
});
