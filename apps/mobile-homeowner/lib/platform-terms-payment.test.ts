import { PLATFORM_TERMS_SECTIONS } from '@buildmyhouse/shared-utils';

describe('terms payment flow', () => {
  const all = PLATFORM_TERMS_SECTIONS.map((s) => s.title + '\n' + s.body).join('\n');

  it('does not say the homeowner always funds 100% up front', () => {
    expect(all).not.toMatch(/funds 100% of the agreed total/i);
    expect(all).not.toMatch(/funds BuildMyHouse once/i);
  });

  it('says the homeowner chooses stage by stage or the whole amount', () => {
    const hits = all.match(/[Tt]he homeowner chooses how to fund the project\./g) || [];
    expect(hits.length).toBe(2);
    expect(all).toContain('After the quote is signed, the homeowner chooses how to fund the project.');
    expect(all).toContain('paying for each stage before that stage starts');
    expect(all).toContain('fund the whole agreed project amount at once');
  });

  it('keeps the neighbouring sentences unchanged', () => {
    expect(all).toContain('That payment is not a payment to the contractor.');
    expect(all).toContain('That is not a payment into the contractor account.');
  });
});
