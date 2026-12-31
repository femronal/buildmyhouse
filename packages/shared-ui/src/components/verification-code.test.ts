import { codeScreenLine, destinationLine, isNigerianLocalNumber, keepCodeDigits, sendButtonLabel } from './verification-code';

describe('verification code helpers', () => {
  it('defaults Nigerian copy to WhatsApp and keeps leading zeros', () => {
    expect(sendButtonLabel('whatsapp')).toBe('Send code on WhatsApp');
    expect(destinationLine('whatsapp', { defaultChannel: 'whatsapp', channels: ['whatsapp'], maskedPhone: '******5678', maskedEmail: null, useNigerianNumber: false, needsPhone: false })).toContain('ending 5678');
    expect(keepCodeDigits('012345')).toBe('012345');
    expect(keepCodeDigits('12 34 56 78')).toBe('123456');
  });

  it('uses email for foreign contacts and accepts only Nigerian numbers', () => {
    expect(sendButtonLabel('email')).toBe('Send code by email');
    expect(isNigerianLocalNumber('08012345678')).toBe(true);
    expect(isNigerianLocalNumber('+14155552671')).toBe(false);
    expect(codeScreenLine('sms', true)).toBe('We also sent the same code to you by SMS.');
  });
});
