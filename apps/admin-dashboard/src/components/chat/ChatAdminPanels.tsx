'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

type HistoryRow = {
  id: string;
  at: string;
  channel: string;
  status: string;
  sentBy: string;
};

type Person = {
  invitationId?: string;
  linkId?: string;
  userId?: string | null;
  name: string;
  role: string;
  maskedPhone?: string | null;
  phoneStatus: string;
  phoneVerifiedAt?: string | null;
  firstPhoneFromLink?: boolean;
  preferredChannel?: string | null;
  remindersPaused?: boolean;
  channels?: string[];
  history?: HistoryRow[];
};

type Limits = {
  codesToday: number;
  codeLimit: number;
  reminderSmsToday: number;
  reminderLimit: number;
  whatsappRecipients: number;
  whatsappLimit: number;
};

type ReminderItem = {
  id: string;
  at: string;
  person: string;
  userId?: string | null;
  conversationId?: string | null;
  chat: string;
  channel: string;
  status: string;
  reason?: string | null;
};

function when(value?: string | null) {
  if (!value) return '';
  return new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function LimitsLine({ limits }: { limits?: Limits | null }) {
  if (!limits) return null;
  return (
    <p className="mt-2 text-xs text-neutral-500">
      Codes today {limits.codesToday} of {limits.codeLimit}. Reminder SMS today {limits.reminderSmsToday}. WhatsApp recipients {limits.whatsappRecipients} of {limits.whatsappLimit}.
    </p>
  );
}

export function PersonVerificationCard({
  person,
  busy,
  onSend,
  onPhone,
  onPause,
}: {
  person: Person;
  busy?: boolean;
  onSend: (channel: string) => void;
  onPhone: (phone: string, backup?: boolean) => void;
  onPause?: (paused: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const channels = person.channels?.length ? person.channels : ['email'];
  return (
    <div className="mt-3 rounded-xl bg-neutral-50 p-3">
      <p className="text-sm font-medium">{person.phoneStatus}{person.phoneVerifiedAt ? ` · ${when(person.phoneVerifiedAt)}` : ''}</p>
      {person.maskedPhone ? <p className="text-xs text-neutral-500">{person.maskedPhone}</p> : null}
      {person.firstPhoneFromLink ? <p className="text-xs text-neutral-500">First phone added from the link</p> : null}
      <p className="text-xs text-neutral-500">Preferred channel: {person.preferredChannel || 'not chosen yet'}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {channels.map((channel) => (
          <button key={channel} className="rounded-full border px-3 py-1.5 text-xs font-medium disabled:opacity-40" type="button" disabled={busy} onClick={() => onSend(channel)}>
            Send a new code by {channel}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <input className="rounded-lg border px-2 py-1 text-xs" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Nigerian number" />
        <button className="rounded-full border px-3 py-1.5 text-xs font-medium" type="button" disabled={busy || !phone} onClick={() => onPhone(phone)}>Save phone</button>
        <button className="rounded-full border px-3 py-1.5 text-xs font-medium" type="button" disabled={busy || !phone} onClick={() => onPhone(phone, true)}>Save backup number</button>
      </div>
      {onPause && person.userId ? (
        <label className="mt-2 flex items-center gap-2 text-xs text-neutral-600">
          <input type="checkbox" checked={Boolean(person.remindersPaused)} onChange={(event) => onPause(event.target.checked)} />
          Pause reminders for this person in all their chats
        </label>
      ) : null}
      <button className="mt-2 text-xs font-medium text-neutral-600" type="button" onClick={() => setOpen((value) => !value)}>
        {open ? 'Hide code history' : 'Code history'}
      </button>
      {open ? (
        <ul className="mt-2 space-y-1 text-xs text-neutral-600">
          {(person.history || []).length ? (person.history || []).map((row) => (
            <li key={row.id}>{when(row.at)} · {row.channel} · {row.status} · {row.sentBy}</li>
          )) : <li>No codes sent yet.</li>}
        </ul>
      ) : null}
    </div>
  );
}

export function ReminderLog({
  items,
  people,
  onPause,
}: {
  items: ReminderItem[];
  people?: Array<{ userId: string; name: string; remindersPaused?: boolean }>;
  onPause?: (userId: string, paused: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-4">
      <button className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400" type="button" onClick={() => setOpen((value) => !value)}>
        Reminder log
      </button>
      {people?.length && onPause ? (
        <div className="mt-3 space-y-2">
          {people.map((person) => (
            <label key={person.userId} className="flex items-center gap-2 text-xs text-neutral-600">
              <input type="checkbox" checked={Boolean(person.remindersPaused)} onChange={(event) => onPause(person.userId, event.target.checked)} />
              Pause reminders for {person.name} in all their chats
            </label>
          ))}
        </div>
      ) : null}
      {open ? (
        <ul className="mt-3 space-y-2 text-xs text-neutral-600">
          {items.length ? items.map((item) => (
            <li key={item.id}>{when(String(item.at))} · {item.person} · {item.chat} · {item.channel} · {item.status}{item.reason ? ` · ${item.reason}` : ''}</li>
          )) : <li>No reminders yet.</li>}
        </ul>
      ) : null}
    </section>
  );
}

export function JobChatAdminExtras({ jobId }: { jobId: string }) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const verification = useQuery({
    queryKey: ['job-chat-verification', jobId],
    queryFn: () => api.get<{ people: Person[]; limits: Limits }>(`/admin/job-chats/${jobId}/verification`),
  });
  const reminders = useQuery({
    queryKey: ['job-chat-reminders', jobId],
    queryFn: () => api.get<{ items: ReminderItem[]; limits: Limits }>(`/admin/job-chats/${jobId}/reminders`),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['job-chat-verification', jobId] });
    void queryClient.invalidateQueries({ queryKey: ['job-chat-reminders', jobId] });
  };
  const send = useMutation({
    mutationFn: (input: { invitationId?: string; userId?: string | null; channel: string }) =>
      api.post(`/admin/job-chats/${jobId}/verification/send`, input),
    onSuccess: () => { setMessage('A new code was sent.'); refresh(); },
    onError: (error: Error) => setMessage(error.message),
  });
  const phone = useMutation({
    mutationFn: (input: { invitationId?: string; userId?: string | null; phone: string; backup?: boolean }) =>
      api.post(`/admin/job-chats/${jobId}/verification/phone`, input),
    onSuccess: () => { setMessage('Phone saved. It stays unverified until they enter a code.'); refresh(); },
    onError: (error: Error) => setMessage(error.message),
  });
  const pause = useMutation({
    mutationFn: (input: { userId: string; paused: boolean }) =>
      api.patch(`/admin/job-chats/${jobId}/reminders/pause`, input),
    onSuccess: refresh,
    onError: (error: Error) => setMessage(error.message),
  });
  return (
    <>
      <section className="rounded-2xl border border-neutral-200 bg-white p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Sign-in codes</p>
        <LimitsLine limits={verification.data?.limits} />
        {message ? <p className="mt-2 text-xs text-neutral-600">{message}</p> : null}
        {(verification.data?.people || []).map((person) => (
          <div key={person.invitationId || person.userId || person.name} className="mt-3">
            <p className="text-sm font-semibold">{person.name}</p>
            <PersonVerificationCard
              person={person}
              busy={send.isPending || phone.isPending || pause.isPending}
              onSend={(channel) => send.mutate({ invitationId: person.invitationId, userId: person.userId, channel })}
              onPhone={(value, backup) => phone.mutate({ invitationId: person.invitationId, userId: person.userId, phone: value, backup })}
              onPause={person.userId ? (paused) => pause.mutate({ userId: person.userId as string, paused }) : undefined}
            />
          </div>
        ))}
      </section>
      <ReminderLog items={reminders.data?.items || []} />
    </>
  );
}

export function ProjectReminderPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const reminders = useQuery({
    queryKey: ['project-reminders', projectId],
    queryFn: () => api.get<{ items: ReminderItem[]; chats: Array<{ conversationId: string; title: string; people: Array<{ userId: string; name: string; remindersPaused?: boolean }> }> }>(`/admin/projects/${projectId}/reminders`),
  });
  const pause = useMutation({
    mutationFn: (input: { userId: string; paused: boolean }) =>
      api.patch(`/admin/projects/${projectId}/reminders/pause`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project-reminders', projectId] }),
  });
  return (
    <div className="space-y-3">
      {(reminders.data?.chats || []).map((chat) => (
        <ReminderLog
          key={chat.conversationId}
          items={(reminders.data?.items || []).filter((item) => item.conversationId === chat.conversationId)}
          people={chat.people}
          onPause={(userId, paused) => pause.mutate({ userId, paused })}
        />
      ))}
      {!(reminders.data?.chats || []).length ? <ReminderLog items={reminders.data?.items || []} /> : null}
    </div>
  );
}

export function AccessVerificationExtras({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const verification = useQuery({
    queryKey: ['project-access-verification', projectId],
    queryFn: () => api.get<{ people: Person[]; limits: Limits }>(`/project-access/admin/projects/${projectId}/verification`),
  });
  const send = useMutation({
    mutationFn: (input: { linkId: string; channel: string }) =>
      api.post(`/project-access/admin/links/${input.linkId}/verification/send`, { channel: input.channel }),
    onSuccess: () => { setMessage('A new code was sent.'); void queryClient.invalidateQueries({ queryKey: ['project-access-verification', projectId] }); },
    onError: (error: Error) => setMessage(error.message),
  });
  const phone = useMutation({
    mutationFn: (input: { linkId: string; phone: string }) =>
      api.post(`/project-access/admin/links/${input.linkId}/verification/phone`, { phone: input.phone }),
    onSuccess: () => { setMessage('Phone saved. It stays unverified until they enter a code.'); void queryClient.invalidateQueries({ queryKey: ['project-access-verification', projectId] }); },
    onError: (error: Error) => setMessage(error.message),
  });
  if (!verification.data?.people?.length) return null;
  return (
    <div className="space-y-2">
      <LimitsLine limits={verification.data.limits} />
      {message ? <p className="text-xs text-gray-600">{message}</p> : null}
      {verification.data.people.map((person) => (
        <div key={person.linkId}>
          <p className="text-sm font-medium">{person.name}</p>
          <PersonVerificationCard
            person={person}
            busy={send.isPending || phone.isPending}
            onSend={(channel) => person.linkId && send.mutate({ linkId: person.linkId, channel })}
            onPhone={(value) => person.linkId && phone.mutate({ linkId: person.linkId, phone: value })}
          />
        </div>
      ))}
    </div>
  );
}
