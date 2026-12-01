import { readFileSync } from 'fs';
import { join } from 'path';
import { claimUrl } from './claim-urls';
import { WeeklyReportService } from '../admin/weekly-report.service';
import { lagosWeekFromIso } from '../admin/lagos-week';

describe('claim urls', () => {
  it('builds a GC claim link for each kind and encodes the token', () => {
    const config = { get: (key: string) => (key === 'CONTRACTOR_APP_URL' ? 'https://gc.example.test' : undefined) };
    expect(claimUrl('professional', 'a/b', config)).toBe('https://gc.example.test/claim-listing/a%2Fb?kind=professional');
    expect(claimUrl('artisan', 'plain', config)).toBe('https://gc.example.test/claim-listing/plain?kind=artisan');
    expect(claimUrl('vendor', 'shop', config)).toBe('https://gc.example.test/claim-listing/shop?kind=vendor');
  });
});

describe('weekly report listing claims', () => {
  it('counts listing-claim signups apart from homeowners', async () => {
    const counts: any[] = [];
    const prisma = new Proxy({
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ finished_at: new Date('2020-01-01') }]),
    }, {
      get(target, prop: string) {
        if (prop in target) return (target as any)[prop];
        return {
          findMany: jest.fn().mockResolvedValue([]),
          count: jest.fn(async ({ where } = { where: {} }) => {
            counts.push(where);
            return where?.signupSource === 'listing_claim' ? 3 : 1;
          }),
        };
      },
    });
    const service = new WeeklyReportService(
      prisma as any,
      { adminListUnverifiedGCs: jest.fn().mockResolvedValue([]) } as any,
      { scanMissingPlanFiles: jest.fn().mockResolvedValue([]) } as any,
    );
    const report = await service.buildReport(lagosWeekFromIso('2026-10-05'));
    const lines = report.sections.flatMap((section) => section.lines);
    expect(lines.find((line) => line.key === 'signups_listing_claim')?.value).toBe(3);
    const homeownerWhere = counts.find((where) => where?.AND);
    expect(JSON.stringify(homeownerWhere)).toContain('listing_claim');
    expect(lines.find((line) => line.key === 'signups_homeowner')).toBeTruthy();
  });
});

describe('signup source migration', () => {
  it('does not name an email address or update role or verified', () => {
    const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261130090000_signup_source/migration.sql'), 'utf8');
    expect(sql).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const updates = sql.match(/UPDATE[\s\S]*?;/g) || [];
    expect(updates.length).toBeGreaterThan(0);
    for (const statement of updates) {
      const setClause = statement.split(/where/i)[0];
      expect(setClause).not.toMatch(/"role"/);
      expect(setClause.toLowerCase()).not.toMatch(/verified/);
    }
  });
});
