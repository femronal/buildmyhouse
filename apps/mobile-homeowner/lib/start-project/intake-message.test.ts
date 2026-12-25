import { START_PATHS } from '@/lib/start-project/flow';
import { buildStartIntakeMessage, isJunkStartNote, isValidStartEmail } from '@/lib/start-project/intake-message';

describe('start intake message', () => {
  const answers = {
    type: 'plumbing',
    urgency: 'this-month',
    state: 'abuja',
    access: 'family',
    'visit-time': 'afternoon',
    'visit-day': 'tomorrow',
    note: 'nothing',
  };

  it('requires a valid email', () => {
    expect(isValidStartEmail('james@example.com')).toBe(true);
    expect(isValidStartEmail('james@example')).toBe(false);
  });

  it('drops a junk note and keeps the readable summary', () => {
    expect(isJunkStartNote('nothing')).toBe(true);
    expect(buildStartIntakeMessage(START_PATHS.repair, answers)).toBe(
      'Plumbing. Within a month. Abuja FCT. Access: Family or caretaker. Visit: Tomorrow, Afternoon.',
    );
  });

  it('keeps a real note above the summary', () => {
    expect(
      buildStartIntakeMessage(START_PATHS.repair, {
        ...answers,
        note: 'The kitchen tap will not stop dripping.',
      }),
    ).toBe(
      'The kitchen tap will not stop dripping.\n\nPlumbing. Within a month. Abuja FCT. Access: Family or caretaker. Visit: Tomorrow, Afternoon.',
    );
  });
});
