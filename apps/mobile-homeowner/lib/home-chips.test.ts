import { chatBackHref, fillChip, jobChatStatusLabel } from './home-chips';

describe('home chips and labels', () => {
  it('fills an empty box and does not wipe details the homeowner already wrote', () => {
    expect(fillChip('', 'Plumbing')).toBe('Plumbing. ');
    expect(fillChip('Plumbing. ', 'Electrical')).toBe('Electrical. ');
    expect(fillChip('Plumbing. The kitchen tap is leaking', 'Electrical')).toBe('Plumbing. The kitchen tap is leaking');
  });

  it('uses Waiting to start for a new job and Finding an artisan only for replacement', () => {
    expect(jobChatStatusLabel('awaiting_participant')).toBe('Waiting to start');
    expect(jobChatStatusLabel('finding_replacement')).toBe('Finding an artisan');
  });

  it('sends Back to Home or Chats when the chat was opened from there', () => {
    expect(chatBackHref('home', '/job-chats')).toBe('/(tabs)/home');
    expect(chatBackHref('chats', '/(tabs)/home')).toBe('/(tabs)/chats');
  });
});
