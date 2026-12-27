'use client';

import { useEffect, useMemo, useState } from 'react';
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

type GroupOption = {
  projectId: string;
  projectName: string;
  homeowner: { id: string; name: string; alwaysIncluded: boolean };
  contractors: Array<{ id: string; name: string; role: string; joined: boolean }>;
};

type GroupSummary = {
  id: string;
  name: string;
  memberCount: number;
  members: Array<{ id: string; name: string; role: string }>;
  lastMessage?: string;
};

type OpenGroup = GroupSummary & {
  readOnly?: boolean;
  contactsOpen?: boolean;
  messages: Array<{ id: string; senderId: string; content: string; type?: string; createdAt: string; sender?: { fullName?: string } }>;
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
  const [groupName, setGroupName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [options, setOptions] = useState<GroupOption | null>(null);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [openGroup, setOpenGroup] = useState<OpenGroup | null>(null);
  const [groupNotice, setGroupNotice] = useState('');
  const [creating, setCreating] = useState(false);

  const load = async () => {
    const rows = await api.get<Thread[]>('/admin/talk');
    setThreads(rows);
  };

  const loadGroups = async (projectId: string) => {
    const [nextOptions, nextGroups] = await Promise.all([
      api.get<GroupOption>(`/admin/talk/${projectId}/group-options`),
      api.get<GroupSummary[]>(`/admin/talk/${projectId}/groups`),
    ]);
    setOptions(nextOptions);
    setGroups(nextGroups);
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!selected) {
      setOpen(null);
      setOptions(null);
      setGroups([]);
      setOpenGroup(null);
      return;
    }
    void api.get<OpenThread>(`/admin/talk/${selected.projectId}/${selected.person.id}`).then(setOpen);
    void loadGroups(selected.projectId).catch((error: Error) => setGroupNotice(error.message));
    setPicked([]);
    setGroupName('');
    setOpenGroup(null);
    setGroupNotice('');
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
    await loadGroups(selected.projectId);
  };

  const joined = useMemo(() => (options?.contractors || []).filter((row) => row.joined), [options]);
  const canCreate = Boolean(selected && groupName.trim() && picked.length >= 2 && joined.length >= 2);

  const togglePick = (id: string, allowed: boolean) => {
    if (!allowed) return;
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  const createGroup = async () => {
    if (!selected || !canCreate) return;
    setCreating(true);
    setGroupNotice('');
    try {
      const created = await api.post<OpenGroup>(`/admin/talk/${selected.projectId}/groups`, {
        name: groupName.trim(),
        contractorIds: picked,
      });
      setGroupName('');
      setPicked([]);
      await loadGroups(selected.projectId);
      setOpenGroup(created);
      setGroupNotice('Group created. The homeowner and the contractors you picked can open it now.');
    } catch (error: any) {
      setGroupNotice(error?.message || 'The group was not created.');
    } finally {
      setCreating(false);
    }
  };

  const viewGroup = async (groupId: string) => {
    if (!selected) return;
    const group = await api.get<OpenGroup>(`/admin/talk/${selected.projectId}/groups/${groupId}`);
    setOpenGroup(group);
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
        {openGroup ? (
          <>
            <div className="p-4 border-b flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{openGroup.name}</p>
                <p className="text-sm text-gray-500">{selected?.projectName} · group · read only</p>
              </div>
              <button type="button" onClick={() => setOpenGroup(null)} className="text-sm text-gray-500">Back to thread</button>
            </div>
            <div className="flex-1 p-4 space-y-3 overflow-y-auto">
              {openGroup.messages.map((message) => (
                <div key={message.id} className={`max-w-[80%] rounded-2xl px-4 py-3 ${message.type === 'system' ? 'bg-transparent mx-auto text-center' : 'bg-gray-100'}`}>
                  {message.type !== 'system' && message.sender?.fullName ? (
                    <p className="text-xs text-gray-500 mb-1">{message.sender.fullName}</p>
                  ) : null}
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
            <p className="p-4 border-t text-sm text-gray-500">You can read this group. Members send the messages.</p>
          </>
        ) : open ? (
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

      <div className="space-y-6">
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

        <div className="bg-white rounded-xl shadow p-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-semibold">Create a group</h2>
            {selected ? <span className="text-xs text-gray-400 text-right">{selected.projectName}</span> : null}
          </div>
          <p className="text-sm text-gray-500 mt-1">Only BuildMyHouse creates groups. The homeowner is always in the group. Pick at least two contractors on this project.</p>
          {!selected ? (
            <p className="text-sm text-gray-500 mt-4">Open a thread to create a group for that project.</p>
          ) : (
            <>
              <label className="block text-sm mt-4">Group name</label>
              <input
                value={groupName}
                onChange={(event) => setGroupName(event.target.value)}
                placeholder="GC and Electrician"
                className="w-full border rounded-lg px-3 py-2 mt-1"
              />
              <p className="block text-sm mt-4">Members</p>
              <div className="mt-2 space-y-2">
                <div className="flex items-center justify-between rounded-xl border px-3 py-3">
                  <div>
                    <p className="font-medium">{options?.homeowner?.name || 'Homeowner'}</p>
                    <p className="text-xs text-gray-500">Homeowner</p>
                  </div>
                  <span className="text-xs font-semibold rounded-full bg-[#C6F432] px-2 py-1">Always included</span>
                </div>
                {(options?.contractors || []).map((contractor) => {
                  const checked = picked.includes(contractor.id);
                  return (
                    <button
                      key={contractor.id}
                      type="button"
                      disabled={!contractor.joined}
                      onClick={() => togglePick(contractor.id, contractor.joined)}
                      className={`w-full flex items-center justify-between rounded-xl border px-3 py-3 text-left ${checked ? 'border-black' : ''} ${contractor.joined ? '' : 'opacity-50'}`}
                    >
                      <div>
                        <p className="font-medium">{contractor.name}</p>
                        <p className="text-xs text-gray-500">{contractor.joined ? contractor.role : `${contractor.role} · has not joined yet`}</p>
                      </div>
                      <span className={`w-5 h-5 rounded border flex items-center justify-center text-xs ${checked ? 'bg-black text-white border-black' : 'border-gray-300'}`}>
                        {checked ? '✓' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
              {joined.length < 2 ? (
                <p className="text-sm text-gray-500 mt-3">At least two contractors need to join this project before you can create a group.</p>
              ) : picked.length < 2 ? (
                <p className="text-sm text-gray-500 mt-3">Pick at least two contractors who have joined.</p>
              ) : null}
              <button
                type="button"
                disabled={!canCreate || creating}
                onClick={() => void createGroup()}
                className="mt-4 w-full rounded-full bg-[#C6F432] py-3 font-semibold disabled:opacity-50"
              >
                {creating ? 'Creating group...' : 'Create group'}
              </button>
              {groupNotice ? <p className="text-sm text-gray-600 mt-3">{groupNotice}</p> : null}
              <div className="mt-5 flex items-center justify-between">
                <p className="text-sm font-semibold">Groups on this project</p>
                <p className="text-xs text-gray-400">{groups.length ? `${groups.length}` : 'None yet'}</p>
              </div>
              <div className="mt-2 space-y-2">
                {groups.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => void viewGroup(group.id)}
                    className="w-full text-left rounded-xl border px-3 py-3 hover:bg-gray-50"
                  >
                    <p className="font-medium">{group.name}</p>
                    <p className="text-xs text-gray-500">{group.memberCount} members · {(group.members || []).map((member) => member.name).join(', ')}</p>
                    <p className="text-sm text-gray-600 mt-1 truncate">{group.lastMessage || 'No messages yet'}</p>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
