import { isNigerianMobile, maskEmail, maskPhone, toE164 } from './phone';

describe('phone helpers', () => {
  it('normalises Nigerian mobiles to E.164', () => {
    expect(toE164('08012345678')).toBe('+2348012345678');
    expect(toE164('+2348012345678')).toBe('+2348012345678');
    expect(toE164('2348012345678')).toBe('+2348012345678');
    expect(isNigerianMobile('07012345678')).toBe(true);
    expect(isNigerianMobile('+14155552671')).toBe(false);
  });

  it('masks contacts for previews', () => {
    expect(maskPhone('08012345678')).toBe('******5678');
    expect(maskEmail('james@example.com')).toBe('j***@example.com');
  });
});
