import { parseAreaAnswer, titleFromHomeStart } from './home-area';

describe('home area answers', () => {
  it('makes a short title from the first message', () => {
    expect(titleFromHomeStart('The kitchen tap has been leaking since last week', false)).toContain('kitchen tap');
    expect(titleFromHomeStart('', true)).toBe('New job from a photo');
  });

  it('reads area and state from a chat answer', () => {
    expect(parseAreaAnswer('Lekki, Lagos')).toEqual({ city: 'Lekki', state: 'Lagos' });
    expect(parseAreaAnswer('Lagos')).toEqual({ city: '', state: 'Lagos' });
    expect(parseAreaAnswer('Gwarinpa')).toEqual({ city: 'Gwarinpa', state: 'FCT' });
  });

  it('does not treat a normal chat reply as an area', () => {
    expect(parseAreaAnswer('okay')).toBeNull();
    expect(parseAreaAnswer('The kitchen tap is still leaking')).toBeNull();
    expect(parseAreaAnswer('The kitchen tap is leaking, Lagos')).toEqual({ city: '', state: 'Lagos' });
  });
});
