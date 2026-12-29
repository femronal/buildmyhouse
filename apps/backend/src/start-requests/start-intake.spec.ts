import {
  buildStartIntakeMessage,
  isJunkStartNote,
  isValidStartEmail,
  matchingCardCopy,
  photoNudgeCopy,
  startIntakeTitle,
  whatsappFallbackDue,
} from './start-intake';

describe('start intake', () => {
  const repair = {
    type: 'Plumbing',
    urgency: 'Within a month',
    state: 'Abuja FCT',
    access: 'Family or caretaker',
    'visit-day': 'Tomorrow',
    'visit-time': 'Afternoon',
  };

  it('requires a real email address', () => {
    expect(isValidStartEmail('james@example.com')).toBe(true);
    expect(isValidStartEmail('james')).toBe(false);
    expect(isValidStartEmail('')).toBe(false);
  });

  it('treats empty and junk notes as no note', () => {
    expect(isJunkStartNote('')).toBe(true);
    expect(isJunkStartNote('nothing')).toBe(true);
    expect(isJunkStartNote('Nothing.')).toBe(true);
    expect(isJunkStartNote('Kitchen sink leaking')).toBe(false);
  });

  it('uses only the summary when the note is junk', () => {
    expect(buildStartIntakeMessage('repair', repair, 'nothing')).toBe(
      'Plumbing. Within a month. Abuja FCT. Access: Family or caretaker. Visit: Tomorrow, Afternoon.',
    );
  });

  it('puts a real note above the summary', () => {
    expect(buildStartIntakeMessage('repair', repair, 'The kitchen tap will not stop dripping.')).toBe(
      'The kitchen tap will not stop dripping.\n\nPlumbing. Within a month. Abuja FCT. Access: Family or caretaker. Visit: Tomorrow, Afternoon.',
    );
  });

  it('names the job from the repair type', () => {
    expect(startIntakeTitle('repair', repair)).toBe('Plumbing repair');
  });

  it('writes the matching card with the homeowner first name', () => {
    expect(matchingCardCopy('James Okonkwo').title).toBe("Hi James, we're matching you with a nearby artisan.");
    expect(matchingCardCopy('James Okonkwo').body).toBe("We'll message you in this chat.");
    expect(matchingCardCopy('James Okonkwo', true).body).toContain('Which area and state is the property in?');
  });

  it('nudges the homeowner to add photos and videos with the attach button', () => {
    expect(photoNudgeCopy().title).toContain('pictures and videos of the property');
    expect(photoNudgeCopy().action).toBe('Tap + to add them');
  });

  it('shows the WhatsApp fallback only after the delay and only with no artisan', () => {
    const created = new Date('2026-12-24T10:00:00.000Z');
    expect(whatsappFallbackDue(created, false, created.getTime() + 9 * 60 * 1000)).toBe(false);
    expect(whatsappFallbackDue(created, false, created.getTime() + 10 * 60 * 1000)).toBe(true);
    expect(whatsappFallbackDue(created, true, created.getTime() + 20 * 60 * 1000)).toBe(false);
  });
});
