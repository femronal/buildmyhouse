'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { AlertTriangle, Check, ChevronDown, Copy, FolderOpen, Phone, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { JobChatAdminExtras } from '@/components/chat/ChatAdminPanels';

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

type Flag = {
  id: string;
  kind: string;
  dismissedAt: string | null;
  createdAt: string;
  personName?: string;
  personRole?: string;
};

type Invite = {
  id: string;
  role: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  expiresAt: string;
  revokedAt?: string | null;
  consumedAt?: string | null;
  declinedAt?: string | null;
};

type JobEvent = {
  id: string;
  type: string;
  createdAt: string;
  actorId?: string | null;
  actorName?: string | null;
  actorOps?: boolean;
  payload?: { amount?: number; version?: number; reason?: string | null; kind?: string } | null;
};

type Detail = {
  id: string;
  reference: string;
  title: string;
  status: string;
  city: string;
  state: string;
  projectId: string | null;
  providerVerified?: boolean;
  homeownerName?: string | null;
  providerName?: string | null;
  providerOpenedNotAccepted?: boolean;
  providerAcceptLabel?: string | null;
  homeownerPhone?: string | null;
  providerPhone?: string | null;
  providerJoinedAt?: string | null;
  lastProviderMessageAt?: string | null;
  fundingDeclaredAt?: string | null;
  fundingConfirmedAt?: string | null;
  fundingAmount?: number | null;
  inspection?: { day?: string | null; window?: string | null; status?: string | null; address?: string | null; free?: boolean };
  messages: Message[];
  flags?: Flag[];
  agreementVersions?: { id: string; version: number; status: string }[];
  events?: JobEvent[];
  invitations?: Invite[];
  nextStepCards?: {
    cards: { id: string; chatType: string; cardKey: string; reason: string; state: string; app: string; who: string; shownCount: number; tutorialOpened: boolean; pushSent: boolean; lastShownAt?: string | null; createdAt: string }[];
    jobChat: { id: string; cardKey: string; reason: string; state: string; app: string; who: string }[];
    projectChat: { id: string; cardKey: string; reason: string; state: string; app: string; who: string }[];
    pushesToday: number;
  };
  agreement: {
    id: string;
    version: number;
    status: string;
    title?: string;
    scope: string;
    exclusions?: string;
    bothApproved?: boolean;
    money?: { contractorAmount?: number; firstStageDue?: number; stages?: { name: string; amount?: number; depositDue?: number }[] } | null;
  } | null;
};

type Artisan = {
  userId: string | null;
  name: string;
  trade: string;
  area: string;
  verified: boolean;
  email: string | null;
  phone: string | null;
  availability?: string | null;
};

const STEPS = ['Joined', 'Inspection', 'Agreement', 'Funded', 'Done'];

function naira(amount?: number | null) {
  if (amount == null || Number.isNaN(Number(amount))) return '';
  return `₦${Math.round(Number(amount)).toLocaleString('en-NG')}`;
}

function clock(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-GB', { hour: 'numeric', minute: '2-digit' }).replace(' ', '').toLowerCase();
}

