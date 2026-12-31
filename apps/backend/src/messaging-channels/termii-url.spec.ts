import { termiiUrl } from './termii-url';

describe('termiiUrl', () => {
  it('never produces /api/api', () => {
    expect(termiiUrl('https://v3.api.termii.com', '/api/sms/send')).toBe('https://v3.api.termii.com/api/sms/send');
    expect(termiiUrl('https://v3.api.termii.com/api', '/api/sms/send')).toBe('https://v3.api.termii.com/api/sms/send');
    expect(termiiUrl('https://v3.api.termii.com/api/', '/api/send/template')).toBe('https://v3.api.termii.com/api/send/template');
  });

  it('requires HTTPS', () => {
    expect(() => termiiUrl('http://v3.api.termii.com', '/api/sms/send')).toThrow(/HTTPS/);
  });
});
