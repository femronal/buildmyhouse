'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';

type Row = {
  id: string;
  reference: string;
  title: string;
  serviceCategory: string;
  city: string;
  state: string;
  area?: string;
  status: string;
  waitingMinutes: number;
  silentMinutes?: number;
  openFlags: number;
  homeownerName: string;
  providerName: string | null;
  providerOpenedNotAccepted?: boolean;
  providerAcceptLabel?: string | null;
  projectId: string | null;
  lastMessage?: string;
  lastMessageAt?: string;
  inspectionDay?: string | null;
  inspectionStatus?: string | null;
  declined?: boolean;
  homeownerJoined?: boolean;
  providerJoined?: boolean;
};

type Created = {
  id: string;
  reference: string;
  homeownerLink: string;
  providerLink: string | null;
  homeownerWhatsapp: string;
  providerWhatsapp: string | null;
};

type Artisan = {
  userId: string | null;
  name: string;
  trade: string;
  area: string;
  verified: boolean;
  email: string | null;
  phone: string | null;
};

const STATUS: Record<string, string> = {
  awaiting_participant: 'Awaiting artisan',
  negotiating: 'Chatting',
  finding_replacement: 'Replacing',
  awaiting_approval: 'Agreement ready',
  verification_pending: 'Not verified',
  funding_pending: 'Funding',
  project_active: 'Active project',
  closed: 'Closed',
};

const TRADES = ['Plumber', 'Electrician', 'Carpenter', 'Painter', 'Tiler', 'Roofer', 'Mason', 'General'];

function needsAttention(row: Row) {
  return row.status === 'finding_replacement' || row.openFlags > 0 || row.status === 'funding_pending' || row.status === 'verification_pending' || (!row.providerJoined && row.status !== 'closed' && row.status !== 'project_active') || ((row.silentMinutes || 0) >= 15 && row.status !== 'project_active' && row.status !== 'closed');
}

