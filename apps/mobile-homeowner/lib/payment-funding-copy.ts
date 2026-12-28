export const PAYMENT_FUNDING_STEP_TITLE = 'Choose how to fund';
export const PAYMENT_FUNDING_STEP_BODY =
  'Fund the whole project at once, or pay each stage before that stage starts.';
export const PAYMENT_FUNDING_FAQ_QUESTION = 'Do I pay everything upfront?';
export const PAYMENT_FUNDING_FAQ_ANSWER =
  "You choose. Fund the whole project at once, or pay stage by stage, with each stage paid before it starts. Either way you see the scope and price first and approve each stage when it's done.";

const PAY_AFTER_EVIDENCE_TITLE = /^pay after evidence$/i;
const RELEASE_AFTER_STAGE = /^release payment only after\b/i;

type ProcessStep = { label: string; title: string; body: string };
type FaqItem = { question: string; answer: string };

function rewriteProcessStep<T extends ProcessStep>(step: T): T {
  const title = String(step.title || '').trim();
  const body = String(step.body || '').trim();
  if (!PAY_AFTER_EVIDENCE_TITLE.test(title) && !RELEASE_AFTER_STAGE.test(body)) return step;
  return {
    ...step,
    title: PAYMENT_FUNDING_STEP_TITLE,
    body: PAYMENT_FUNDING_STEP_BODY,
  };
}

function rewriteFaq<T extends FaqItem>(faq: T): T {
  if (String(faq.question || '').trim() !== PAYMENT_FUNDING_FAQ_QUESTION) return faq;
  return { ...faq, answer: PAYMENT_FUNDING_FAQ_ANSWER };
}

/** Homeowners choose pay-in-full or pay-before-each-stage. CMS pages still store the old template lines. */
export function applyPaymentFundingCopy<
  T extends {
    processSteps?: readonly ProcessStep[];
    faqs?: readonly FaqItem[];
  },
>(content: T): T {
  const processSteps = content.processSteps?.map((step) => rewriteProcessStep(step));
  const faqs = content.faqs?.map((faq) => rewriteFaq(faq));
  if (!processSteps && !faqs) return content;
  return {
    ...content,
    ...(processSteps ? { processSteps } : {}),
    ...(faqs ? { faqs } : {}),
  };
}
