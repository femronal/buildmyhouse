import { previewLine, shortPreview, stripContacts } from './inbox.preview';

describe('inbox previews', () => {
  it('strips phone numbers and emails', () => {
    expect(stripContacts('Call 08031234567 or ada@example.com')).toBe('Call or');
  });

  it('turns attachments and cards into short text', () => {
    expect(shortPreview('image', 'https://cdn.example/a.jpg')).toBe('Photo');
    expect(shortPreview('video', 'clip.mp4')).toBe('Video');
    expect(shortPreview('file', 'quote.pdf')).toBe('File');
    expect(shortPreview('location', 'Lekki')).toBe('Location');
    expect(shortPreview('card', 'Hi')).toBe('Update');
  });

  it('labels automatic job chat cards as BuildMyHouse', () => {
    expect(previewLine({
      type: 'card',
      content: 'matching',
      senderId: 'home',
      viewerId: 'home',
      homeownerUserId: 'home',
      jobChat: true,
    })).toBe('BuildMyHouse: Update');
  });
});
