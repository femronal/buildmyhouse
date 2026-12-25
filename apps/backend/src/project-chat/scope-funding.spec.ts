import { scopeFirstStageFunded, stagesForScope } from './scope-funding';

describe('scope funding', () => {
  const first = { id: 's1', order: 1, estimatedCost: 100000, depositDue: 130000, projectContractorId: 'gc' };
  const second = { id: 's2', order: 2, estimatedCost: 50000, depositDue: 65000, projectContractorId: 'gc' };
  const lawyer = { id: 'l1', order: 3, estimatedCost: 80000, depositDue: 104000, projectContractorId: 'lawyer' };

  it('unlocks a scope when that first stage has a completed payment', () => {
    expect(scopeFirstStageFunded({
      isPrimary: false,
      stages: [lawyer],
      payments: [{ stageId: 'l1', status: 'completed', amount: 104000 }],
    })).toBe(true);
  });

  it('does not unlock a scope because another scope was funded', () => {
    expect(scopeFirstStageFunded({
      isPrimary: false,
      stages: [lawyer],
      payments: [{ stageId: 's1', status: 'completed', amount: 130000 }],
    })).toBe(false);
  });

  it('uses the existing pay in full records for the primary scope', () => {
    expect(scopeFirstStageFunded({
      isPrimary: true,
      paymentModel: 'pay_in_full',
      stages: [first, second],
      payments: [{ stageId: null, status: 'completed', amount: 195000 }],
      totalPayable: 195000,
    })).toBe(true);
  });

  it('uses the existing first stage deposit for pay by stage', () => {
    expect(scopeFirstStageFunded({
      isPrimary: true,
      paymentModel: 'pay_by_stage',
      stages: [first, second],
      payments: [{ stageId: 's1', status: 'completed', amount: 130000 }],
      totalPayable: 195000,
    })).toBe(true);
  });

  it('keeps primary stages that were never tagged', () => {
    expect(stagesForScope([
      { id: 'old', order: 1 },
      lawyer,
    ], 'gc', true).map((stage) => stage.id)).toEqual(['old']);
  });
});
