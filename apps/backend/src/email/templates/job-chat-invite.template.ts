function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const CONTRACTOR_EMAIL_CODE = 'CONTRACTOR_EMAIL';
export const CONTRACTOR_EMAIL_LINE =
  "This email is already used for a general contractor account. Use another email that is not linked to that contractor account.";

export function renderArtisanJobEmail(params: {
  artisanName: string;
  trade: string;
  title: string;
  area: string;
  homeownerWords: string;
  photoCount: number;
  link: string;
}) {
  const first = params.artisanName.trim().split(/\s+/)[0] || 'there';
  const trade = params.trade.trim() || 'artisan';
  const photos = params.photoCount === 1 ? '1 photo in the chat' : `${params.photoCount} photos in the chat`;
  const words = params.homeownerWords.trim();
  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f6f6f7;font-family:Arial,sans-serif;color:#111111;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #ececec;">
    <div style="padding:20px 24px 12px 24px;">
      <p style="margin:0;font-size:13px;letter-spacing:0.08em;font-weight:700;">BUILDMYHOUSE</p>
      <div style="height:4px;background:#c6f25a;margin-top:12px;border-radius:999px;"></div>
    </div>
    <div style="padding:8px 24px 28px 24px;">
      <h1 style="margin:16px 0 0 0;font-size:28px;line-height:34px;">Hello ${escapeHtml(first)}, a homeowner near you needs a ${escapeHtml(trade)}</h1>
      <p style="margin:16px 0 0 0;font-size:15px;line-height:22px;color:#333333;">BuildMyHouse has a job for you. Open the job chat to see the details and talk to the homeowner.</p>
      <div style="margin-top:20px;padding:16px;border:1px solid #ececec;border-radius:16px;background:#fafafa;">
        <p style="margin:0;font-size:11px;letter-spacing:0.08em;color:#737373;font-weight:700;">THE JOB</p>
        <p style="margin:8px 0 0 0;font-size:18px;font-weight:700;">${escapeHtml(params.title)}</p>
        <p style="margin:4px 0 0 0;font-size:14px;color:#525252;">${escapeHtml(params.area)}</p>
        ${words ? `<p style="margin:12px 0 0 0;font-size:14px;line-height:20px;"><strong>Homeowner's words:</strong> ${escapeHtml(words)}</p>` : ''}
        <p style="margin:8px 0 0 0;font-size:14px;color:#525252;">${escapeHtml(photos)}</p>
      </div>
      <p style="margin:24px 0 0 0;">
        <a href="${escapeHtml(params.link)}" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:999px;font-size:15px;font-weight:700;">Open the job chat</a>
      </p>
      <p style="margin:20px 0 0 0;font-size:14px;line-height:20px;color:#333333;">Tap the button to open your job chat. This link is only for you, so please do not forward it.</p>
      <p style="margin:8px 0 0 0;font-size:14px;line-height:20px;color:#333333;">Open it within 7 days. Keep using the same browser to come back to this chat.</p>
    </div>
  </div>
</body>
</html>`;
  const text = [
    `Hello ${first}, a homeowner near you needs a ${trade}.`,
    '',
    'BuildMyHouse has a job for you. Open the job chat to see the details and talk to the homeowner.',
    '',
    params.title,
    params.area,
    words ? `Homeowner's words: ${words}` : '',
    photos,
    '',
    `Open the job chat: ${params.link}`,
    '',
    'Tap the button to open your job chat. This link is only for you, so please do not forward it.',
    'Open it within 7 days. Keep using the same browser to come back to this chat.',
  ]
    .filter((line) => line !== '')
    .join('\n');
  return {
    subject: `A job on BuildMyHouse: ${params.title}${params.area ? `, ${params.area}` : ''}`,
    html,
    text,
  };
}

export function renderAdminWaitingEmail(params: {
  homeownerName: string;
  title: string;
  area: string;
  link: string;
}) {
  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f6f6f7;font-family:Arial,sans-serif;color:#111111;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #ececec;">
    <div style="padding:20px 24px 12px 24px;">
      <p style="margin:0;font-size:13px;letter-spacing:0.08em;font-weight:700;">BUILDMYHOUSE</p>
      <div style="height:4px;background:#c6f25a;margin-top:12px;border-radius:999px;"></div>
    </div>
    <div style="padding:8px 24px 28px 24px;">
      <h1 style="margin:16px 0 0 0;font-size:28px;line-height:34px;">A homeowner is waiting for an artisan</h1>
      <p style="margin:16px 0 0 0;font-size:15px;line-height:22px;color:#333333;">${escapeHtml(params.homeownerName)} started a job chat and is waiting for someone to join.</p>
      <div style="margin-top:20px;padding:16px;border:1px solid #ececec;border-radius:16px;background:#fafafa;">
        <p style="margin:0;font-size:11px;letter-spacing:0.08em;color:#737373;font-weight:700;">THE JOB</p>
        <p style="margin:8px 0 0 0;font-size:18px;font-weight:700;">${escapeHtml(params.title)}</p>
        <p style="margin:4px 0 0 0;font-size:14px;color:#525252;">${escapeHtml(params.area)}</p>
      </div>
      <p style="margin:24px 0 0 0;">
        <a href="${escapeHtml(params.link)}" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:999px;font-size:15px;font-weight:700;">Open the job chat</a>
      </p>
    </div>
  </div>
</body>
</html>`;
  const text = [
    'A homeowner is waiting for an artisan.',
    `${params.homeownerName} started a job chat and is waiting for someone to join.`,
    params.title,
    params.area,
    `Open the job chat: ${params.link}`,
  ]
    .filter(Boolean)
    .join('\n');
  return {
    subject: `A customer needs an artisan: ${params.title}${params.area ? `, ${params.area}` : ''}`,
    html,
    text,
  };
}
