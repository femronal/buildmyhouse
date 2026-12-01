import { listingManagePath } from './listing-welcome';

describe('listing manage paths', () => {
  it('sends professional and shop management to the GC app', () => {
    expect(listingManagePath('professional')).toBe('https://gc.buildmyhouse.app/contractor/professional-listing');
    expect(listingManagePath('vendor')).toBe('https://gc.buildmyhouse.app/vendor/manage');
  });
});