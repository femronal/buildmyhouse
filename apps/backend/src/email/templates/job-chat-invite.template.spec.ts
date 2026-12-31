import { renderAdminWaitingEmail, renderArtisanJobEmail } from './job-chat-invite.template';

describe('job chat invite emails', () => {
  it('builds the artisan assignment email from the job brief', () => {
    const mail = renderArtisanJobEmail({
      artisanName: 'Tunde Bakare',
      trade: 'plumber',
      title: 'Leaking kitchen tap',
      area: 'Surulere, Lagos',
      homeownerWords: 'The kitchen tap has been leaking for two weeks and the cabinet under it is swollen.',
      photoCount: 1,
      link: 'https://gc.buildmyhouse.app/j/example',
    });

    expect(mail.subject).toContain('Leaking kitchen tap');
    expect(mail.html).toContain('Hello Tunde, a homeowner near you needs a plumber');
    expect(mail.html).toContain('Open this link and enter the code we send you');
    expect(mail.html).toContain('This link is only for you');
    expect(mail.html).toContain('Open it within 7 days');
    expect(mail.text).toContain('1 photo in the chat');
  });

  it('builds the admin waiting email with the job chat link', () => {
    const mail = renderAdminWaitingEmail({
      homeownerName: 'James Ade',
      title: 'Plumbing repair',
      area: 'Yaba, Lagos',
      link: 'https://admin.buildmyhouse.app/job-chats/job-1',
    });

    expect(mail.subject).toContain('Plumbing repair');
    expect(mail.html).toContain('A homeowner is waiting for an artisan');
    expect(mail.html).toContain('https://admin.buildmyhouse.app/job-chats/job-1');
  });
});
