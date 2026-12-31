import { API_BASE_URL } from '@/lib/api';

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

export function isCodeRequired(error: unknown) {
  return Boolean(error && typeof error === 'object' && ((error as { code?: string }).code === 'CODE_REQUIRED' || String((error as Error).message || '').includes('Enter the code')));
}

export async function jobVerificationOptions(token: string, deviceSecret: string) {
  const response = await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/verification/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret }),
  });
  return parse(response, 'Could not open this link.');
}

export async function sendJobVerification(token: string, deviceSecret: string, channel: string, phone?: string, name?: string) {
  const response = await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/verification/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret, channel, phone, name }),
  });
  return parse(response, 'The code was not sent. Try again.');
}

export async function jobVerificationStatus(token: string, deviceSecret: string, challengeId: string) {
  const response = await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/verification/status?deviceSecret=${encodeURIComponent(deviceSecret)}&challengeId=${encodeURIComponent(challengeId)}`);
  return parse(response, 'Could not check the code.');
}

export async function verifyJobInvitation(token: string, deviceSecret: string, challengeId: string, code: string, auth?: string | null) {
  const response = await fetch(`${API_BASE_URL}/job-chats/invitations/${token}/verification/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: JSON.stringify({ deviceSecret, challengeId, code }),
  });
  return parse(response, 'That code is not right.');
}

export async function signInVerificationOptions(token: string, deviceSecret: string) {
  const response = await fetch(`${API_BASE_URL}/job-chats/sign-in/${token}/verification/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret }),
  });
  return parse(response, 'Could not open this link.');
}

export async function sendSignInVerification(token: string, deviceSecret: string, channel: string, phone?: string, name?: string) {
  const response = await fetch(`${API_BASE_URL}/job-chats/sign-in/${token}/verification/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret, channel, phone, name }),
  });
  return parse(response, 'The code was not sent. Try again.');
}

export async function signInVerificationStatus(token: string, deviceSecret: string, challengeId: string) {
  const response = await fetch(`${API_BASE_URL}/job-chats/sign-in/${token}/verification/status?deviceSecret=${encodeURIComponent(deviceSecret)}&challengeId=${encodeURIComponent(challengeId)}`);
  return parse(response, 'Could not check the code.');
}

export async function verifySignIn(token: string, deviceSecret: string, challengeId: string, code: string) {
  const response = await fetch(`${API_BASE_URL}/job-chats/sign-in/${token}/verification/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceSecret, challengeId, code }),
  });
  return parse(response, 'That code is not right.');
}