export default function JobChatsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('attention');
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [summary, setSummary] = useState<{ minutesToReply: number | null; minutesToAgreement: number | null; minutesToPayment: number | null } | null>(null);
  const [query, setQuery] = useState('');
  const [artisanQuery, setArtisanQuery] = useState('');
  const [artisans, setArtisans] = useState<Artisan[]>([]);
  const [picked, setPicked] = useState<Artisan | null>(null);
  const [form, setForm] = useState({
    homeownerName: '',
    homeownerContact: '',
    title: '',
    serviceCategory: 'Plumber',
    area: '',
  });

  const load = () => {
    api.get<Row[]>('/admin/job-chats').then(setRows).catch((err) => setError(err.message));
    api.get<{ minutesToReply: number | null; minutesToAgreement: number | null; minutesToPayment: number | null }>('/admin/job-chats/summary').then(setSummary).catch(() => setSummary(null));
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (artisanQuery.trim().length < 2 || picked) {
      setArtisans([]);
      return;
    }
    const timer = setTimeout(() => {
      api.get<Artisan[]>(`/admin/job-chats/artisans?q=${encodeURIComponent(artisanQuery.trim())}`).then(setArtisans).catch(() => setArtisans([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [artisanQuery, picked]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      const text = `${row.title} ${row.homeownerName} ${row.providerName || ''} ${row.city}`.toLowerCase();
      if (needle && !text.includes(needle)) return false;
      if (filter === 'attention') return needsAttention(row);
      if (filter === 'all') return row.status !== 'closed';
      if (filter === 'no_reply') return (row.silentMinutes || 0) >= 15 && row.status !== 'project_active' && row.status !== 'closed';
      if (filter === 'inspection_today') return row.inspectionDay === new Date().toISOString().slice(0, 10) && !!row.inspectionStatus;
      if (filter === 'declined') return Boolean(row.declined);
      if (filter === 'contact_shared') return row.openFlags > 0;
      if (filter === 'awaiting_homeowner') return row.status === 'awaiting_participant' && !row.homeownerJoined;
      if (filter === 'awaiting_artisan') return row.status === 'awaiting_participant' && !row.providerJoined;
      if (filter === 'replacement') return row.status === 'finding_replacement';
      if (filter === 'agreement') return row.status === 'awaiting_approval';
      if (filter === 'verification') return row.status === 'verification_pending';
      if (filter === 'funding') return row.status === 'funding_pending';
      if (filter === 'converted') return row.status === 'project_active';
      if (filter === 'closed') return row.status === 'closed';
      return row.status === filter;
    });
  }, [rows, filter, query]);

  const openCount = rows.filter((row) => row.status !== 'closed').length;
  const attention = rows.filter(needsAttention).length;
  const agreementReady = rows.filter((row) => row.status === 'awaiting_approval').length;
  const funding = rows.filter((row) => row.status === 'funding_pending').length;
  const active = rows.filter((row) => row.status === 'project_active').length;
  const minutes = (value: number | null | undefined) => (value == null ? 'Not yet' : `${value} min`);

  const chips: Array<[string, string, number]> = [
    ['attention', 'Needs you', attention],
    ['awaiting_homeowner', 'Awaiting homeowner', rows.filter((row) => row.status === 'awaiting_participant' && !row.homeownerJoined).length],
    ['awaiting_artisan', 'Awaiting artisan', rows.filter((row) => row.status === 'awaiting_participant' && !row.providerJoined).length],
    ['declined', 'Declined', rows.filter((row) => row.declined).length],
    ['replacement', 'Replacement', rows.filter((row) => row.status === 'finding_replacement').length],
    ['no_reply', 'No reply 15 min+', rows.filter((row) => (row.silentMinutes || 0) >= 15 && row.status !== 'project_active' && row.status !== 'closed').length],
    ['agreement', 'Agreement', rows.filter((row) => row.status === 'awaiting_approval').length],
    ['verification', 'Verification', rows.filter((row) => row.status === 'verification_pending').length],
    ['funding', 'Funding', rows.filter((row) => row.status === 'funding_pending').length],
    ['inspection_today', 'Inspection today', rows.filter((row) => row.inspectionDay === new Date().toISOString().slice(0, 10) && row.inspectionStatus).length],
    ['converted', 'Converted', rows.filter((row) => row.status === 'project_active').length],
    ['closed', 'Closed', rows.filter((row) => row.status === 'closed').length],
    ['contact_shared', 'Contact flags', rows.filter((row) => row.openFlags > 0).length],
    ['all', 'All', openCount],
  ];

  return (
    <main className="min-h-screen bg-[#f7f7f8] px-6 py-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Job chats</h1>
        <div className="flex items-center gap-3">
          <input className="w-72 rounded-full border bg-white px-4 py-2 text-sm" placeholder="Search job, person or phone" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button className="rounded-full bg-black px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => { setCreated(null); setOpen(true); }}>Create job chat</button>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[
          ['Open chats', openCount, ''],
          ['Need you now', attention, 'text-red-600'],
          ['Agreement ready', agreementReady, ''],
          ['Funding to confirm', funding, ''],
          ['Active this week', active, ''],
          ['First reply', minutes(summary?.minutesToReply), ''],
          ['To agreement', minutes(summary?.minutesToAgreement), ''],
          ['To payment', minutes(summary?.minutesToPayment), ''],
        ].map(([label, value, tone]) => (
          <div key={String(label)} className="rounded-2xl border bg-white px-4 py-3">
            <div className="text-xs text-gray-500">{label}</div>
            <div className={`mt-1 text-2xl font-semibold ${tone}`}>{value}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {chips.map(([key, label, count]) => (
          <button key={key} className={`rounded-full px-3 py-1 text-sm ${filter === key ? 'bg-black text-white' : 'border bg-white'}`} type="button" onClick={() => setFilter(key)}>
            {label} {count}
          </button>
        ))}
      </div>

      {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}

      <div className="mt-4 overflow-hidden rounded-2xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-3">Job</th>
              <th className="px-4 py-3">Homeowner</th>
              <th className="px-4 py-3">Artisan</th>
              <th className="px-4 py-3">Step</th>
              <th className="px-4 py-3">Last message</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className={`border-b last:border-0 ${needsAttention(row) ? 'bg-amber-50' : ''}`}>
                <td className="px-4 py-3">
                  <Link className="font-semibold" href={`/job-chats/${row.id}`}>{row.title}</Link>
                  <div className="text-xs text-gray-500">{[row.city, row.state].filter(Boolean).join(', ')}</div>
                </td>
                <td className="px-4 py-3">{row.homeownerName}</td>
                <td className={`px-4 py-3 ${(row.silentMinutes || 0) >= 15 && !row.providerName ? 'text-red-600' : ''}`}>{row.providerName || 'No reply'}</td>
                <td className="px-4 py-3">{row.providerAcceptLabel || STATUS[row.status] || row.status}</td>
                <td className="px-4 py-3">
                  <div>{row.lastMessage || 'No messages yet'}</div>
                  <div className="text-xs text-gray-500">{row.lastMessageAt ? new Date(row.lastMessageAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</div>
                </td>
                <td className="px-4 py-3">
                  <Link className={`rounded-full px-3 py-1 ${row.status === 'finding_replacement' ? 'bg-black text-white' : 'border'}`} href={`/job-chats/${row.id}`}>{row.status === 'finding_replacement' ? 'Find another' : 'Open'}</Link>
                </td>
              </tr>
            ))}
            {!visible.length ? <tr><td className="px-4 py-8 text-gray-500" colSpan={6}>No job chats in this view.</td></tr> : null}
          </tbody>
        </table>
      </div>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 py-16">
          <form
            className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-xl"
            onSubmit={async (event) => {
              event.preventDefault();
              setError('');
              const parts = form.area.split(',').map((part) => part.trim()).filter(Boolean);
              if (!form.title.trim() || !parts[0]) {
                setError('The job and the city are required.');
                return;
              }
              try {
                const result = await api.post<Created>('/admin/job-chats', {
                  title: form.title,
                  serviceCategory: form.serviceCategory,
                  city: parts[0],
                  state: parts.slice(1).join(', '),
                  homeownerName: form.homeownerName,
                  homeownerContact: form.homeownerContact,
                  providerUserId: picked?.userId || undefined,
                  providerName: picked?.name || artisanQuery.trim() || undefined,
                  providerEmail: picked?.email || undefined,
                  providerPhone: picked?.phone || undefined,
                });
                setCreated(result);
                setForm({ homeownerName: '', homeownerContact: '', title: '', serviceCategory: 'Plumber', area: '' });
                setArtisanQuery('');
                setPicked(null);
                load();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not create the job chat.');
              }
            }}
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-xl font-semibold">Create job chat</h2>
                <p className="mt-1 text-sm text-gray-600">Only the job and the city are required. Photos, the street and how far the work has got can wait for the chat.</p>
              </div>
              <button className="text-xl leading-none" type="button" onClick={() => setOpen(false)}>×</button>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Homeowner name
                <input className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal normal-case" value={form.homeownerName} onChange={(event) => setForm({ ...form, homeownerName: event.target.value })} />
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">WhatsApp number or email
                <input className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal normal-case" placeholder="0803 000 0000" value={form.homeownerContact} onChange={(event) => setForm({ ...form, homeownerContact: event.target.value })} />
              </label>
            </div>
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-gray-500">What is the job?
              <input required className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal normal-case" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </label>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Trade
                <select className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal normal-case" value={form.serviceCategory} onChange={(event) => setForm({ ...form, serviceCategory: event.target.value })}>
                  {TRADES.map((trade) => <option key={trade}>{trade}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Area
                <input required className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal normal-case" placeholder="Igando, Lagos" value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} />
              </label>
            </div>
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-gray-500">Artisan (optional)
              <input className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-normal normal-case" placeholder="Search artisans, or pick later" value={picked ? picked.name : artisanQuery} onChange={(event) => { setPicked(null); setArtisanQuery(event.target.value); }} />
            </label>
            {artisans.length ? (
              <div className="mt-1 overflow-hidden rounded-xl border">
                {artisans.map((artisan) => (
                  <button
                    key={`${artisan.userId || artisan.phone || artisan.email}-${artisan.name}`}
                    className="block w-full border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-gray-50"
                    type="button"
                    onClick={() => { setPicked(artisan); setArtisans([]); }}
                  >
                    <span className="font-semibold">{artisan.name}</span>
                    <span className="text-gray-500"> · {artisan.trade || 'Listing'}{artisan.area ? ` · ${artisan.area}` : ''}{artisan.verified ? ' · Verified' : ''}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <p className="mt-2 text-xs text-gray-500">An artisan does not need an account. A name, phone or email is enough. They confirm by email code when they open the link. No documents are requested yet.</p>
            {created ? (
              <div className="mt-4 rounded-xl bg-gray-50 p-3 text-sm">
                <div className="font-semibold">{created.reference} is ready</div>
                <a className="mt-2 block break-all text-green-700" href={created.homeownerLink}>{created.homeownerLink}</a>
                {created.providerLink ? <a className="mt-1 block break-all text-green-700" href={created.providerLink}>{created.providerLink}</a> : <p className="mt-1 text-gray-500">No artisan yet. Pick one from the chat.</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button className="rounded-full bg-black px-3 py-1 text-white" type="button" onClick={() => navigator.clipboard.writeText(created.homeownerLink)}>Copy homeowner link</button>
                  {created.providerLink ? <button className="rounded-full border px-3 py-1" type="button" onClick={() => navigator.clipboard.writeText(created.providerLink || '')}>Copy artisan link</button> : null}
                  <a className="rounded-full border px-3 py-1" href={created.homeownerWhatsapp} target="_blank" rel="noreferrer">WhatsApp homeowner</a>
                  {created.providerWhatsapp ? <a className="rounded-full border px-3 py-1" href={created.providerWhatsapp} target="_blank" rel="noreferrer">WhatsApp artisan</a> : null}
                </div>
              </div>
            ) : null}
            {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button className="rounded-full border px-4 py-2 text-sm" type="button" onClick={() => setOpen(false)}>Cancel</button>
              <button className="rounded-full bg-black px-4 py-2 text-sm font-semibold text-white" type="submit">Create job chat</button>
            </div>
          </form>
        </div>
      ) : null}
    </main>
  );
}
