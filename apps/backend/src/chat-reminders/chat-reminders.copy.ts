import { detectContact } from '../job-chat/job-chat.policy';

export type ReminderItem = {
  type: 'message' | 'quote' | 'fund' | 'review' | 'invite';
  id: string;
  version?: number;
};

export function safeInsert(value: string | null | undefined, fallback: string): string {
  const text = String(value || '').trim();
  if (!text) return fallback;
  if (detectContact(text) || /\d/.test(text) || /https?:\/\//i.test(text) || text.length > 40) return fallback;
  return text.split(/\s+/)[0] || fallback;
}

export function replyText(name: string, link: string): string {
  return `${safeInsert(name, 'Someone')} replied to you on BuildMyHouse. Open your chat: ${link}`;
}

export function actionText(kind: ReminderItem['type'], category: string, link: string): string {
  const job = safeInsert(category, 'your project');
  if (kind === 'quote') return `Your quote for ${job} is waiting for your approval on BuildMyHouse: ${link}`;
  if (kind === 'fund') return `A stage of your project is ready for funding on BuildMyHouse. Fund BuildMyHouse's project account before this stage starts: ${link}`;
  if (kind === 'review') return `A stage is ready for you to review on BuildMyHouse: ${link}`;
  if (kind === 'invite') return `You have a job invitation waiting on BuildMyHouse: ${link}`;
  return replyText('Someone', link);
}

export function combinedText(count: number, link: string): string {
  return `You have updates waiting in ${count} chats on BuildMyHouse. Open your chats: ${link}`;
}

export function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function reminderContainsSecret(text: string): boolean {
  return Boolean(detectContact(text) || /account number|bank/i.test(text));
}
