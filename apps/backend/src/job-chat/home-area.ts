import { NIGERIA_STATES, POPULAR_AREA_ALIASES } from '../common/nigeria-lgas';
import { canonicalDirectoryState } from '../common/nigeria-directory-location';

const JOB_WORDS = /\b(leak|leaking|tap|fix|repair|broken|paint|painting|roof|wire|wiring|socket|generator|build|renovat|photo|picture)\b/i;
const CHAT_WORDS = /^(ok|okay|yes|no|thanks|thank you|hello|hi|fine|sure|done|today|tomorrow|please|wait|soon|now)$/i;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentions(text: string, name: string) {
  return new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').test(text);
}

export function titleFromHomeStart(text: string, hasPhoto: boolean) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return hasPhoto ? 'New job from a photo' : 'New job';
  return clean.length > 48 ? `${clean.slice(0, 45).trim()}...` : clean;
}

export function parseAreaAnswer(text: string): { city: string; state: string } | null {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;

  let state = '';
  if (/\b(abuja|fct|federal capital territory)\b/i.test(raw)) state = 'FCT';
  for (const name of NIGERIA_STATES) {
    if (name === 'FCT') continue;
    if (mentions(raw, name)) {
      state = name;
      break;
    }
  }

  let city = '';
  for (const [areaState, aliases] of Object.entries(POPULAR_AREA_ALIASES)) {
    for (const item of aliases) {
      if (mentions(raw, item.area)) {
        city = item.area;
        state = state || areaState;
      }
    }
  }

  const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const maybeState = canonicalDirectoryState(parts[parts.length - 1]);
    if (maybeState) {
      state = maybeState;
      const prefix = parts.slice(0, -1).join(', ');
      if (!city && prefix.split(' ').length <= 4 && prefix.length <= 40 && !JOB_WORDS.test(prefix) && !CHAT_WORDS.test(prefix)) {
        city = prefix;
      }
    }
  }

  if (!city && !state) {
    const words = raw.split(' ');
    if (words.length <= 4 && raw.length <= 40 && !JOB_WORDS.test(raw) && !CHAT_WORDS.test(raw)) city = raw;
    else return null;
  }

  if (city && state && city.toLowerCase() === state.toLowerCase()) city = '';
  if (!city && !state) return null;
  return { city, state };
}
