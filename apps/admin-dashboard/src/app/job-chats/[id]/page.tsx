'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';

type Detail = {
  id: string;
  reference: string;
  title: string;
  status: string;
  city: string;
  state: string;
  projectId: string | null;
  messages: { id: string; senderName?: string; content: string; type: string; visibility: string; createdAt: string }[];
  flags?: { id: string; kind: string; dismissedAt: string | null }[];
  agreement: { id: string; version: number; status: string; scope: string } | null;
};

export default function JobChatDetailPage() {
  const params = useParams<{ id: string }>();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [providerUserId, setProviderUserId] = useState('');
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');

  const load = () => {
    api.get<Detail>(`/admin/job-chats/${params.id}`).then(setDetail).catch((err) => setError(err.message));
  };

  useEffect(() => { if (params.id) load(); }, [params.id]);

  if (!detail) return <main className="p-8 text-sm">{error || 'Loading job chat...'}</main>;

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[1.4fr_0.8fr]">
      <section>
        <Link href="/job-chats" className="text-sm underline">Job chats</Link>
        <h1 className="mt-2 text-2xl font-semibold">{detail.title}</h1>
        <p className="text-sm text-gray-600">{detail.reference} · {detail.city}, {detail.state} · {detail.status}</p>
        <div className="mt-4 space-y-3 rounded-xl border bg-white p-4">
          {detail.messages.map((message) => (
            <p key={message.id} className={`text-sm ${message.visibility === 'admins' ? 'rounded bg-amber-50 p-2' : ''}`}>
              <span className="font-semibold">{message.visibility === 'admins' ? 'Internal note' : message.senderName || message.type}: </span>
              {message.content}
            </p>
          ))}
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            await api.post(`/admin/job-chats/${detail.id}/notes`, { content: note });
            setNote('');
            load();
          }}
        >
          <input className="flex-1 rounded border px-3 py-2 text-sm" placeholder="Internal note, only the team sees this" value={note} onChange={(event) => setNote(event.target.value)} />
          <button className="rounded border px-3 py-2 text-sm" type="submit">Save note</button>
        </form>
      </section>
      <aside className="space-y-4">
        <div className="rounded-xl border bg-white p-4 text-sm">
          <p className="font-semibold">Actions</p>
          {detail.projectId ? <p className="mt-2">Project {detail.projectId}</p> : null}
          {detail.flags?.filter((flag) => !flag.dismissedAt).map((flag) => (
            <p key={flag.id} className="mt-2">Blocked contact attempt ({flag.kind}). The message was not sent.</p>
          ))}
          <form
            className="mt-3 grid gap-2"
            onSubmit={async (event) => {
              event.preventDefault();
              setError('');
              try {
                const value = providerUserId.trim();
                const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
                const result = await api.post<{ providerLink: string }>(`/admin/job-chats/${detail.id}/replace`, uuid
                  ? { providerUserId: value }
                  : value.includes('@')
                    ? { providerEmail: value }
                    : value.replace(/\D/g, '').length >= 10
                      ? { providerPhone: value }
                      : { providerName: value });
                setLink(result.providerLink);
                load();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not replace the artisan.');
              }
            }}
          >
            <input className="rounded border px-3 py-2" placeholder="Name, phone, email, or search result" value={providerUserId} onChange={(event) => setProviderUserId(event.target.value)} />
            <button className="rounded bg-black px-3 py-2 text-white" type="submit">Replace artisan</button>
          </form>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="rounded border px-3 py-2" type="button" onClick={async () => setLink((await api.post<{ link: string }>(`/admin/job-chats/${detail.id}/resend`, { role: 'homeowner' })).link)}>New homeowner link</button>
            <button className="rounded border px-3 py-2" type="button" onClick={async () => setLink((await api.post<{ link: string }>(`/admin/job-chats/${detail.id}/resend`, { role: 'provider' })).link)}>New artisan link</button>
            <button className="rounded border px-3 py-2" type="button" onClick={async () => {
              setError('');
              try {
                const result = await api.post<{ questions?: string[] }>(`/admin/job-chats/${detail.id}/agreements/generate`, {});
                setError(result.questions?.length ? result.questions.join(' ') : '');
                load();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not write the agreement.');
              }
            }}>Create agreement</button>
            <button className="rounded border px-3 py-2" type="button" onClick={async () => {
              setError('');
              try { await api.post(`/admin/job-chats/${detail.id}/funding/confirm`, {}); load(); }
              catch (err) { setError(err instanceof Error ? err.message : 'Could not confirm the payment.'); }
            }}>Confirm payment</button>
            <button className="rounded border px-3 py-2" type="button" onClick={async () => {
              setError('');
              try { await api.post(`/admin/job-chats/${detail.id}/close`, {}); load(); }
              catch (err) { setError(err instanceof Error ? err.message : 'Could not close the chat.'); }
            }}>Close</button>
          </div>
          {link ? <p className="mt-3 break-all">{link}</p> : null}
          {error ? <p className="mt-3 text-red-700">{error}</p> : null}
          {detail.agreement ? <p className="mt-3">Agreement v{detail.agreement.version}: {detail.agreement.status}</p> : null}
        </div>
      </aside>
    </main>
  );
}
