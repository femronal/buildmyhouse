'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';

type Message = {
  id: string;
  senderName?: string;
  senderRole?: string | null;
  content: string;
  type: string;
  visibility: string;
  createdAt: string;
  payload?: { address?: string; landmark?: string } | null;
};

type Detail = {
  id: string;
  reference: string;
  title: string;
  status: string;
  area?: string;
  city: string;
  state: string;
  projectId: string | null;
  providerVerified?: boolean;
  homeownerName?: string | null;
  providerName?: string | null;
  homeownerPhone?: string | null;
  inspection?: { day?: string | null; window?: string | null; status?: string | null; address?: string | null };
  messages: Message[];
  flags?: { id: string; kind: string; dismissedAt: string | null }[];
  agreementVersions?: { id: string; version: number; status: string }[];
  previousProviders?: { userId: string; leftAt: string; leftReason?: string | null }[];
  events?: { id: string; type: string; createdAt: string }[];
  agreement: { id: string; version: number; status: string; scope: string; bothApproved?: boolean } | null;
};

const STEPS = ['Joined', 'Inspection', 'Agreement', 'Funded', 'Done'];

function stepOn(detail: Detail, label: string) {
  if (label === 'Joined') return detail.status !== 'awaiting_participant';
  if (label === 'Inspection') return Boolean(detail.inspection?.status);
  if (label === 'Agreement') return Boolean(detail.agreement);
  if (label === 'Funded') return detail.status === 'project_active' || detail.status === 'funding_pending';
  return detail.status === 'project_active';
}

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

  const area = [detail.city, detail.state].filter(Boolean).join(', ');
  const next = detail.status === 'awaiting_approval'
    ? 'Remind the homeowner to review the agreement'
    : detail.status === 'finding_replacement'
      ? 'Find another artisan'
      : detail.status === 'funding_pending'
        ? 'Confirm a payment'
        : 'Watch the chat';

  return (
    <main className="grid min-h-screen grid-cols-1 gap-4 bg-[#f7f7f8] p-4 xl:grid-cols-[1fr_280px]">
      <section className="rounded-2xl border bg-white p-4">
        <Link href="/job-chats" className="text-sm text-gray-500">Job chats / {detail.reference}</Link>
        <h1 className="mt-1 text-2xl font-semibold">{detail.title} · {area}</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          {STEPS.map((label) => (
            <span key={label} className={`rounded-full px-3 py-1 text-xs ${stepOn(detail, label) ? 'bg-black text-white' : 'bg-gray-100'}`}>{label}</span>
          ))}
        </div>
        <p className="mt-3 text-xs text-gray-500">Green is the homeowner. Grey is the artisan. Amber notes stay inside BuildMyHouse.</p>
        <div className="mt-4 space-y-3">
          {detail.messages.map((message) => {
            if (message.visibility === 'admins') {
              return <p key={message.id} className="rounded-xl bg-amber-50 px-3 py-2 text-sm">Note: {message.content}</p>;
            }
            if (message.type === 'system' || message.type === 'card') {
              return <p key={message.id} className="text-center text-xs text-gray-500">{message.content}</p>;
            }
            const homeowner = message.senderRole === 'homeowner';
            return (
              <div key={message.id} className={`max-w-md rounded-2xl px-3 py-2 text-sm ${homeowner ? 'bg-green-50' : 'bg-gray-100'}`}>
                <div className="text-xs font-semibold">{message.senderName}</div>
                {message.type === 'location' ? <div>{message.payload?.address || message.content}{message.payload?.landmark ? ` · ${message.payload.landmark}` : ''}</div> : <div>{message.content}</div>}
              </div>
            );
          })}
        </div>
        <form className="mt-4 flex gap-2" onSubmit={async (event) => {
          event.preventDefault();
          await api.post(`/admin/job-chats/${detail.id}/notes`, { content: note });
          setNote('');
          load();
        }}>
          <input className="flex-1 rounded-xl border px-3 py-2 text-sm" placeholder="Write an internal note (not sent to the chat)" value={note} onChange={(event) => setNote(event.target.value)} />
          <button className="rounded-full bg-black px-4 py-2 text-sm text-white" type="submit">Add note</button>
        </form>
      </section>
      <aside className="space-y-4">
        <section className="rounded-2xl border bg-white p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Next action</p>
          <p className="mt-2 rounded-xl bg-black px-3 py-2 text-white">{next}</p>
        </section>
        <section className="rounded-2xl border bg-white p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Money</p>
          <button className="mt-2 w-full rounded-xl border px-3 py-2 text-left" type="button" onClick={async () => {
            setError('');
            try { await api.post(`/admin/job-chats/${detail.id}/funding/confirm`, {}); load(); }
            catch (err) { setError(err instanceof Error ? err.message : 'Could not confirm the payment.'); }
          }}>Confirm a payment</button>
          <button className="mt-2 w-full rounded-xl border px-3 py-2 text-left" type="button" onClick={async () => {
            const result = await api.post<{ questions?: string[] }>(`/admin/job-chats/${detail.id}/agreements/generate`, {});
            setError(result.questions?.join(' ') || '');
            load();
          }}>Open agreement</button>
        </section>
        <section className="rounded-2xl border bg-white p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">People changes</p>
          <p className="mt-2">Homeowner <span className="float-right">{detail.homeownerName}{detail.homeownerPhone ? ` · ${detail.homeownerPhone}` : ''}</span></p>
          <p className="mt-1">Artisan <span className="float-right">{detail.providerName || 'None'}{detail.providerVerified ? ' · Verified' : ''}</span></p>
          <form className="mt-2 grid gap-2" onSubmit={async (event) => {
            event.preventDefault();
            setError('');
            const value = providerUserId.trim();
            if (!value) {
              setError('Enter a name and a phone or email.');
              return;
            }
            const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
            try {
              const result = await api.post<{ providerLink: string }>(`/admin/job-chats/${detail.id}/replace`, uuid
                ? { providerUserId: value }
                : value.includes('@') ? { providerEmail: value } : value.replace(/\D/g, '').length >= 10 ? { providerPhone: value } : { providerName: value });
              setLink(result.providerLink);
              setProviderUserId('');
              load();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not find another artisan.');
            }
          }}>
            <input className="rounded-xl border px-3 py-2" placeholder="Name, phone, or email" value={providerUserId} onChange={(event) => setProviderUserId(event.target.value)} />
            <button className="rounded-xl border px-3 py-2 text-left" type="submit">Find another artisan</button>
          </form>
          <button className="mt-2 w-full rounded-xl border px-3 py-2 text-left" type="button" onClick={async () => setLink((await api.post<{ link: string }>(`/admin/job-chats/${detail.id}/resend`, { role: 'homeowner' })).link)}>Resend homeowner link</button>
          <button className="mt-2 w-full rounded-xl border px-3 py-2 text-left" type="button" onClick={async () => setLink((await api.post<{ link: string }>(`/admin/job-chats/${detail.id}/resend`, { role: 'provider' })).link)}>Resend artisan link</button>
          {link ? <p className="mt-2 break-all text-xs">{link}</p> : null}
          <button className="mt-2 w-full rounded-xl border px-3 py-2 text-left" type="button" onClick={async () => { await api.post(`/admin/job-chats/${detail.id}/remind`, {}); load(); }}>Remind</button>
          <button className="mt-2 w-full rounded-xl border px-3 py-2 text-left" type="button" onClick={async () => { await api.post(`/admin/job-chats/${detail.id}/verification`, {}); load(); }}>Request verification</button>
          {detail.projectId ? <Link className="mt-2 block rounded-xl border px-3 py-2" href={`/projects/${detail.projectId}`}>Open project</Link> : null}
          {(detail.agreementVersions || []).map((version) => <p key={version.id} className="mt-1 text-xs">Version {version.version}: {version.status}</p>)}
          {(detail.previousProviders || []).map((person) => <p key={person.userId} className="mt-1 text-xs">Previous artisan left {person.leftReason || ''}</p>)}
          {(detail.events || []).slice(0, 8).map((event) => <p key={event.id} className="mt-1 text-xs">{event.type}</p>)}
        </section>
        <section className="rounded-2xl border bg-white p-4 text-sm">
          <button className="w-full rounded-xl border border-red-200 px-3 py-2 text-left text-red-600" type="button" onClick={async () => { await api.post(`/admin/job-chats/${detail.id}/close`, {}); load(); }}>Close this job chat</button>
          {detail.flags?.filter((flag) => !flag.dismissedAt).map((flag) => <p key={flag.id} className="mt-2 text-xs">Contact was flagged for review ({flag.kind}).</p>)}
          {error ? <p className="mt-2 text-red-600">{error}</p> : null}
        </section>
      </aside>
    </main>
  );
}
