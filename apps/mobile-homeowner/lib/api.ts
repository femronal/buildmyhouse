import { getAuthToken, touchAuthActivity } from './auth';
import { friendlyUploadError } from './upload-rules';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (__DEV__ ? 'http://localhost:3001/api' : 'https://api.buildmyhouse.app/api');

async function readBody(response: Response, fallback: string) {
  if (response.ok) {
    void touchAuthActivity();
    return null;
  }
  const error = await response.json().catch(() => ({ message: fallback }));
  const raw = Array.isArray(error?.message) ? error.message.join(' ') : error?.message;
  const err = new Error(raw || fallback);
  (err as Error & { status?: number }).status = response.status;
  throw err;
}

async function getHeaders() {
  const token = await getAuthToken();
  
  return {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
  };
}

export const api = {
  get: async (endpoint: string) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      headers: await getHeaders(),
    });
    
    await readBody(response, 'Failed to fetch data');
    return response.json();
  },

  post: async (endpoint: string, data: any, options?: { headers?: any }) => {
    const isFormData = data instanceof FormData;
    const headers = await getHeaders();
    
    // For FormData, don't set Content-Type (browser will set it with boundary)
    // For JSON, use application/json
    const finalHeaders = isFormData
      ? { ...(headers.Authorization && { Authorization: headers.Authorization }) }
      : headers;

    // Merge with any custom headers
    const mergedHeaders = { ...finalHeaders, ...(options?.headers || {}) };

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: mergedHeaders,
      body: isFormData ? data : JSON.stringify(data),
    });

    if (!response.ok && (isFormData || response.status === 413)) {
      const error = await response.json().catch(() => ({ message: '' }));
      const raw = Array.isArray(error?.message) ? error.message.join(' ') : error?.message;
      throw new Error(friendlyUploadError(new Error(raw || `HTTP ${response.status}`)));
    }
    await readBody(response, 'Failed to create resource');
    return response.json();
  },

  patch: async (endpoint: string, data: any) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'PATCH',
      headers: await getHeaders(),
      body: JSON.stringify(data),
    });

    await readBody(response, 'Failed to update resource');
    return response.json();
  },

  delete: async (endpoint: string) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'DELETE',
      headers: await getHeaders(),
    });

    await readBody(response, 'Failed to delete resource');
    if (response.status === 204) {
      return { message: 'Deleted successfully' };
    }

    // Try to parse JSON, but handle empty responses
    try {
      const text = await response.text();
      return text ? JSON.parse(text) : { message: 'Deleted successfully' };
    } catch {
      return { message: 'Deleted successfully' };
    }
  },
};