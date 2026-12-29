const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /(?:\+\d[\d\s().-]{7,}\d|\b0[7-9][\d\s().-]{8,}\d\b|\b234[7-9]\d{8,9}\b)/g;

export function stripContacts(value: string) {
  return String(value || '')
    .replace(EMAIL, '')
    .replace(PHONE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function shortPreview(type: string, content: string) {
  if (type === 'image') return 'Photo';
  if (type === 'video') return 'Video';
  if (type === 'file') return 'File';
  if (type === 'location') return 'Location';
  if (type === 'card' || type === 'system') return 'Update';
  const clean = stripContacts(content);
  if (!clean) return 'Update';
  return clean.length > 80 ? `${clean.slice(0, 77).trim()}...` : clean;
}

export function previewLine(input: {
  type: string;
  content: string;
  senderId: string;
  viewerId: string;
  homeownerUserId?: string | null;
  jobChat?: boolean;
}) {
  const body = shortPreview(input.type, input.content);
  const fromBuildMyHouse = Boolean(input.jobChat && (input.type === 'card' || input.type === 'system'));
  if (fromBuildMyHouse) return `BuildMyHouse: ${body}`;
  if (input.senderId === input.viewerId) return `You: ${body}`;
  return body;
}
