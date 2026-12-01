import { startRouteFor } from './role-routing';

describe('start route', () => {
  it('sends a vendor to shop management even before profile setup', () => {
    expect(startRouteFor({ role: 'vendor', profileSetupCompleted: false })).toBe('/vendor/manage');
  });

  it('sends a new contractor through onboarding', () => {
    expect(startRouteFor({ role: 'general_contractor', profileSetupCompleted: false })).toBe('/contractor/onboarding');
  });

  it('sends a set-up contractor to the dashboard', () => {
    expect(startRouteFor({ role: 'general_contractor', profileSetupCompleted: true })).toBe('/contractor/gc-dashboard');
  });
});
