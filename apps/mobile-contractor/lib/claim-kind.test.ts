import { claimEndpoints, parseClaimKind } from './claim-kind';

describe('claim kind', () => {
  it('defaults a missing or unknown kind to artisan', () => {
    expect(parseClaimKind(undefined)).toBe('artisan');
    expect(parseClaimKind('nope')).toBe('artisan');
  });

  it('maps a shop claim to the vendor path', () => {
    expect(claimEndpoints('vendor', 'tok')).toBe('/vendors/claim/tok');
  });
});
