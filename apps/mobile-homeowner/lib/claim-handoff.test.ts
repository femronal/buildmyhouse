import { contractorClaimUrl } from './claim-handoff';

describe('contractor claim handoff', () => {
  it('points every kind at the GC app', () => {
    expect(contractorClaimUrl('professional', 'abc')).toBe('https://gc.buildmyhouse.app/claim-listing/abc?kind=professional');
    expect(contractorClaimUrl('artisan', 'abc')).toBe('https://gc.buildmyhouse.app/claim-listing/abc?kind=artisan');
    expect(contractorClaimUrl('vendor', 'a/b')).toBe('https://gc.buildmyhouse.app/claim-listing/a%2Fb?kind=vendor');
  });
});
