import { API_BASE_URL } from '@/lib/api';
import { getAuthToken } from '@/lib/auth';

async function parse(response: Response, fallback: string) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(body.message) ? body.message[0] : body.message;
    const error = new Error(message || fallback) as Error & { code?: string };
    error.code = body.code;
    throw error;
  }
  return body;
}

export async function reminderPreview(token: string) {
  const response = await fetch(`${API_BASE_URL}/reminder-links/${token}`);
  return parse(response, 'This link is not valid.');
}

export async function openReminderLink(token: string, deviceSecret: string) {
  const auth = await getAuthToken();
  const response = await fetch(`${API_BASE_URL}/reminder-links/${token}/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: JSON.stringify({ deviceSecret }),
  });
  return parse(response, 'Could not open this chat.');
}

export async function reopenReminderLink(token: string, deviceSecret: string) {
  const response = await fetch(`${API_BASE_URL}/reminder-links/${token}/reopen`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret }),
  });
  return parse(response, 'Enter the code we send you to open this chat.');
}

export async function reminderVerificationOptions(token: string, deviceSecret: string) {
  const response = await fetch(`${API_BASE_URL}/reminder-links/${token}/verification/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret }),
  });
  return parse(response, 'Could not open this link.');
}

export async function sendReminderVerification(token: string, deviceSecret: string, channel: string, phone?: string, name?: string) {
  const response = await fetch(`${API_BASE_URL}/reminder-links/${token}/verification/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret, channel, phone, name }),
  });
  return parse(response, 'The code was not sent. Try again.');
}

export async function reminderVerificationStatus(token: string, deviceSecret: string, challengeId: string) {
  const response = await fetch(`${API_BASE_URL}/reminder-links/${token}/verification/status?deviceSecret=${encodeURIComponent(deviceSecret)}&challengeId=${encodeURIComponent(challengeId)}`);
  return parse(response, 'Could not check the code.');
}

export async function verifyReminderLink(token: string, deviceSecret: string, challengeId: string, code: string) {
  const response = await fetch(`${API_BASE_URL}/reminder-links/${token}/verification/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret, challengeId, code }),
  });
  return parse(response, 'That code did not work.');
}
