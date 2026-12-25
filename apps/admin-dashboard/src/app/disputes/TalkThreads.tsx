'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type Thread = {
  id: string;
  projectId: string;
  projectName: string;
  city?: string | null;
  person: { id: string; fullName: string; role: string; email: string };
  lastMessage: string;
};

type OpenThread = {
  projectId: string;
  projectName: string;
  person: { id: string; fullName: string; role: string };
  messages: Array<{ id: string; senderId: string; content: string; type?: string; createdAt: string }>;
};

export default function TalkThreads() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selected, setSelected] = useState<Thread | null>(null);
  const [open, setOpen] = useState<OpenThread | null>(null);
  const [reply, setReply] = useState('');
  const [role, setRole] = useState('Property lawyer');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [notice, setNotice] = useState('');

  const load = async () => {
    const rows = await api.get<Thread[]>('/admin/talk');
    setThreads(rows);
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!selected) {
      setOpen(null);
      return;
    }
    void api.get<OpenThread>(`/admin/talk/${selected.projectId}/${selected.person.id}`).then(setOpen);
  }, [selected]);

  const send = async () => {
    if (!selected || !reply.trim()) return;
    await api.post(`/admin/talk/${selected.projectId}/${selected.person.id}`, { content: reply.trim() });
    setReply('');
    const fresh = await api.get<OpenThread>(`/admin/talk/${selected.projectId}/${selected.person.id}`);
    setOpen(fresh);
    await load();
  };

  const addContractor = async () => {
    if (!selected) return;
    await api.post(`/admin/talk/${selected.projectId}/contractors`, { role, name, email });
    setNotice('Invite sent. A private chat with the homeowner is open.');
    setName('');
    setEmail('');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      <div className="bg-white rounded-xl shadow">
        <div className="p-4 border-b flex items-center justify-between">
          <h2 className="text-lg font-semibold">Private threads</h2>
          <span className="text-xs text-gray-400">{threads.length} open</span>
        </div>
        <div className="divide-y">
          {threads.length === 0 ? (
            <p className="p-6 text-sm text-gray-500">No Talk to BuildMyHouse threads yet.</p>
          ) : threads.map((thread) => (
            <button
              key={thread.id}
              type="button"
              onClick={() => setSelected(thread)}
              className={`w-full text-left p-4 hover:bg-gray-50 ${selected?.id === thread.id ? 'bg-lime-50' : ''}`}
            >
              <p className="font-semibold">{thread.person.fullName} · {thread.person.role === 'homeowner' ? 'Homeowner' : 'Contractor'}</p>
              <p className="text-sm text-gray-500">{thread.projectName}{thread.city ? `, ${thread.city}` : ''}</p>
              <p className="text-sm text-gray-700 mt-1 truncate">{thread.lastMessage || 'No messages yet'}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl shadow flex flex-col min-h-[520px]">
        {open ? (
          <>
            <div className="p-4 border-b">
              <p className="font-semibold">{open.person.fullName}</p>
              <p className="text-sm text-gray-500">{open.projectName} · private thread</p>
            </div>
            <div className="flex-1 p-4 space-y-3 overflow-y-auto">
              {open.messages.map((message) => (
                <div key={message.id} className={`max-w-[80%] rounded-2xl px-4 py-3 ${message.senderId === open.person.id ? 'bg-gray-100' : 'bg-black text-white ml-auto'}`}>
                  {message.type === 'image' ? (
                    <a href={message.content} target="_blank" rel="noreferrer"><img src={message.content} alt="Attachment" className="max-w-full rounded-xl" /></a>
                  ) : message.type === 'file' ? (
                    <a href={message.content} target="_blank" rel="noreferrer" className="text-sm underline">Open attachment</a>
                  ) : (
                    <p className="text-sm">{message.content}</p>
                  )}
                </div>
              ))}
            </div>
            <div className="p-4 border-t flex gap-2">
              <input
                value={reply}
                onChange={(event) => setReply(event.target.value)}
                placeholder={`Reply to ${open.person.fullName.split(' ')[0]}...`}
                className="flex-1 border rounded-full px-4 py-2 text-sm"
              />
              <button type="button" onClick={() => void send()} className="w-10 h-10 rounded-full bg-black text-white">→</button>
            </div>
          </>
        ) : (
          <p className="p-8 text-gray-500">Open a thread to reply.</p>
        )}
      </div>

      <div className="bg-white rounded-xl shadow p-4">
        <h2 className="text-lg font-semibold">Add a contractor</h2>
        <p className="text-sm text-gray-500 mt-1">Adds this person to the project and opens a new private chat. The invite goes by email with a code.</p>
        <label className="block text-sm mt-4">Role</label>
        <input value={role} onChange={(event) => setRole(event.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1" />
        <label className="block text-sm mt-3">Name</label>
        <input value={name} onChange={(event) => setName(event.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1" />
        <label className="block text-sm mt-3">Email</label>
        <input value={email} onChange={(event) => setEmail(event.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1" />
        <button
          type="button"
          disabled={!selected}
          onClick={() => void addContractor()}
          className="mt-4 w-full rounded-full bg-[#C6F432] py-3 font-semibold disabled:opacity-50"
        >
          Send invite and open chat
        </button>
        {notice ? <p className="text-sm text-gray-600 mt-3">{notice}</p> : null}
      </div>
    </div>
  );
}