function when(value?: string | null) {
  if (!value) return '';
  const date = new Date(value.includes('T') ? value : `${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: value.includes('T') ? 'numeric' : undefined, minute: value.includes('T') ? '2-digit' : undefined });
}

function ago(value?: string | null) {
  if (!value) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hr ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

function phoneText(value?: string | null) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return value || '';
}

function initials(name?: string | null) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() || '').join('') || '?';
}

function progressIndex(detail: Detail) {
  let index = 0;
  if (detail.inspection?.status) index = 1;
  if (detail.agreement) index = 2;
  if (detail.fundingDeclaredAt || detail.status === 'funding_pending' || detail.status === 'project_active') index = 3;
  if (detail.fundingConfirmedAt || detail.status === 'project_active') index = 4;
  return index;
}

function blockedKind(kind: string) {
  return kind === 'phone' || kind === 'email' || kind === 'link';
}

function kindTitle(kind: string, count: number) {
  if (kind === 'phone') return count > 1 ? `${count} phone numbers blocked` : 'Phone number blocked';
  if (kind === 'email') return count > 1 ? `${count} email addresses blocked` : 'Email address blocked';
  if (kind === 'link') return count > 1 ? `${count} contact links blocked` : 'Contact link blocked';
  return count > 1 ? `${count} messages flagged` : 'Contact flagged';
}

export default function JobChatDetailPage() {
  const params = useParams<{ id: string }>();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<'controls' | 'activity'>('controls');
  const [busy, setBusy] = useState('');
  const [link, setLink] = useState('');
  const [freshLink, setFreshLink] = useState<{ role: 'homeowner' | 'provider'; link: string; whatsapp: string } | null>(null);
  const [finder, setFinder] = useState(false);
  const [agreementOpen, setAgreementOpen] = useState(false);
  const [older, setOlder] = useState(false);
  const [artisanQuery, setArtisanQuery] = useState('');
  const [artisans, setArtisans] = useState<Artisan[]>([]);
  const [reason, setReason] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');

  const load = useCallback(() => {
    if (!params.id) return;
    api.get<Detail>(`/admin/job-chats/${params.id}`).then(setDetail).catch((err) => setError(err.message));
  }, [params.id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!finder) {
      setArtisans([]);
      return;
    }
    const timer = setTimeout(() => {
      api.get<Artisan[]>(`/admin/job-chats/artisans?q=${encodeURIComponent(artisanQuery.trim())}`).then(setArtisans).catch(() => setArtisans([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [artisanQuery, finder]);

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    setError('');
    try { await work(); }
    catch (err) { setError(err instanceof Error ? err.message : 'That did not work.'); }
    finally { setBusy(''); }
  };

  const openFlags = detail?.flags?.filter((flag) => !flag.dismissedAt) || [];
  const index = detail ? progressIndex(detail) : 0;
  const version = detail?.agreement?.version;

  const timeline = useMemo(() => {
    const events = [...(detail?.events || [])].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const days: Array<{ key: string; label: string; rows: Array<{ id: string; title: string; detail: string }> }> = [];
    for (const event of events) {
      const date = new Date(event.createdAt);
      const key = date.toDateString();
      const today = key === new Date().toDateString();
      const label = (today
        ? `Today, ${date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`
        : date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })).toUpperCase();
      let day = days[days.length - 1];
      if (!day || day.key !== key) {
        day = { key, label, rows: [] };
        days.push(day);
      }
      if (event.type === 'admin_opened') {
        const bucket = `${key}:admin_opened`;
        const row = day.rows.find((item) => item.id === bucket);
        if (row) {
          const match = row.title.match(/(\d+) times/);
          const count = (match ? Number(match[1]) : 1) + 1;
          row.title = `Admin opened chat · ${count} times`;
          continue;
        }
        day.rows.push({ id: bucket, title: 'Admin opened chat', detail: `Last at ${clock(event.createdAt)}` });
        continue;
      }
      day.rows.push({ id: event.id, title: eventTitle(event), detail: eventDetail(event) });
    }
    return days;
  }, [detail?.events]);

  if (!detail) return <div className="p-8 text-sm">{error || 'Loading job chat...'}</div>;

  const area = [detail.city, detail.state].filter(Boolean).join(', ');
  const ball = ballLabel(detail, index);
  const stageAction = stageCard(detail, version);

  const remind = () => run('remind', async () => { await api.post(`/admin/job-chats/${detail.id}/remind`, {}); load(); });
  const confirmPay = () => run('confirm', async () => { await api.post(`/admin/job-chats/${detail.id}/funding/confirm`, {}); load(); });
  const requestVerification = () => run('verify', async () => { await api.post(`/admin/job-chats/${detail.id}/verification`, {}); load(); });
  const dismiss = (ids: string[]) => run('review', async () => {
    await Promise.all(ids.map((id) => api.post(`/admin/job-chats/flags/${id}/dismiss`, {})));
    load();
  });
  const resend = (role: 'homeowner' | 'provider') => run(`resend-${role}`, async () => {
    if (!window.confirm('The old link will stop working on every phone.')) return;
    const result = await api.post<{ link: string; whatsapp?: string }>(`/admin/job-chats/${detail.id}/resend`, { role });
    setLink(result.link);
    setFreshLink({ role, link: result.link, whatsapp: result.whatsapp || '' });
  });
  const copyPhone = async (value?: string | null) => {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); }
    catch { setError('Could not copy that number.'); }
  };

  const needs = needItems(detail, openFlags, {
    remind,
    confirmPay,
    requestVerification,
    dismiss,
    openActivity: () => setTab('activity'),
    openFinder: () => setFinder(true),
  });

  const assign = (body: { providerUserId?: string; providerName?: string; providerEmail?: string; providerPhone?: string }) => run('assign', async () => {
    const result = await api.post<{ providerLink: string }>(`/admin/job-chats/${detail.id}/replace`, { ...body, reason: reason.trim() || undefined });
    setLink(result.providerLink);
    setFinder(false);
    setArtisanQuery('');
    setManualName('');
    setManualEmail('');
    setReason('');
    load();
  });

  const flatRows = timeline.flatMap((day) => day.rows);
  const hidden = older ? 0 : Math.max(0, flatRows.length - 5);

  return (
    <div className="grid min-h-[calc(100vh-0px)] grid-cols-1 gap-4 bg-[#f6f6f7] p-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <section className="flex min-h-[70vh] flex-col rounded-2xl border border-neutral-200 bg-white">
        <div className="px-5 pt-5">
          <Link href="/job-chats" className="text-sm text-neutral-500">Job chats / {detail.reference}</Link>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight">{detail.title} · {area}</h1>
          <div className="mt-3 flex flex-wrap gap-2">
            {STEPS.map((label, step) => (
              <span key={label} className={`rounded-full px-3 py-1 text-xs font-medium ${step <= index ? 'bg-neutral-950 text-white' : 'bg-neutral-100 text-neutral-700'}`}>{label}</span>
            ))}
          </div>
          <p className="mt-3 text-xs text-neutral-500">Green is the homeowner. Grey is the artisan. Amber notes stay inside BuildMyHouse.</p>
        </div>
        <div className="mt-4 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
          {detail.messages.map((message) => (
            <ThreadItem key={message.id} message={message} />
          ))}
          {(detail.nextStepCards?.cards || []).map((card) => (
            <div key={card.id} className="rounded-xl border border-dashed border-emerald-400 bg-emerald-50/70 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">Next-step card · shown to {card.who}</p>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-800">{card.app}</span>
              </div>
              <p className="mt-1 text-sm font-semibold text-emerald-950">{card.cardKey.replace(/_/g, ' ')}</p>
              <p className="mt-0.5 text-xs text-emerald-900">{card.reason} · {card.state}{card.tutorialOpened ? ' · tutorial opened' : ''}</p>
            </div>
          ))}
        </div>
        <form className="flex gap-2 border-t border-neutral-100 p-4" onSubmit={(event) => {
          event.preventDefault();
          const content = note.trim();
          if (!content) return;
          void run('note', async () => {
            await api.post(`/admin/job-chats/${detail.id}/notes`, { content });
            setNote('');
            load();
          });
        }}>
          <input className="flex-1 rounded-full border border-neutral-200 px-4 py-3 text-sm" placeholder="Write an internal note (not sent to the chat)" value={note} onChange={(event) => setNote(event.target.value)} />
          <button className="rounded-full bg-neutral-950 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50" type="submit" disabled={busy === 'note'}>Add note</button>
        </form>
      </section>

      <aside className="space-y-3 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pr-1">
        <div className="flex rounded-full bg-neutral-100 p-1">
          <button className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold ${tab === 'controls' ? 'bg-white shadow-sm' : 'text-neutral-500'}`} type="button" onClick={() => setTab('controls')}>Controls</button>
          <button className={`flex-1 rounded-full px-3 py-2 text-sm font-semibold ${tab === 'activity' ? 'bg-white shadow-sm' : 'text-neutral-500'}`} type="button" onClick={() => setTab('activity')}>Activity {detail.events?.length || 0}</button>
        </div>

        {tab === 'controls' ? (
          <>
            {needs.length ? (
              <section className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-rose-700"><AlertTriangle size={14} /> Needs you · {needs.length}</p>
                <div className="mt-3 space-y-4">
                  {needs.map((item) => (
                    <div key={item.title}>
                      <p className="text-sm font-semibold">{item.title}</p>
                      <p className="mt-0.5 text-xs text-neutral-600">{item.body}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {item.actions.map((action) => (
                          <button key={action.label} className={pillClass(action.tone)} type="button" disabled={Boolean(busy)} onClick={action.run}>{action.label}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Next-step cards for this job</p>
              <p className="mt-1 text-xs text-neutral-500">Pushes sent today: {detail.nextStepCards?.pushesToday || 0}</p>
              <p className="mt-3 text-xs font-semibold text-neutral-700">Job chat</p>
              {(detail.nextStepCards?.jobChat || []).length ? (detail.nextStepCards?.jobChat || []).map((card) => (
                <p key={card.id} className="mt-1 text-xs text-neutral-600">{card.app} · {card.who} · {card.cardKey.replace(/_/g, ' ')} · {card.state}</p>
              )) : <p className="mt-1 text-xs text-neutral-500">None yet</p>}
              <p className="mt-3 text-xs font-semibold text-neutral-700">Project chat</p>
              {(detail.nextStepCards?.projectChat || []).length ? (detail.nextStepCards?.projectChat || []).map((card) => (
                <p key={card.id} className="mt-1 text-xs text-neutral-600">{card.app} · {card.who} · {card.cardKey.replace(/_/g, ' ')} · {card.state}</p>
              )) : <p className="mt-1 text-xs text-neutral-500">None yet</p>}
            </section>

            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Stage {index + 1} of 5 · {STEPS[index]}</p>
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${ball.green ? 'bg-emerald-500 text-white' : 'bg-neutral-950 text-white'}`}>{ball.text}</span>
              </div>
              <div className="mt-3 flex gap-1">
                {STEPS.map((label, step) => <div key={label} className={`h-1.5 flex-1 rounded-full ${step <= index ? 'bg-neutral-950' : 'bg-neutral-200'}`} />)}
              </div>
              {stageAction ? (
                <div className="mt-4">
                  <p className="text-base font-semibold">{stageAction.title}</p>
                  <p className="mt-1 text-sm text-neutral-500">{stageAction.body}</p>
                  {stageAction.kind === 'project' && detail.projectId ? (
                    <Link className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-950 px-3 py-3 text-sm font-semibold text-white" href={`/projects/${detail.projectId}`}><FolderOpen size={16} /> Open project</Link>
                  ) : null}
                  {stageAction.kind === 'confirm' ? <button className="mt-3 w-full rounded-xl bg-neutral-950 px-3 py-3 text-sm font-semibold text-white disabled:opacity-50" type="button" disabled={Boolean(busy)} onClick={confirmPay}>Confirm payment</button> : null}
                  {stageAction.kind === 'remind' ? <button className="mt-3 w-full rounded-xl bg-neutral-950 px-3 py-3 text-sm font-semibold text-white disabled:opacity-50" type="button" disabled={Boolean(busy)} onClick={remind}>Remind artisan</button> : null}
                  {stageAction.kind === 'find' || stageAction.kind === 'invite' ? <button className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-neutral-950 px-3 py-3 text-sm font-semibold text-white" type="button" onClick={() => setFinder(true)}><Search size={16} /> {stageAction.kind === 'invite' ? 'Invite an artisan' : 'Find another artisan'}</button> : null}
                </div>
              ) : null}
            </section>

            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">People</p>
              <PersonCard
                name={detail.homeownerName || 'Homeowner'}
                role="Homeowner"
                phone={detail.homeownerPhone}
                badge="Joined"
                badgeTone="green"
                busy={busy}
                onCopy={() => void copyPhone(detail.homeownerPhone)}
                onResend={() => resend('homeowner')}
                onRemind={remind}
                freshLink={freshLink?.role === 'homeowner' ? freshLink : null}
              />
              {detail.providerName ? (
                <PersonCard
                  name={detail.providerName}
                  role="Artisan"
                  phone={detail.providerPhone}
                  badge={detail.providerOpenedNotAccepted ? 'Opened, not accepted' : detail.providerVerified ? 'Verified' : 'Not verified yet'}
                  badgeTone={detail.providerVerified ? 'green' : 'amber'}
                  busy={busy}
                  onCopy={() => void copyPhone(detail.providerPhone)}
                  onResend={() => resend('provider')}
                  onRemind={remind}
                  onSwap={() => setFinder(true)}
                  freshLink={freshLink?.role === 'provider' ? freshLink : null}
                />
              ) : (
                <PersonCard name="None assigned" role="Artisan" badge="Open" badgeTone="amber" busy={busy} disabled={detail.status === 'closed'} onInvite={detail.status === 'closed' ? undefined : () => setFinder(true)} />
              )}
            </section>

            <JobChatAdminExtras jobId={detail.id} />

            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Job summary</p>
              <SummaryRow
                label="Inspection"
                value={inspectionValue(detail)}
                hint={inspectionHint(detail)}
                status={inspectionStatus(detail.inspection?.status)}
              />
              <SummaryRow
                label="Agreement"
                value={detail.agreement?.money?.contractorAmount ? naira(detail.agreement.money.contractorAmount) : 'No quote sent'}
                status={!detail.agreement ? 'None yet' : detail.agreement.bothApproved || detail.agreement.status === 'accepted' ? `v${detail.agreement.version} accepted` : detail.agreement.status}
                action={detail.agreement ? { label: 'View', run: () => setAgreementOpen(true) } : { label: 'Draft', run: () => run('draft', async () => {
                  const result = await api.post<{ questions?: string[] }>(`/admin/job-chats/${detail.id}/agreements/generate`, {});
                  if (result.questions?.length) setError(result.questions.join(' '));
                  load();
                }) }}
              />
              <SummaryRow
                label="Payment"
                value={detail.fundingAmount || detail.agreement?.money?.firstStageDue ? naira(detail.fundingAmount || detail.agreement?.money?.firstStageDue) : 'Not due yet'}
                hint={detail.fundingConfirmedAt || detail.fundingDeclaredAt ? `Stage 1 · ${when(detail.fundingConfirmedAt || detail.fundingDeclaredAt)}` : 'Stage 1'}
                status={detail.fundingConfirmedAt ? 'Confirmed' : detail.fundingDeclaredAt ? 'Declared' : 'Not started'}
                action={detail.fundingDeclaredAt && !detail.fundingConfirmedAt && detail.providerVerified ? { label: 'Confirm', run: confirmPay } : undefined}
              />
              <SummaryRow
                label="Project"
                value={detail.projectId ? 'Linked' : 'Opens after payment'}
                status={detail.projectId ? 'Linked' : 'Not yet'}
                action={detail.projectId ? { label: 'Open project', href: `/projects/${detail.projectId}` } : undefined}
              />
            </section>
          </>
        ) : (
          <>
            {(detail.flags || []).length ? (
              <section className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-rose-700"><Phone size={14} /> Blocked contact attempts · {openFlags.length} open</p>
                <div className="mt-3 space-y-3">
                  {(detail.flags || []).map((flag) => (
                    <div key={flag.id} className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">{flag.kind === 'phone' ? 'Phone number' : flag.kind === 'email' ? 'Email address' : flag.kind === 'link' ? 'Contact link' : 'Flagged message'}</p>
                        <p className="text-xs text-neutral-500">{flag.personRole}, {flag.personName} · {when(flag.createdAt)}</p>
                      </div>
                      {flag.dismissedAt ? <span className="text-xs text-neutral-400">Reviewed</span> : (
                        <button className="inline-flex items-center gap-1 rounded-full border bg-white px-3 py-1.5 text-xs font-semibold" type="button" disabled={Boolean(busy)} onClick={() => dismiss([flag.id])}><Check size={12} /> Mark reviewed</button>
                      )}
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-neutral-500">{openFlags.some((flag) => blockedKind(flag.kind)) ? 'Messages were blocked, so nothing reached the other person. A reviewed flag stays in this list.' : 'These messages were sent and flagged for you to read.'}</p>
              </section>
            ) : null}

            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Invites and artisans</p>
              <div className="mt-3 space-y-3">
                {(detail.invitations || []).slice().reverse().slice(0, 8).map((invite) => {
                  const state = inviteState(invite);
                  return (
                    <div key={invite.id} className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">{invite.role === 'homeowner' ? 'Homeowner link' : invite.name || 'Artisan'}</p>
                        <p className="text-xs text-neutral-500">{invite.role === 'homeowner' ? (invite.name || 'Homeowner') : 'Artisan'}</p>
                      </div>
                      <span className={`text-right text-xs font-semibold ${state.tone}`}>{state.label}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Timeline</p>
                <span className="text-xs text-neutral-400">{flatRows.length} events</span>
              </div>
              <div className="mt-3 space-y-4">
                {timeline.map((day) => {
                  const rows = older ? day.rows : day.rows.filter((row) => flatRows.slice(0, 5).some((item) => item.id === row.id));
                  if (!rows.length) return null;
                  return (
                    <div key={day.label}>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{day.label}</p>
                      <div className="mt-2 space-y-3">
                        {rows.map((row) => (
                          <div key={row.id}>
                            <p className="text-sm">{row.title}</p>
                            {row.detail ? <p className="text-xs text-neutral-500">{row.detail}</p> : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              {hidden > 0 ? (
                <button className="mt-3 flex w-full items-center justify-center gap-1 text-sm text-neutral-500" type="button" onClick={() => setOlder(true)}>Show {hidden} older events <ChevronDown size={14} /></button>
              ) : null}
            </section>
          </>
        )}

        {link ? <p className="break-all rounded-xl bg-white px-3 py-2 text-xs text-neutral-600">Do not open this link yourself. Send it only to that person.</p> : null}
        {error ? <p className="rounded-xl bg-white px-3 py-2 text-sm text-red-600">{error}</p> : null}
        <div className="flex items-center justify-between px-1 pt-1">
          <span className="text-xs text-neutral-400">Danger zone</span>
          <button className="text-sm font-medium text-red-500 disabled:opacity-50" type="button" disabled={detail.status === 'closed' || Boolean(busy)} onClick={() => {
            if (!window.confirm('Close this job chat?')) return;
            void run('close', async () => { await api.post(`/admin/job-chats/${detail.id}/close`, {}); load(); });
          }}>Close this job chat</button>
        </div>
      </aside>

      {finder ? (
        <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/30 p-4 pt-16" onClick={() => setFinder(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="text-base font-semibold">{detail.providerName || detail.status === 'finding_replacement' ? 'Find another artisan' : 'Invite an artisan'}</p>
              <button className="text-neutral-400" type="button" onClick={() => setFinder(false)}>×</button>
            </div>
            <p className="mt-1 text-sm text-neutral-500">Search for a name, trade or area. You can also invite someone who is not on the app yet.</p>
            <div className="mt-3 flex items-center gap-2 rounded-xl border px-3">
              <Search size={16} className="text-neutral-400" />
              <input className="w-full py-2 text-sm outline-none" placeholder="Search name, trade or area" value={artisanQuery} onChange={(event) => setArtisanQuery(event.target.value)} />
            </div>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
              {artisans.map((artisan) => (
                <div key={`${artisan.userId || artisan.phone}-${artisan.name}`} className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold">{initials(artisan.name)}</span>
                    <div>
                      <p className="text-sm font-semibold">{artisan.name}</p>
                      <p className="text-xs text-neutral-500">{[artisan.trade, artisan.area].filter(Boolean).join(' · ')}</p>
                      <p className="text-xs">{artisan.verified ? <span className="text-emerald-600">Verified</span> : <span className="text-amber-600">Not verified yet</span>}{availabilityLabel(artisan.availability) ? <span className="text-neutral-500"> · {availabilityLabel(artisan.availability)}</span> : null}</p>
                    </div>
                  </div>
                  <button className="rounded-full bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" type="button" disabled={Boolean(busy)} onClick={() => assign(artisan.userId ? { providerUserId: artisan.userId, providerName: artisan.name, providerPhone: artisan.phone || undefined, providerEmail: artisan.email || undefined } : { providerName: artisan.name, providerPhone: artisan.phone || undefined, providerEmail: artisan.email || undefined })}>Assign</button>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-neutral-500">Not listed? Enter a name and email to invite them.</p>
            <div className="mt-2 grid gap-2">
              <div className="grid grid-cols-2 gap-2">
                <input className="rounded-xl border px-3 py-2 text-sm" placeholder="Name" value={manualName} onChange={(event) => setManualName(event.target.value)} />
                <input className="rounded-xl border px-3 py-2 text-sm" placeholder="Email" value={manualEmail} onChange={(event) => setManualEmail(event.target.value)} />
              </div>
              <input className="rounded-xl border px-3 py-2 text-sm" placeholder="Reason (optional)" value={reason} onChange={(event) => setReason(event.target.value)} />
              <button className="rounded-xl bg-neutral-950 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" type="button" disabled={Boolean(busy) || !manualName.trim() || !manualEmail.includes('@')} onClick={() => {
                assign({
                  providerName: manualName.trim() || undefined,
                  providerEmail: manualEmail.trim() || undefined,
                });
              }}>Invite this person</button>
            </div>
          </div>
        </div>
      ) : null}

      {agreementOpen && detail.agreement ? (
        <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/30 p-4 pt-16" onClick={() => setAgreementOpen(false)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="text-base font-semibold">{detail.agreement.title || 'Agreement'} · version {detail.agreement.version}</p>
              <button className="text-neutral-400" type="button" onClick={() => setAgreementOpen(false)}>×</button>
            </div>
            <p className="mt-1 text-xs uppercase tracking-wide text-neutral-400">{detail.agreement.status}</p>
            <p className="mt-3 whitespace-pre-wrap text-sm text-neutral-700">{detail.agreement.scope}</p>
            {detail.agreement.exclusions ? <p className="mt-3 text-sm text-neutral-500">Not included: {detail.agreement.exclusions}</p> : null}
            <div className="mt-4 space-y-2">
              {(detail.agreement.money?.stages || []).map((stage) => (
                <div key={stage.name} className="flex justify-between text-sm">
                  <span>{stage.name}</span>
                  <span>{naira(stage.depositDue || stage.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ThreadItem({ message }: { message: Message }) {
  if (message.visibility === 'admins') {
    return (
      <div className="mx-auto max-w-sm rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-sm">
        <p className="text-xs font-semibold text-amber-800">Note from {message.senderName || 'Admin'} (ops), only admins see this</p>
        <p className="mt-1 text-neutral-800">{message.content}</p>
      </div>
    );
  }
  if (message.type === 'system' || message.type === 'card') {
    return <p className="mx-auto max-w-md text-center text-sm text-neutral-500">{message.content}</p>;
  }
  const homeowner = message.senderRole === 'homeowner';
  const body = message.type === 'location'
    ? `${message.payload?.address || message.content}${message.payload?.landmark ? ` · ${message.payload.landmark}` : ''}`
    : message.type === 'file'
      ? 'Open document'
      : message.content;
  return (
    <div className={`flex ${homeowner ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${homeowner ? 'bg-emerald-50' : 'bg-neutral-100'}`}>
        <div className="text-xs font-semibold">{message.senderName}</div>
        {message.type === 'image' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={message.content} alt="" className="mt-1 h-36 w-56 rounded-xl bg-neutral-200 object-cover" />
        ) : message.type === 'file' ? (
          <a className="underline" href={message.content} target="_blank" rel="noreferrer">{body}</a>
        ) : <div className="mt-0.5 whitespace-pre-wrap">{body}</div>}
      </div>
    </div>
  );
}

function PersonCard({ name, role, phone, badge, badgeTone, busy, disabled, onCopy, onResend, onRemind, onSwap, onInvite, freshLink }: {
  name: string;
  role: string;
  phone?: string | null;
  badge: string;
  badgeTone: 'green' | 'amber';
  busy: string;
  disabled?: boolean;
  onCopy?: () => void;
  onResend?: () => void;
  onRemind?: () => void;
  onSwap?: () => void;
  onInvite?: () => void;
  freshLink?: { link: string; whatsapp: string } | null;
}) {
  return (
    <div className="mt-4 border-t border-neutral-100 pt-4 first:mt-3 first:border-0 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold">{initials(name)}</span>
          <div>
            <p className="text-sm font-semibold">{name}</p>
            <p className="text-[11px] uppercase tracking-wide text-neutral-400">{role}{phone ? <span className="ml-2 inline-flex items-center gap-1 normal-case tracking-normal text-neutral-600"><Phone size={11} />{phoneText(phone)}{onCopy ? <button type="button" onClick={onCopy} aria-label="Copy phone"><Copy size={12} /></button> : null}</span> : null}</p>
          </div>
        </div>
        <span className={`text-xs font-semibold ${badgeTone === 'green' ? 'text-emerald-600' : 'text-amber-600'}`}>{badge}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {onInvite ? <button className="rounded-full bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white" type="button" onClick={onInvite}>Invite an artisan</button> : (
          <>
            <button className="rounded-full border px-3 py-1.5 text-xs font-medium disabled:opacity-40" type="button" disabled={disabled || Boolean(busy)} onClick={onResend}>Send a new link</button>
            <button className="rounded-full border px-3 py-1.5 text-xs font-medium disabled:opacity-40" type="button" disabled={disabled || Boolean(busy)} onClick={onRemind}>Remind</button>
          </>
        )}
        {onSwap ? <button className="rounded-full border px-3 py-1.5 text-xs font-medium" type="button" onClick={onSwap}>Swap artisan</button> : null}
      </div>
      {freshLink ? (
        <div className="mt-3 space-y-2 rounded-xl bg-neutral-50 p-3">
          <p className="text-xs text-neutral-500">Do not open this link yourself. Send it only to this person.</p>
          <p className="break-all text-xs text-neutral-700">{freshLink.link}</p>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-full border px-3 py-1.5 text-xs font-medium" type="button" onClick={() => { void navigator.clipboard.writeText(freshLink.link); }}>Copy link</button>
            <a className="rounded-full border px-3 py-1.5 text-xs font-medium" href={`mailto:?subject=${encodeURIComponent('Your BuildMyHouse job chat')}&body=${encodeURIComponent(`${freshLink.link}\n\nThis link is only for you. Please do not forward it.`)}`}>Send by email</a>
            {freshLink.whatsapp ? <a className="rounded-full border px-3 py-1.5 text-xs font-medium" href={freshLink.whatsapp} target="_blank" rel="noreferrer">Send on WhatsApp</a> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SummaryRow({ label, value, hint, status, action }: {
  label: string;
  value: string;
  hint?: string;
  status: string;
  action?: { label: string; run?: () => void; href?: string };
}) {
  const good = /accepted|confirmed|linked/i.test(status);
  return (
    <div className="mt-3 flex items-start justify-between gap-3 border-t border-neutral-100 pt-3 first:mt-2">
      <div>
        <p className="text-sm text-neutral-500">{label}</p>
        <p className="text-sm font-medium">{value}</p>
        {hint ? <p className="text-xs text-neutral-400">{hint}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        <span className={`text-xs font-semibold ${good ? 'text-emerald-600' : 'text-neutral-400'}`}>{status}</span>
        {action?.href ? <Link className="rounded-lg border px-2 py-1 text-xs" href={action.href}>{action.label}</Link> : null}
        {action?.run ? <button className="rounded-lg border px-2 py-1 text-xs font-medium" type="button" onClick={action.run}>{action.label}</button> : null}
      </div>
    </div>
  );
}

function pillClass(tone: 'plain' | 'amber' | 'black') {
  if (tone === 'black') return 'rounded-full bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white';
  if (tone === 'amber') return 'rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800';
  return 'rounded-full border bg-white px-3 py-1.5 text-xs font-semibold';
}

function artisanIsSilent(detail: Detail) {
  if (!detail.providerJoinedAt || detail.lastProviderMessageAt || detail.inspection?.status || detail.agreement) return false;
  if (detail.status === 'project_active' || detail.status === 'closed' || detail.status === 'finding_replacement') return false;
  return Date.now() - new Date(detail.providerJoinedAt).getTime() >= 15 * 60 * 1000;
}

function ballLabel(detail: Detail, index: number) {
  if (detail.status === 'closed') return { text: 'Closed', green: false };
  if (index === 4) return { text: 'Now on the project', green: true };
  if (detail.status === 'awaiting_approval') return { text: 'Ball is with the homeowner', green: false };
  if (detail.status === 'funding_pending' || detail.status === 'finding_replacement' || !detail.providerName) return { text: 'Ball is with you', green: false };
  return { text: 'Ball is with the artisan', green: false };
}

function stageCard(detail: Detail, version?: number) {
  if (detail.status === 'closed') return null;
  if (!detail.providerName) return { kind: 'invite' as const, title: 'Invite an artisan', body: 'The homeowner is waiting. Pick someone on the app, or invite a new artisan by email.' };
  if (detail.providerAcceptLabel) return { kind: 'find' as const, title: detail.providerAcceptLabel, body: 'They can accept from the chat. The job stays as it is until they tap Accept.' };
  if (detail.status === 'finding_replacement') return { kind: 'find' as const, title: 'Choose a new artisan', body: 'Pick someone and we send the invite.' };
  if (detail.fundingDeclaredAt && !detail.fundingConfirmedAt && detail.providerVerified) {
    return { kind: 'confirm' as const, title: 'Confirm the first payment', body: `Artisan is verified and version ${version || 1} is approved.` };
  }
  if (detail.status === 'project_active') return { kind: 'project' as const, title: 'Funded and running', body: `Version ${version || 1} approved, first payment confirmed.` };
  if (artisanIsSilent(detail)) {
    return { kind: 'remind' as const, title: 'Artisan to reply', body: `Joined ${ago(detail.providerJoinedAt)} and has not written yet.` };
  }
  return null;
}

function needItems(detail: Detail, flags: Flag[], actions: {
  remind: () => void;
  confirmPay: () => void;
  requestVerification: () => void;
  dismiss: (ids: string[]) => void;
  openActivity: () => void;
  openFinder: () => void;
}) {
  const items: Array<{ title: string; body: string; actions: Array<{ label: string; tone: 'plain' | 'amber' | 'black'; run: () => void }> }> = [];
  if (!detail.providerName && detail.status !== 'closed') {
    items.push({
      title: 'Customer needs an artisan',
      body: `${detail.homeownerName || 'A homeowner'} started this job chat. No artisan has joined yet.`,
      actions: [{ label: 'Invite an artisan', tone: 'black', run: actions.openFinder }],
    });
  }
  if (detail.providerAcceptLabel) {
    items.push({ title: detail.providerAcceptLabel, body: 'They opened the chat. The job stays as it is until they tap Accept.', actions: [] });
  } else if (detail.status === 'finding_replacement') {
    items.push({ title: 'Finding another artisan', body: 'Previous artisan declined. Homeowner was told.', actions: [{ label: 'Invite an artisan', tone: 'black', run: actions.openFinder }] });
  }
  if (detail.fundingDeclaredAt && !detail.fundingConfirmedAt) {
    items.push({
      title: 'Homeowner says payment was sent',
      body: `${naira(detail.fundingAmount)} declared ${when(detail.fundingDeclaredAt)}. Check the bank first.`,
      actions: detail.providerVerified ? [{ label: 'Confirm payment', tone: 'black' as const, run: actions.confirmPay }] : [],
    });
  }
  if (artisanIsSilent(detail)) {
    items.push({
      title: 'Artisan has not replied',
      body: `Joined ${ago(detail.providerJoinedAt)}, no message yet.`,
      actions: [
        { label: 'Remind artisan', tone: 'plain', run: actions.remind },
        { label: 'Swap artisan', tone: 'plain', run: actions.openFinder },
      ],
    });
  }
  if (detail.providerName && !detail.providerVerified && !detail.fundingConfirmedAt && detail.status !== 'finding_replacement') {
    items.push({
      title: 'Artisan not verified yet',
      body: 'Payment cannot be confirmed until this is done.',
      actions: [{ label: 'Request verification', tone: 'amber', run: actions.requestVerification }],
    });
  }
  const groups = new Map<string, Flag[]>();
  for (const flag of flags) {
    const key = blockedKind(flag.kind) ? flag.kind : 'intent';
    groups.set(key, [...(groups.get(key) || []), flag]);
  }
  for (const [kind, rows] of groups) {
    const latest = rows[0];
    items.push({
      title: kindTitle(kind, rows.length),
      body: `${latest?.personRole || 'Person'}, ${latest?.personName || 'someone'} · ${when(latest?.createdAt)}. ${blockedKind(kind) ? 'Nothing was sent.' : 'The message was sent.'}`,
      actions: [
        { label: rows.length > 2 ? 'Mark all reviewed' : rows.length === 2 ? 'Mark both reviewed' : 'Mark reviewed', tone: 'plain', run: () => actions.dismiss(rows.map((row) => row.id)) },
        ...(rows.length > 1 ? [{ label: 'Details', tone: 'plain' as const, run: actions.openActivity }] : []),
      ],
    });
  }
  return items;
}

function inspectionValue(detail: Detail) {
  const inspection = detail.inspection;
  if (!inspection?.status) return 'Not proposed yet';
  const day = inspection.day ? when(inspection.day) : '';
  return [day, inspection.window].filter(Boolean).join(', ') || 'Proposed';
}

function inspectionHint(detail: Detail) {
  const inspection = detail.inspection;
  if (!inspection?.status) return '';
  return [inspection.address, inspection.free ? 'free' : ''].filter(Boolean).join(' · ');
}

function inspectionStatus(status?: string | null) {
  if (status === 'accepted') return 'Accepted';
  if (status === 'proposed') return 'Proposed';
  if (status === 'rescheduled') return 'Rescheduled';
  return 'None yet';
}

function inviteState(invite: Invite) {
  if (invite.declinedAt) return { label: 'Declined, not this time', tone: 'text-neutral-400' };
  if (invite.revokedAt) return { label: 'Replaced by admin', tone: 'text-neutral-400' };
  if (invite.consumedAt) return { label: invite.role === 'homeowner' ? 'Opened' : 'Active', tone: 'text-emerald-600' };
  if (new Date(invite.expiresAt).getTime() < Date.now()) return { label: 'Expired', tone: 'text-neutral-400' };
  return { label: 'Sent', tone: 'text-neutral-600' };
}

function eventTitle(event: JobEvent) {
  const version = event.payload?.version;
  const titles: Record<string, string> = {
    conversation_created: 'Job chat opened',
    participant_joined: 'Someone joined',
    provider_accepted: 'Artisan accepted the job',
    provider_declined: 'Artisan declined',
    provider_left: 'Artisan left the job',
    reassignment_started: 'Finding another artisan',
    agreement_drafted: 'Agreement drafted from the chat',
    agreement_accepted: version ? `Agreement version ${version} accepted` : 'Agreement accepted',
    changes_requested: 'Changes requested on the agreement',
    funding_declared: 'Homeowner said payment was sent',
    project_activated: 'Project opened',
    reminder_sent: 'Reminder sent',
    verification_requested: 'Verification requested',
    contact_blocked: 'A contact detail was blocked',
    invitation_reissued: 'A new link was sent',
    new_link_requested: 'Someone asked for a new link',
  };
  return titles[event.type] || event.type.split('_').join(' ');
}

function eventDetail(event: JobEvent) {
  const bits: string[] = [];
  if (event.type === 'funding_declared' && event.payload?.amount) bits.push(naira(event.payload.amount));
  if (event.type === 'agreement_accepted') bits.push('Both parties approved');
  if (event.actorName) bits.push(event.actorOps ? `${event.actorName} (ops)` : event.actorName);
  bits.push(clock(event.createdAt));
  return bits.filter(Boolean).join(' · ');
}

function availabilityLabel(value?: string | null) {
  if (value === 'available_today') return 'Available today';
  if (value === 'available') return 'Available';
  if (value === 'by_appointment') return 'By appointment';
  if (value === 'busy') return 'Busy';
  if (value === 'unavailable') return 'Unavailable';
  return '';
}
