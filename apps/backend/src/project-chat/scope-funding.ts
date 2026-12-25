import { canStartStage, isPaymentModel, netReceived } from '../projects/payment-model';

export type ScopeStage = {
  id: string;
  order: number;
  estimatedCost?: number | null;
  depositDue?: number | null;
  status?: string | null;
  projectContractorId?: string | null;
};

export type ScopePayment = {
  stageId?: string | null;
  status?: string | null;
  amount?: number | null;
};

export function stagesForScope(
  stages: ScopeStage[],
  contractorId: string,
  isPrimary: boolean,
): ScopeStage[] {
  return stages
    .filter((stage) => stage.projectContractorId === contractorId || (isPrimary && !stage.projectContractorId))
    .sort((left, right) => Number(left.order || 0) - Number(right.order || 0));
}

export function scopeFirstStageFunded(input: {
  isPrimary: boolean;
  paymentModel?: string | null;
  stages: ScopeStage[];
  payments: ScopePayment[];
  totalPayable?: number;
}): boolean {
  const stages = [...input.stages].sort((left, right) => Number(left.order || 0) - Number(right.order || 0));
  const first = stages[0];
  if (!first) return false;
  const completed = (input.payments || []).filter((payment) => String(payment.status || '').toLowerCase() === 'completed');
  if (completed.some((payment) => payment.stageId === first.id)) return true;
  if (!input.isPrimary) return false;

  const received = netReceived(input.payments);
  if (isPaymentModel(input.paymentModel)) {
    const deposits = stages.map((stage) => Number(stage.depositDue ?? stage.estimatedCost) || 0);
    const totalPayable = Number(input.totalPayable) || deposits.reduce((sum, value) => sum + value, 0);
    return canStartStage({
      paymentModel: input.paymentModel,
      stageIndex: 0,
      totalPayable,
      stageDeposits: deposits,
      received,
    });
  }
  return completed.some((payment) => !payment.stageId);
}
