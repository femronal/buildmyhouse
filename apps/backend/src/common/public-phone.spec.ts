import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { BMH_PUBLIC_PHONE, rewritePublicPhoneText, rewritePublicPhoneValue } from './public-phone';

const REPO_ROOT = join(__dirname, '../../../..');
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.next',
  'coverage',
  '.expo',
  'build',
  '.turbo',
]);
const TEXT_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|html|txt|yml|yaml|css|svg)$/i;

const OLD_INTL = ['234', '813', '903', '6559'].join('');
const OLD_LOCAL = ['0', '813', '903', '6559'].join('');
const OLD_NATIONAL = ['813', '903', '6559'].join('');
const OLD_PHONE = new RegExp(
  String.raw`(?:\+?234|0)[\s.-]*813[\s.-]*903[\s.-]*6559|${OLD_INTL}|${OLD_LOCAL}`,
);

const BANK_ACCOUNT_LINES: Record<string, string[]> = {
  'apps/mobile-homeowner/components/PaymentModal.tsx': [`value: '${OLD_NATIONAL}'`],
  'apps/backend/src/contractors/contractors.service.ts': [`doc.text('${OLD_NATIONAL}')`],
  'apps/backend/src/email/email.service.ts': [OLD_NATIONAL],
};

function walk(dir: string, files: string[] = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, files);
    else if (TEXT_EXT.test(entry) || entry === 'h.html') files.push(full);
  }
  return files;
}

describe('public WhatsApp number', () => {
  it('keeps the shared and backend copies on the WhatsApp Business number', () => {
    const shared = readFileSync(join(REPO_ROOT, 'packages/shared-utils/src/public-phone.ts'), 'utf8');
    expect(BMH_PUBLIC_PHONE).toEqual({
      display: '+234 706 993 8300',
      e164: '+2347069938300',
      waMe: '2347069938300',
    });
    expect(shared).toContain("display: '+234 706 993 8300'");
    expect(shared).toContain("e164: '+2347069938300'");
    expect(shared).toContain("waMe: '2347069938300'");
  });

  it('rewrites the old public phone and leaves the bank account number alone', () => {
    const oldPhone = ['+234', '813', '903', '6559'].join('');
    expect(rewritePublicPhoneText(`Phone: ${oldPhone}`)).toBe(
      'Chat with us on WhatsApp: +234 706 993 8300',
    );
    expect(rewritePublicPhoneText(`Account number ${OLD_NATIONAL}`)).toBe(
      `Account number ${OLD_NATIONAL}`,
    );
    const publishedAt = new Date('2026-01-01T00:00:00.000Z');
    const rewritten = rewritePublicPhoneValue({
      publishedAt,
      body: `Phone: ${oldPhone}`,
    });
    expect(rewritten.publishedAt).toBe(publishedAt);
    expect(rewritten.body).toBe('Chat with us on WhatsApp: +234 706 993 8300');
  });

  it('does not bring the old public phone number back', () => {
    const leftovers: string[] = [];
    for (const file of walk(REPO_ROOT)) {
      const rel = relative(REPO_ROOT, file);
      if (rel === 'apps/backend/src/common/public-phone.spec.ts') continue;
      const text = readFileSync(file, 'utf8');
      if (OLD_PHONE.test(text)) leftovers.push(`${rel}: old phone number`);
      if (!text.includes(OLD_NATIONAL)) continue;
      let remainder = text;
      for (const allowed of BANK_ACCOUNT_LINES[rel] || []) {
        remainder = remainder.split(allowed).join('');
      }
      if (remainder.includes(OLD_NATIONAL)) leftovers.push(`${rel}: ${OLD_NATIONAL} outside the bank account`);
    }
    expect(leftovers).toEqual([]);
  });
});
