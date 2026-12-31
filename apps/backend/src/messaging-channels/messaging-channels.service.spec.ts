import { MessagingChannelsService } from './messaging-channels.service';

describe('messaging channels', () => {
  const prisma: any = {
    whatsAppRecipient: { findUnique: jest.fn(), update: jest.fn(), count: jest.fn(), upsert: jest.fn() },
    channelUsageCounter: { upsert: jest.fn() },
  };
  const email = { send: jest.fn() };
  const termii = {
    whatsappReady: jest.fn(() => false),
    smsReady: jest.fn(() => false),
    reminderReady: jest.fn(() => false),
    sendWhatsAppCode: jest.fn(),
    sendSms: jest.fn(),
    sendWhatsAppReminder: jest.fn(),
  };
  const service = new MessagingChannelsService(prisma, email as never, termii as never);

  it('never calls Termii for a UK or US number', async () => {
    await expect(service.sendWhatsAppCode('+447911123456', '123456')).resolves.toMatchObject({ ok: false, error: 'not_nigerian' });
    await expect(service.sendSms('+14155552671', 'code')).resolves.toMatchObject({ ok: false, error: 'not_nigerian' });
    expect(termii.sendWhatsAppCode).not.toHaveBeenCalled();
    expect(termii.sendSms).not.toHaveBeenCalled();
  });

  it('hides phone options when Termii is not configured', () => {
    expect(service.phoneChannelsAvailable()).toEqual({ whatsapp: false, sms: false });
  });
});
