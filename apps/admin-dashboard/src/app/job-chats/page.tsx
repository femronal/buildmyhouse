'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type Row = {
  id: string;
  reference: string;
  title: string;
  city: string;
  state: string;
  status: string;
  waitingMinutes: number;
  openFlags: number;
};

type Created = {
  id: string;
  reference: string;
  homeownerLink: string;
  providerLink: string;
  homeownerWhatsapp: string;
  providerWhatsapp: string;
};

export default function JobChatsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Created | null>(null);
  const [filter, setFilter] = useState('all');
  const [form, setForm] = useState({
    title: '',
    serviceCategory: '',
    state: '',
    city: '',
    urgency: 'soon',
    adminNote: '',
    homeownerName: '',
    homeownerEmail: '',
    homeownerUserId: '',
    providerUserId: '',
  });

  const load = () => {
    api.get<Row[]>(`/admin/job-chats${filter === 'all' ? '' : `?filter=${filter}`}`).then(setRows).catch((err) => setError(err.message));
  };

  useEffect(() => { load(); }, [filter]);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-semibold">Job chats</h1>
      <p className="mt-2 max-w-2xl text-sm text-gray-600">Start a chat from a lead. The homeowner keeps the same link if the artisan changes. A project starts only after both sides approve, the artisan is verified, and the first stage is funded.</p>

      <form
        className="mt-6 grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-2"
        onSubmit={async (event) => {
          event.preventDefault();
          setError('');
          try {
            const result = await api.post<Created>('/admin/job-chats', {
              ...form,
              homeownerUserId: form.homeownerUserId || undefined,
              homeownerEmail: form.homeownerEmail || undefined,
            });
            setCreated(result);
            setForm({ ...form, title: '', adminNote: '' });
            load();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not create the job chat.');
          }
        }}
      >
        <input required className="rounded border px-3 py-2" placeholder="Job title" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
        <input required className="rounded border px-3 py-2" placeholder="Service, such as pump repair" value={form.serviceCategory} onChange={(event) => setForm({ ...form, serviceCategory: event.target.value })} />
        <input required className="rounded border px-3 py-2" placeholder="State" value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value })} />
        <input required className="rounded border px-3 py-2" placeholder="City or LGA" value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
        <select className="rounded border px-3 py-2" value={form.urgency} onChange={(event) => setForm({ ...form, urgency: event.target.value })}>
          <option value="today">Today</option>
          <option value="soon">Soon</option>
          <option value="flexible">Flexible</option>
        </select>
        <input className="rounded border px-3 py-2" placeholder="Existing homeowner user id, if you have it" value={form.homeownerUserId} onChange={(event) => setForm({ ...form, homeownerUserId: event.target.value })} />
        <input className="rounded border px-3 py-2" placeholder="Homeowner name" value={form.homeownerName} onChange={(event) => setForm({ ...form, homeownerName: event.target.value })} />
        <input className="rounded border px-3 py-2" placeholder="Homeowner email" value={form.homeownerEmail} onChange={(event) => setForm({ ...form, homeownerEmail: event.target.value })} />
        <input required className="rounded border px-3 py-2 md:col-span-2" placeholder="Artisan or contractor user id" value={form.providerUserId} onChange={(event) => setForm({ ...form, providerUserId: event.target.value })} />
        <textarea className="rounded border px-3 py-2 md:col-span-2" placeholder="Note for the team, optional" value={form.adminNote} onChange={(event) => setForm({ ...form, adminNote: event.target.value })} />
        <button className="rounded bg-black px-4 py-2 text-white md:col-span-2" type="submit">Create job chat</button>
      </form>

      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
      {created ? (
        <div className="mt-4 rounded-xl border bg-white p-4 text-sm">
          <p className="font-semibold">{created.reference}</p>
          <p className="mt-2 break-all">Homeowner: {created.homeownerLink}</p>
          <p className="mt-1 break-all">Artisan: {created.providerLink}</p>
          <p className="mt-3 flex gap-3">
            <a className="underline" href={created.homeownerWhatsapp} target="_blank" rel="noreferrer">WhatsApp the homeowner</a>
            <a className="underline" href={created.providerWhatsapp} target="_blank" rel="noreferrer">WhatsApp the artisan</a>
            <Link className="underline" href={`/job-chats/${created.id}`}>Open</Link>
          </p>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2 text-sm">
        {[
          ['all', 'All'],
          ['awaiting_artisan', 'Awaiting artisan'],
          ['replacement', 'Replacing artisan'],
          ['agreement', 'Agreement pending'],
          ['verification', 'Not verified'],
          ['funding', 'Checking payment'],
          ['contact_shared', 'Contact blocked'],
          ['converted', 'Started'],
          ['closed', 'Closed'],
        ].map(([value, label]) => (
          <button key={value} type="button" className={`rounded-full border px-3 py-1 ${filter === value ? 'bg-black text-white' : ''}`} onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border bg-white">
        {rows.map((row) => (
          <Link key={row.id} href={`/job-chats/${row.id}`} className="flex items-center justify-between border-b px-4 py-3 text-sm last:border-b-0">
            <span>
              <span className="font-semibold">{row.title}</span>
              <span className="ml-2 text-gray-500">{row.city}, {row.state}</span>
            </span>
            <span className="text-gray-600">{row.status}{row.waitingMinutes > 15 ? ` · waiting ${row.waitingMinutes} min` : ''}{row.openFlags ? ` · ${row.openFlags} blocked contact` : ''}</span>
          </Link>
        ))}
        {rows.length === 0 ? <p className="px-4 py-6 text-sm text-gray-500">No job chats yet.</p> : null}
      </div>
    </main>
  );
}
