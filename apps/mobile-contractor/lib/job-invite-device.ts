import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_PREFIX = 'bmh.jobInvite.device.';
const JOB_PREFIX = 'bmh.jobInvite.job.';
const LINK_PREFIX = 'bmh.jobInvite.link.';

function randomSecret() {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function readOrCreate(key: string) {
  try {
    const existing = await AsyncStorage.getItem(key);
    if (existing && existing.length >= 32) return existing;
    const created = randomSecret();
    await AsyncStorage.setItem(key, created);
    const check = await AsyncStorage.getItem(key);
    if (check !== created) throw new Error('storage');
    return created;
  } catch {
    throw new Error('Open this link in Chrome or Safari.');
  }
}

export async function jobInviteDeviceSecret(token: string) {
  return readOrCreate(`${TOKEN_PREFIX}${token}`);
}

export async function jobChatDeviceSecret(jobChatId: string) {
  return readOrCreate(`${JOB_PREFIX}${jobChatId}`);
}

export async function rememberJobChatDevice(jobChatId: string, secret: string) {
  if (!jobChatId || !secret) return;
  await AsyncStorage.setItem(`${JOB_PREFIX}${jobChatId}`, secret);
}

export async function storedJobChatDeviceSecret(jobChatId: string) {
  try {
    const existing = await AsyncStorage.getItem(`${JOB_PREFIX}${jobChatId}`);
    return existing && existing.length >= 32 ? existing : null;
  } catch {
    return null;
  }
}

export async function rememberJobChatLink(jobChatId: string, token: string) {
  if (!jobChatId || !token) return;
  await AsyncStorage.setItem(`${LINK_PREFIX}${jobChatId}`, token);
}

export async function storedJobChatLink(jobChatId: string) {
  try {
    const existing = await AsyncStorage.getItem(`${LINK_PREFIX}${jobChatId}`);
    return existing || null;
  } catch {
    return null;
  }
}
