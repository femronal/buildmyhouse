// Formatting utilities
export const formatCurrency = (amount: number, currency: string = 'USD'): string => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(amount);
};

export const formatDate = (date: Date | string): string => {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
};

// Validation utilities
export const validateEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

export const validatePhone = (phone: string): boolean => {
  const phoneRegex = /^\+?[\d\s-()]+$/;
  return phoneRegex.test(phone) && phone.replace(/\D/g, '').length >= 10;
};

// Calculation utilities
export const calculateProgress = (completed: number, total: number): number => {
  if (total === 0) return 0;
  return Math.round((completed / total) * 100);
};

export const calculateRemaining = (budget: number, spent: number): number => {
  return Math.max(0, budget - spent);
};

export { formatContractorRating } from './contractor-rating';

export {
  PLATFORM_TERMS_LAST_UPDATED,
  PLATFORM_TERMS_SECTIONS,
  PLATFORM_TERMS_CONTRACTOR_SECTIONS,
  type PlatformTermsSection,
} from './platform-terms';

export { LEGAL_OPERATOR_LINE } from './legal-entity';

export { BMH_PUBLIC_PHONE } from './public-phone';

export { startFreshWebBuildWatch } from './fresh-web-build';

export {
  NIGERIA_STATES,
  NIGERIA_STATE_LGAS,
  POPULAR_AREA_ALIASES,
  areasForState,
  resolvePopularAreaToLga,
  isValidStateLga,
  composeLocationLabel,
  parseLocationToStateLga,
  normalizeLocationText,
  type NigeriaStateWithLgas,
} from './nigeria-lgas';

