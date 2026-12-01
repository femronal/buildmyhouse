const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (__DEV__ ? 'http://localhost:3001/api' : 'https://api.buildmyhouse.app/api');

export type PublicVendorCategory = {
  slug: string;
  label: string;
  group: string | null;
  groupSlug: string | null;
  vendorCount: number;
};

export async function fetchPublicVendorCategories(includeEmpty = false): Promise<PublicVendorCategory[]> {
  const response = await fetch(`${API_BASE_URL}/vendors/categories${includeEmpty === true ? '?includeEmpty=1' : ''}`);
  if (!response.ok) return [];
  const payload = (await response.json()) as PublicVendorCategory[];
  if (!Array.isArray(payload)) return [];
  return includeEmpty === true ? payload : payload.filter((item) => item.vendorCount > 0);
}

export const VENDOR_STATE_FILTERS: Array<{ label: string; stateKey: string }> = [
  { label: 'Lagos', stateKey: 'ng-lagos' },
  { label: 'Ogun', stateKey: 'ng-ogun' },
  { label: 'Abuja (FCT)', stateKey: 'ng-fct' },
  { label: 'Edo', stateKey: 'ng-edo' },
];
