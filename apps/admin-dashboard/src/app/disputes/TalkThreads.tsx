'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';

type Thread = {
  id: string;
  projectId: string;
  projectName: string;
  city?: string | null;
  projectStatus?: string | null;
  address?: string | null;
  person: { id: string; fullName: string; role: string; email: string };
  lastMessage: string;
  general?: boolean;
};

type ContractorHit = {
  userId: string | null;
  name: string;
  trade: string;
  area: string;
  verified: boolean;
  email: string | null;
};

function matchesQuery(values: Array<string | null | undefined>, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return values.some((value) => String(value || '').toLowerCase().includes(needle));
}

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

type GroupPerson = { id: string; name: string; role: string; homeowner?: boolean; removedAt?: string | null };

type OpenGroup = Omit<GroupSummary, 'members'> & {
  readOnly?: boolean;
  contactsOpen?: boolean;
  closed?: boolean;
  members: GroupPerson[];
  removedMembers?: GroupPerson[];
  history?: Array<{ text: string; at?: string; by?: string }>;
  messages: Array<{ id: string; senderId: string; content: string; type?: string; createdAt: string; sender?: { fullName?: string } }>;
};

function whenLabel(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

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
  const [readmitUser, setReadmitUser] = useState<GroupPerson | null>(null);
  const [hideOut, setHideOut] = useState(false);
  const [groupBusy, setGroupBusy] = useState(false);
  const [threadQuery, setThreadQuery] = useState('');
  const [hits, setHits] = useState<ContractorHit[]>([]);
  const [lookingUp, setLookingUp] = useState(false);
  const [adding, setAdding] = useState(false);
  const [filledFrom, setFilledFrom] = useState('');

  const load = async () => {
    const rows = await api.get<Thread[]>('/admin/talk');
    setThreads(rows);
  };

  const visibleThreads = useMemo(
    () => threads.filter((thread) => matchesQuery([
      thread.person.fullName,
      thread.person.email,
      thread.person.role,
      thread.projectName,
      thread.projectId,
      thread.city,
      thread.projectStatus,
      thread.address,
      thread.lastMessage,
    ], threadQuery)),
    [threads, threadQuery],
  );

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
    const path = selected.general
      ? `/admin/talk/general/${selected.person.id}`
      : `/admin/talk/${selected.projectId}/${selected.person.id}`;
    void api.get<OpenThread>(path).then(setOpen);
    if (selected.general) {
      setOptions(null);
      setGroups([]);
    } else {
      void loadGroups(selected.projectId).catch((error: Error) => setGroupNotice(error.message));
    }
    setPicked([]);
    setGroupName('');
    setOpenGroup(null);
    setGroupNotice('');
  }, [selected]);

  const send = async () => {
    if (!selected || !reply.trim()) return;
    const path = selected.general
      ? `/admin/talk/general/${selected.person.id}`
      : `/admin/talk/${selected.projectId}/${selected.person.id}`;
    await api.post(path, { content: reply.trim() });
    setReply('');
    const fresh = await api.get<OpenThread>(path);
    setOpen(fresh);
    await load();
  };

  useEffect(() => {
    const term = (email.trim() || name.trim());
    if (term.length < 2 || (filledFrom && (email.trim() === filledFrom || name.trim() === filledFrom))) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setLookingUp(true);
      void api.get<ContractorHit[]>(`/admin/talk/contractors?q=${encodeURIComponent(term)}`)
        .then(setHits)
        .catch(() => setHits([]))
        .finally(() => setLookingUp(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [email, name, filledFrom]);

  const pickContractor = (hit: ContractorHit) => {
    setName(hit.name);
    if (hit.email) setEmail(hit.email);
    if (hit.trade) setRole(hit.trade);
    setFilledFrom(hit.email || hit.name);
    setHits([]);
    setNotice('Details filled from the contractor record. Check them, then send the invite.');
  };

  const addContractor = async () => {
    if (!selected) return;
    setAdding(true);
    setNotice('');
    try {
      await api.post(`/admin/talk/${selected.projectId}/contractors`, { role, name, email });
      setNotice('Invite sent. The job chat is open for the inspection and quote.');
      setName('');
      setEmail('');
      setFilledFrom('');
      setHits([]);
      await loadGroups(selected.projectId);
    } catch (error: any) {
      setNotice(error?.message || 'The invite was not sent.');
    } finally {
      setAdding(false);
    }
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

  const refreshGroup = async (group: OpenGroup) => {
    setOpenGroup(group);
    if (selected) await loadGroups(selected.projectId);
  };

  const removeMember = async (userId: string) => {
    if (!selected || !openGroup) return;
    setGroupBusy(true);
    setGroupNotice('');
    try {
      const group = await api.post<OpenGroup>(`/admin/talk/${selected.projectId}/groups/${openGroup.id}/remove`, { userId });
      await refreshGroup(group);
    } catch (error: any) {
      setGroupNotice(error?.message || 'This person was not removed.');
    } finally {
      setGroupBusy(false);
    }
  };

  const readmitMember = async () => {
    if (!selected || !openGroup || !readmitUser) return;
    setGroupBusy(true);
    setGroupNotice('');
    try {
      const group = await api.post<OpenGroup>(`/admin/talk/${selected.projectId}/groups/${openGroup.id}/readmit`, {
        userId: readmitUser.id,
        hideMessagesWhileOut: hideOut,
      });
      setReadmitUser(null);
      await refreshGroup(group);
    } catch (error: any) {
      setGroupNotice(error?.message || 'This person was not readmitted.');
    } finally {
      setGroupBusy(false);
    }
  };

  const closeOpenGroup = async () => {
    if (!selected || !openGroup) return;
    setGroupBusy(true);
    setGroupNotice('');
    try {
      const group = await api.post<OpenGroup>(`/admin/talk/${selected.projectId}/groups/${openGroup.id}/close`, {});
      await refreshGroup(group);
    } catch (error: any) {
      setGroupNotice(error?.message || 'The group was not closed.');
    } finally {
      setGroupBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      <div className="bg-white rounded-xl shadow">
        <div className="p-4 border-b space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Private threads</h2>
            <span className="text-xs text-gray-400">{visibleThreads.length} open</span>
          </div>
          <input
            value={threadQuery}
            onChange={(event) => setThreadQuery(event.target.value)}
            placeholder="Search name, project, project ID, city or email"
            className="w-full border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div className="divide-y">
          {threads.length === 0 ? (
            <p className="p-6 text-sm text-gray-500">No Talk to BuildMyHouse threads yet.</p>
          ) : visibleThreads.length === 0 ? (
            <p className="p-6 text-sm text-gray-500">No chats match that search.</p>
          ) : visibleThreads.map((thread) => (
            <button
              key={thread.id}
              type="button"
              onClick={() => setSelected(thread)}
              className={`w-full text-left p-4 hover:bg-gray-50 ${selected?.id === thread.id ? 'bg-lime-50' : ''}`}
            >
              <p className="font-semibold">{thread.person.fullName} · {thread.person.role === 'homeowner' ? 'Homeowner' : 'Contractor'}</p>
              <p className="text-sm text-gray-500">{thread.general ? 'General' : thread.projectName}{thread.city ? `, ${thread.city}` : ''}</p>
              {thread.general ? (
                <p className="text-xs text-gray-400 mt-1">General Talk to BuildMyHouse</p>
              ) : (
                <p className="text-xs text-gray-400 mt-1">Project ID: {thread.projectId}</p>
              )}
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
                <p className="text-sm text-gray-500">{selected?.projectName} · group · read only{openGroup.closed ? ' · closed' : ''}</p>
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
        {openGroup ? (
          <div className="bg-white rounded-xl shadow p-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold">Group members</h2>
              <span className="text-xs text-gray-400">Site coordination</span>
            </div>
            <p className="text-sm text-gray-500 mt-2">The homeowner always stays in the group. A removed contractor loses access straight away. Their private chat with the homeowner does not change.</p>
            <div className="mt-4 space-y-2">
              {(openGroup.members || []).map((member) => (
                <div key={member.id} className="flex items-center justify-between rounded-xl border px-3 py-3">
                  <div>
                    <p className="font-medium">{member.name}</p>
                    <p className="text-xs text-gray-500">{member.homeowner || member.role === 'Homeowner' ? 'Homeowner · always included' : member.role}</p>
                  </div>
                  {member.homeowner || member.role === 'Homeowner' || openGroup.closed ? null : (
                    <button type="button" disabled={groupBusy} onClick={() => void removeMember(member.id)} className="text-sm rounded-full border px-3 py-1">
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
            <p className="text-sm font-semibold mt-5">Removed</p>
            {(openGroup.removedMembers || []).length === 0 ? (
              <p className="text-sm text-gray-500 mt-2">No one has been removed from this group.</p>
            ) : (
              <div className="mt-2 space-y-2">
                {(openGroup.removedMembers || []).map((member) => (
                  <div key={member.id} className="flex items-center justify-between rounded-xl border px-3 py-3">
                    <div>
                      <p className="font-medium">{member.name}</p>
                      <p className="text-xs text-gray-500">{member.role}{member.removedAt ? ` · removed ${whenLabel(member.removedAt)}` : ''}</p>
                    </div>
                    {openGroup.closed ? null : (
                      <button
                        type="button"
                        disabled={groupBusy}
                        onClick={() => { setHideOut(false); setReadmitUser(member); }}
                        className="text-sm rounded-full bg-[#C6F432] px-3 py-1 font-semibold"
                      >
                        Readmit
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <p className="text-sm font-semibold mt-5">History</p>
            <div className="mt-2 space-y-3">
              {(openGroup.history || []).map((item, index) => (
                <div key={`${item.text}-${index}`}>
                  <p className="text-sm">{item.text}</p>
                  <p className="text-xs text-gray-400">{item.by || 'Admin'}{item.at ? ` · ${whenLabel(item.at)}` : ''}</p>
                </div>
              ))}
            </div>
            {openGroup.closed ? (
              <p className="text-sm text-gray-500 mt-4">This group is closed.</p>
            ) : (
              <button type="button" disabled={groupBusy} onClick={() => void closeOpenGroup()} className="mt-5 w-full rounded-full border py-3 font-semibold">
                Close group
              </button>
            )}
            {groupNotice ? <p className="text-sm text-gray-600 mt-3">{groupNotice}</p> : null}
          </div>
        ) : selected?.general ? (
          <div className="bg-white rounded-xl shadow p-4">
            <h2 className="text-lg font-semibold">General thread</h2>
            <p className="text-sm text-gray-500 mt-2">This homeowner is talking to BuildMyHouse without a project. Groups and adding a contractor stay on project threads.</p>
          </div>
        ) : (
        <>
        <div className="bg-white rounded-xl shadow p-4">
          <h2 className="text-lg font-semibold">Add a contractor</h2>
          <p className="text-sm text-gray-500 mt-1">Adds this person to the project and opens a new private chat. The invite goes by email with a code.</p>
          <label className="block text-sm mt-4">Role</label>
          <input value={role} onChange={(event) => setRole(event.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1" />
          <label className="block text-sm mt-3">Name</label>
          <input value={name} onChange={(event) => setName(event.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1" />
          <label className="block text-sm mt-3">Email</label>
          <input value={email} onChange={(event) => setEmail(event.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1" />
          {lookingUp ? <p className="text-xs text-gray-500 mt-2">Looking up contractors...</p> : null}
          {hits.length ? (
            <div className="mt-2 space-y-2">
              <p className="text-xs text-gray-500">Existing contractors. Click one to fill the form.</p>
              {hits.map((hit) => (
                <button
                  key={`${hit.userId || hit.email}-${hit.name}`}
                  type="button"
                  onClick={() => pickContractor(hit)}
                  className="w-full text-left rounded-xl border px-3 py-2 hover:bg-gray-50"
                >
                  <p className="text-sm font-medium">{hit.name}</p>
                  <p className="text-xs text-gray-500">{[hit.trade, hit.area, hit.email].filter(Boolean).join(' · ')}</p>
                  <p className="text-xs mt-1">{hit.verified ? 'Verified' : 'Not verified yet'}</p>
                </button>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            disabled={!selected || adding}
            onClick={() => void addContractor()}
            className="mt-4 w-full rounded-full bg-[#C6F432] py-3 font-semibold disabled:opacity-50"
          >
            {adding ? 'Sending invite...' : 'Send invite and open chat'}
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
        </>
        )}
      </div>
      {readmitUser ? (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md">
            <h2 className="text-xl font-semibold">Readmit {readmitUser.name}</h2>
            <p className="text-sm text-gray-600 mt-2">{readmitUser.name} will always see the messages from before they were removed. Choose what they see from the time they were out.</p>
            <button
              type="button"
              onClick={() => setHideOut(false)}
              className={`mt-4 w-full text-left rounded-xl border px-4 py-3 ${hideOut ? '' : 'border-black'}`}
            >
              <p className="font-medium">Show messages sent while they were out</p>
              <p className="text-sm text-gray-500">They see the full group history.</p>
            </button>
            <button
              type="button"
              onClick={() => setHideOut(true)}
              className={`mt-2 w-full text-left rounded-xl border px-4 py-3 ${hideOut ? 'border-black' : ''}`}
            >
              <p className="font-medium">Hide messages sent while they were out</p>
              <p className="text-sm text-gray-500">They see a short note where those messages were.</p>
            </button>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setReadmitUser(null)} className="rounded-full border px-4 py-2">Cancel</button>
              <button type="button" disabled={groupBusy} onClick={() => void readmitMember()} className="rounded-full bg-[#C6F432] px-4 py-2 font-semibold">Readmit</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
