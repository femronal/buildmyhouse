import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

export type JobChatClient = {
  get: (path: string) => Promise<any>;
  post: (path: string, body?: any) => Promise<any>;
};

const DEFAULT_PIN = { latitude: 6.5244, longitude: 3.3792 };

type Stage = { name: string; amount: number; doneWhen?: string; duration?: string; depositDue?: number };
type Money = {
  contractorAmount?: number;
  monitoringFee?: number;
  coordinationFee?: number;
  contingencyFee?: number;
  totalPayable?: number;
  firstStageDue?: number;
  line?: string;
  stages?: Stage[];
};
type Agreement = {
  id: string;
  version: number;
  status: string;
  title: string;
  scope: string;
  approvedByMe?: boolean;
  homeownerApproved?: boolean;
  bothApproved?: boolean;
  exclusions?: string;
  materialsBy?: string;
  money?: Money;
};
type LocationPayload = { latitude?: number | null; longitude?: number | null; address?: string; landmark?: string; url?: string };
type ChatMessage = {
  id: string;
  mine?: boolean;
  senderName?: string;
  senderRole?: string | null;
  content: string;
  type: string;
  payload?: LocationPayload | null;
  read?: boolean;
  visibility?: string;
  createdAt?: string;
};
type Inspection = {
  day?: string | null;
  window?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  landmark?: string | null;
  status?: string | null;
  proposedRole?: string | null;
  feeLabel?: string;
  free?: boolean;
};
type Thread = {
  ended?: boolean;
  line?: string;
  id: string;
  title?: string;
  serviceCategory?: string;
  area?: string;
  city?: string;
  state?: string;
  urgency?: string;
  status?: string;
  closed?: boolean;
  createdAt?: string;
  viewerRole?: 'homeowner' | 'provider' | 'admin';
  providerVerified?: boolean;
  providerName?: string | null;
  homeownerName?: string | null;
  photoCount?: number;
  inspection?: Inspection;
  enRouteAt?: string | null;
  arrivedAt?: string | null;
  providerJoinedAt?: string | null;
  lastProviderMessageAt?: string | null;
  payLine?: string;
  monitoringLine?: string;
  fundingConfirmedAt?: string | null;
  projectId?: string | null;
  providerBrief?: string | null;
  messages?: ChatMessage[];
  agreement?: Agreement | null;
};

const WINDOWS = ['10 AM to 12 PM', '12 to 2 PM', '2 to 4 PM', '4 to 6 PM'];

function naira(value?: number | null) {
  if (value == null || Number.isNaN(Number(value))) return '';
  return `₦${Math.round(Number(value)).toLocaleString('en-NG')}`;
}

function clock(value?: string) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function firstName(value?: string | null) {
  return (value || 'them').split(' ')[0];
}

function mapsUrl(payload?: LocationPayload | null) {
  if (!payload) return '';
  if (payload.url) return payload.url;
  if (payload.latitude != null && payload.longitude != null) {
    return `https://www.google.com/maps/search/?api=1&query=${payload.latitude},${payload.longitude}`;
  }
  if (payload.address) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(payload.address)}`;
  return '';
}

function tileUrl(latitude?: number | null, longitude?: number | null) {
  if (latitude == null || longitude == null) return '';
  const zoom = 15;
  const n = 2 ** zoom;
  const x = Math.floor(((longitude + 180) / 360) * n);
  const lat = (latitude * Math.PI) / 180;
  const y = Math.floor((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n);
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

function coordsFromMapsLink(value: string) {
  const match = value.match(/(?:@|[?&](?:query|q)=)(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

function pointFromTilePress(center: { latitude: number; longitude: number }, x: number, y: number, width: number, height: number) {
  const zoom = 15;
  const n = 2 ** zoom;
  const tileX = Math.floor(((center.longitude + 180) / 360) * n);
  const latRad = (center.latitude * Math.PI) / 180;
  const tileY = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  const world = 256 * n;
  const nextX = (tileX + x / Math.max(width, 1)) * 256;
  const nextY = (tileY + y / Math.max(height, 1)) * 256;
  return {
    latitude: (Math.atan(Math.sinh(Math.PI * (1 - (2 * nextY) / world))) * 180) / Math.PI,
    longitude: (nextX / world) * 360 - 180,
  };
}

function upcomingDays() {
  return Array.from({ length: 4 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() + index);
    return {
      key: date.toISOString().slice(0, 10),
      label: index === 0 ? 'Today' : date.toLocaleDateString([], { weekday: 'short' }),
      day: date.getDate(),
      month: date.toLocaleDateString([], { month: 'short' }),
    };
  });
}

function noReplyYet(thread: Thread) {
  if (thread.viewerRole !== 'homeowner') return false;
  if (thread.status === 'finding_replacement' || thread.closed || thread.agreement) return false;
  if (thread.inspection?.status === 'proposed' || thread.inspection?.status === 'accepted') return false;
  if (thread.lastProviderMessageAt) return false;
  const started = new Date(thread.providerJoinedAt || thread.createdAt || 0).getTime();
  return Date.now() - started >= 15 * 60 * 1000;
}

export default function JobChatRoom({ jobId, client, projectPath, onUpload }: {
  jobId: string;
  client: JobChatClient;
  projectPath?: (projectId: string) => string;
  onUpload?: (kind: 'image' | 'video' | 'file') => Promise<{ url: string; type: string; name?: string } | null>;
}) {
  const scrollRef = useRef<ScrollView>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [questions, setQuestions] = useState<string[]>([]);
  const [sheet, setSheet] = useState<'attach' | 'pin' | 'address' | 'book' | 'quote' | 'fund' | null>(null);
  const [holdReply, setHoldReply] = useState(false);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(upcomingDays()[0].key);
  const [windowLabel, setWindowLabel] = useState(WINDOWS[2]);
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [mapsLink, setMapsLink] = useState('');
  const [pin, setPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [scope, setScope] = useState('');
  const [stageName, setStageName] = useState('The agreed work');
  const [stageAmount, setStageAmount] = useState('');
  const [doneWhen, setDoneWhen] = useState('The agreed work is finished.');
  const [suggestDecline, setSuggestDecline] = useState(false);
  const [sendError, setSendError] = useState('');

  const load = async () => {
    const next = await client.get(`/job-chats/${jobId}`);
    setThread(next);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 40);
  };

  useEffect(() => {
    load().catch((err) => setError(err.message || 'Could not open the job chat.'));
  }, [jobId]);

  useEffect(() => {
    if (!thread?.id || thread.ended) return;
    const timer = setInterval(() => { load().catch(() => undefined); }, 8000);
    return () => clearInterval(timer);
  }, [thread?.id, thread?.ended]);

  const days = useMemo(() => upcomingDays(), []);

  const send = async (content: string, type = 'text', payload?: LocationPayload) => {
    try {
      const body = await client.post(`/job-chats/${jobId}/messages`, { content, type, payload });
      if (body?.code === 'contact_blocked') {
        setBlocked(body.message);
        setSendError('');
        return;
      }
      setSuggestDecline(Boolean(body?.suggestDecline));
      setDraft('');
      setBlocked('');
      setSendError('');
      setSheet(null);
      await load();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'The message was not sent.');
    }
  };

  const sendPhoto = async (kind: 'image' | 'video' | 'file' = 'image') => {
    const uploaded = await onUpload?.(kind);
    if (!uploaded?.url) return;
    await send(uploaded.url, kind === 'image' ? 'image' : 'file');
  };

  const useGps = async () => {
    if (!navigator.geolocation) {
      setSheet('address');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPin({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setAddress(address || 'Shared location');
        setSheet('pin');
      },
      () => setSheet('address'),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  if (error && !thread) {
    return <View style={styles.page}><Text style={styles.title}>Could not open this job chat</Text><Text style={styles.body}>{error}</Text></View>;
  }
  if (!thread) return <View style={styles.page}><Text style={styles.body}>Opening your job chat...</Text></View>;
  if (thread.ended) {
    return <View style={styles.page}><Text style={styles.title}>This job chat is no longer yours</Text><Text style={styles.body}>{thread.line}</Text></View>;
  }

  const otherName = thread.viewerRole === 'provider' ? firstName(thread.homeownerName) : firstName(thread.providerName);
  const agreement = thread.agreement;
  const feeTotal = (agreement?.money?.monitoringFee || 0) + (agreement?.money?.coordinationFee || 0);
  const showNoReply = noReplyYet(thread) && !holdReply;
  const segment = thread.arrivedAt ? 2 : thread.inspection?.status === 'accepted' ? 2 : agreement?.bothApproved ? 4 : agreement ? 3 : thread.inspection?.status ? 1 : 0;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{otherName.slice(0, 2).toUpperCase()}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{thread.viewerRole === 'provider' ? thread.homeownerName || 'Homeowner' : thread.providerName || 'Your artisan'}</Text>
          <Text style={styles.muted}>{thread.viewerRole === 'provider' ? `Homeowner · ${thread.area || ''}` : `${thread.serviceCategory || 'Artisan'}${thread.providerVerified ? ' · Verified' : ''}`}</Text>
        </View>
      </View>
      <View style={styles.pinCard}>
        <Text style={styles.pinTitle}>{thread.title}</Text>
        <Text style={styles.muted}>{thread.area}{thread.urgency ? ` · ${thread.urgency}` : ''} · {thread.photoCount || 0} photos</Text>
        <Text style={styles.note}>Reported by the homeowner. Not a confirmed diagnosis.</Text>
        {thread.viewerRole === 'provider' && thread.providerBrief ? <Text style={styles.note}>{thread.providerBrief}</Text> : null}
      </View>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.thread}>
        <Text style={styles.system}>{thread.monitoringLine}</Text>
        {thread.messages?.map((message) => {
          if (message.visibility === 'admins') return null;
          if (message.type === 'system' || message.type === 'card') {
            return <Text key={message.id} style={styles.system}>{message.content}{message.createdAt ? ` · ${clock(message.createdAt)}` : ''}</Text>;
          }
          if (message.type === 'location') {
            const payload = message.payload || {};
            const url = mapsUrl(payload);
            const tile = tileUrl(payload.latitude, payload.longitude);
            return (
              <View key={message.id} style={styles.locationCard}>
                {tile ? <Image source={{ uri: tile }} style={styles.map} /> : null}
                <Text style={styles.pinTitle}>{payload.address || message.content}</Text>
                {payload.landmark ? <Text style={styles.muted}>{payload.landmark}</Text> : null}
                {url ? <Pressable onPress={() => Linking.openURL(url)}><Text style={styles.link}>{thread.viewerRole === 'provider' ? 'Get directions' : 'Open in Google Maps'}</Text></Pressable> : null}
              </View>
            );
          }
          if (message.type === 'image') {
            return <Image key={message.id} source={{ uri: message.content }} style={[styles.photo, message.mine ? styles.photoMine : null]} />;
          }
          if (message.type === 'file') {
            return (
              <Pressable key={message.id} style={[styles.bubble, message.mine ? styles.mine : styles.theirs]} onPress={() => Linking.openURL(message.content)}>
                <Text style={message.mine ? styles.mineText : styles.theirText}>Open document or video</Text>
              </Pressable>
            );
          }
          return (
            <View key={message.id} style={[styles.bubble, message.mine ? styles.mine : styles.theirs]}>
              <Text style={message.mine ? styles.mineText : styles.theirText}>{message.content}</Text>
              <Text style={message.mine ? styles.mineTime : styles.time}>{clock(message.createdAt)}{message.mine ? (message.read ? '  ✓✓' : '  ✓') : ''}</Text>
            </View>
          );
        })}
        {questions.map((question) => <Text key={question} style={styles.system}>{question}</Text>)}
      </ScrollView>

      <StatusCard
        thread={thread}
        otherName={otherName}
        segment={segment}
        showNoReply={showNoReply}
        feeTotal={feeTotal}
        busy={busy}
        onBook={() => setSheet('book')}
        onQuote={async () => {
          setBusy(true);
          try {
            const body = await client.post(`/job-chats/${jobId}/agreements/generate`, {});
            if (body.questions?.length) {
              setQuestions(body.questions);
              setSheet('quote');
            } else {
              setQuestions([]);
              await load();
            }
          } finally {
            setBusy(false);
          }
        }}
        onAcceptInspection={async () => { await client.post(`/job-chats/${jobId}/inspection/respond`, { action: 'accept' }); await load(); }}
        onNewTime={() => setSheet('book')}
        onTravel={async (step) => { await client.post(`/job-chats/${jobId}/travel`, { step }); await load(); }}
        onWait={() => setHoldReply(true)}
        onReplace={async () => { await client.post(`/job-chats/${jobId}/replacement`, {}); await load(); }}
        onApprove={async () => { if (agreement) { await client.post(`/job-chats/${jobId}/agreements/${agreement.id}/approve`, {}); await load(); } }}
        onEdit={() => setSheet('quote')}
        onFund={() => setSheet('fund')}
        onDirections={() => {
          const url = mapsUrl({ latitude: thread.inspection?.latitude, longitude: thread.inspection?.longitude, address: thread.inspection?.address || undefined });
          if (url) Linking.openURL(url);
        }}
        onWithdraw={async () => { if (agreement) { await client.post(`/job-chats/${jobId}/agreements/${agreement.id}/withdraw`, {}); await load(); } }}
        onRequestChanges={async () => { await send('Please change the agreement.'); }}
      />
      {thread.fundingConfirmedAt && thread.projectId && projectPath ? (
        <Pressable onPress={() => Linking.openURL(projectPath(thread.projectId!))} style={styles.card}><Text style={styles.link}>Open the project</Text></Pressable>
      ) : null}
      {thread.viewerRole === 'provider' ? (
        <View style={styles.card}>
          <Text style={styles.kicker}>AVAILABILITY</Text>
          <View style={styles.choiceRow}>
            {['available', 'available_today', 'by_appointment', 'busy', 'unavailable'].map((status) => (
              <Pressable key={status} style={styles.choice} onPress={() => client.post('/job-chats/availability', { status })}>
                <Text style={styles.body}>{status.replace('_', ' ')}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {suggestDecline ? (
        <View style={styles.block}>
          <Text style={styles.body}>This sounds like you cannot take the job. Decline it only if you mean to.</Text>
          <Pressable onPress={async () => { await client.post(`/job-chats/${jobId}/decline`, { reason: 'not_available' }); setSuggestDecline(false); }}><Text style={styles.link}>Decline this job</Text></Pressable>
        </View>
      ) : null}
      {sendError ? (
        <View style={styles.block}>
          <Text style={styles.body}>{sendError}</Text>
          <Pressable onPress={() => draft.trim() && send(draft.trim())}><Text style={styles.link}>Retry</Text></Pressable>
        </View>
      ) : null}
      {blocked ? (
        <View style={styles.block}>
          <Text style={styles.body}>{blocked}</Text>
          <Pressable onPress={() => setBlocked('')}><Text style={styles.link}>Edit message</Text></Pressable>
        </View>
      ) : null}

      {!thread.closed ? (
        <View style={styles.composer}>
          <Pressable style={styles.plus} onPress={() => setSheet('attach')}><Text style={styles.plusText}>+</Text></Pressable>
          <TextInput value={draft} onChangeText={setDraft} placeholder="Message" placeholderTextColor="#737373" style={styles.input} />
          <Pressable style={styles.send} onPress={() => draft.trim() && send(draft.trim())}><Text style={styles.sendText}>↑</Text></Pressable>
        </View>
      ) : null}

      {sheet === 'attach' ? (
        <Sheet title="Send" onClose={() => setSheet(null)}>
          <Pressable style={styles.row} onPress={() => sendPhoto('image')}><Text style={styles.pinTitle}>Photo</Text><Text style={styles.muted}>Camera or gallery</Text></Pressable>
          <Pressable style={styles.row} onPress={() => sendPhoto('video')}><Text style={styles.pinTitle}>Video</Text><Text style={styles.muted}>A short clip of the problem</Text></Pressable>
          <Pressable style={styles.row} onPress={() => sendPhoto('file')}><Text style={styles.pinTitle}>Document</Text><Text style={styles.muted}>A PDF or a quote</Text></Pressable>
          <Pressable style={styles.row} onPress={useGps}><Text style={styles.pinTitle}>My current location</Text><Text style={styles.muted}>Uses your phone's GPS</Text></Pressable>
          <Pressable style={styles.row} onPress={() => setSheet('pin')}><Text style={styles.pinTitle}>Drop a pin on the map</Text><Text style={styles.muted}>For a gate, a side street, a landmark</Text></Pressable>
          <Pressable style={styles.row} onPress={() => setSheet('address')}><Text style={styles.pinTitle}>Paste a Google Maps link</Text><Text style={styles.muted}>If you already have one</Text></Pressable>
        </Sheet>
      ) : null}
      {sheet === 'pin' ? (
        <Sheet title="Send this location?" onClose={() => setSheet(null)}>
          <PinDrop
            pin={pin}
            onPick={(next) => {
              setPin(next);
              if (!address) setAddress('Pinned location');
            }}
          />
          <TextInput value={address} onChangeText={setAddress} placeholder="Address" style={styles.field} />
          <TextInput value={landmark} onChangeText={setLandmark} placeholder="Landmark, e.g. blue gate" style={styles.field} />
          <Pressable style={styles.black} onPress={() => send(address || 'Shared location', 'location', { ...pin, address, landmark })}><Text style={styles.blackText}>Send this location</Text></Pressable>
        </Sheet>
      ) : null}
      {sheet === 'address' ? (
        <Sheet title="Share location" onClose={() => setSheet(null)}>
          <Text style={styles.muted}>Location is off for this site. Type the address or paste a Maps link.</Text>
          <TextInput value={address} onChangeText={setAddress} placeholder="14 Oyedele Street" style={styles.field} />
          <TextInput value={mapsLink} onChangeText={setMapsLink} placeholder="maps.app.goo.gl/..." autoCapitalize="none" style={styles.field} />
          <Pressable style={styles.black} onPress={() => {
            const parsed = coordsFromMapsLink(mapsLink);
            send(address || mapsLink || 'Shared location', 'location', { address, landmark, url: mapsLink || undefined, ...parsed });
          }}><Text style={styles.blackText}>Send {address || 'location'}</Text></Pressable>
        </Sheet>
      ) : null}
      {sheet === 'book' ? (
        <Sheet title="Book an inspection" onClose={() => setSheet(null)}>
          <Text style={styles.muted}>{otherName} looks at the job, then sends a price.</Text>
          <View style={styles.choiceRow}>
            {days.map((item) => (
              <Pressable key={item.key} style={[styles.choice, day === item.key && styles.choiceOn]} onPress={() => setDay(item.key)}>
                <Text style={day === item.key ? styles.choiceOnText : styles.body}>{item.label} {item.day}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.choiceRow}>
            {WINDOWS.map((item) => (
              <Pressable key={item} style={[styles.choice, windowLabel === item && styles.choiceOn]} onPress={() => setWindowLabel(item)}>
                <Text style={windowLabel === item ? styles.choiceOnText : styles.body}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.muted}>{thread.inspection?.address || address || thread.area}</Text>
          <Text style={styles.muted}>Inspection fee: {thread.inspection?.feeLabel || 'Not priced yet'}</Text>
          <Pressable style={styles.black} onPress={async () => {
            const chosen = days.find((item) => item.key === day);
            await client.post(`/job-chats/${jobId}/inspection/book`, {
              day: chosen ? `${chosen.label} ${chosen.day} ${chosen.month}` : day,
              window: windowLabel,
              address: thread.inspection?.address || address || thread.area,
              latitude: thread.inspection?.latitude,
              longitude: thread.inspection?.longitude,
            });
            setSheet(null);
            await load();
          }}><Text style={styles.blackText}>Send request</Text></Pressable>
        </Sheet>
      ) : null}
      {sheet === 'quote' ? (
        <Sheet title="Send quote" onClose={() => setSheet(null)}>
          <TextInput value={scope} onChangeText={setScope} placeholder="Work to be done" style={styles.field} />
          <TextInput value={stageName} onChangeText={setStageName} placeholder="Stage" style={styles.field} />
          <TextInput value={stageAmount} onChangeText={setStageAmount} placeholder="Price in naira" keyboardType="number-pad" style={styles.field} />
          <TextInput value={doneWhen} onChangeText={setDoneWhen} placeholder="Done when" style={styles.field} />
          <Pressable style={styles.black} onPress={async () => {
            await client.post(`/job-chats/${jobId}/agreements`, {
              title: thread.title,
              scope,
              contractorAmount: Number(stageAmount),
              inspectionChoice: 'skipped',
              stages: [{ name: stageName, amount: Number(stageAmount), doneWhen, duration: 'As agreed' }],
            });
            setSheet(null);
            await load();
          }}><Text style={styles.blackText}>Send quote</Text></Pressable>
        </Sheet>
      ) : null}
      {sheet === 'fund' && agreement?.money ? (
        <Sheet title="Fund stage 1" onClose={() => setSheet(null)}>
          <Text style={styles.pinTitle}>{naira(agreement.money.firstStageDue)}</Text>
          <Text style={styles.body}>{thread.payLine}</Text>
          <Text style={styles.muted}>Bank transfer or card. BuildMyHouse confirms the payment before work starts.</Text>
          <Pressable style={styles.black} onPress={async () => {
            await client.post(`/job-chats/${jobId}/funding/declare`, { amount: agreement.money?.firstStageDue });
            setSheet(null);
            await load();
          }}><Text style={styles.blackText}>I've sent {naira(agreement.money.firstStageDue)}</Text></Pressable>
        </Sheet>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function StatusCard({ thread, otherName, segment, showNoReply, feeTotal, busy, onBook, onQuote, onAcceptInspection, onNewTime, onTravel, onWait, onReplace, onApprove, onEdit, onFund, onDirections, onWithdraw, onRequestChanges }: {
  thread: Thread;
  otherName: string;
  segment: number;
  showNoReply: boolean;
  feeTotal: number;
  busy: boolean;
  onBook: () => void;
  onQuote: () => void;
  onAcceptInspection: () => void;
  onNewTime: () => void;
  onTravel: (step: 'en_route' | 'arrived') => void;
  onWait: () => void;
  onReplace: () => void;
  onApprove: () => void;
  onEdit: () => void;
  onFund: () => void;
  onDirections: () => void;
  onWithdraw: () => void;
  onRequestChanges: () => void;
}) {
  const agreement = thread.agreement;
  const inspection = thread.inspection;
  let kicker = 'NEXT STEP';
  let title = '';
  let line = '';
  let actions: { label: string; onPress: () => void; solid?: boolean; green?: boolean }[] = [];

  if (thread.status === 'finding_replacement') {
    kicker = 'FINDING SOMEONE';
    title = 'Finding another artisan';
    line = 'Your photos and notes stay with the job. Your chat stays here.';
  } else if (showNoReply) {
    kicker = '15 MIN, NO REPLY';
    title = `${otherName} hasn't answered yet`;
    line = 'You can give them more time, or we can find someone else now.';
    actions = [
      { label: 'Give him 15 min', onPress: onWait },
      { label: 'Find another plumber', onPress: onReplace, solid: true },
    ];
  } else if (agreement?.bothApproved && thread.viewerRole !== 'provider' && thread.providerVerified && !thread.fundingConfirmedAt) {
    kicker = 'FUND STAGE 1';
    title = `Pay ${naira(agreement.money?.firstStageDue)}`;
    line = thread.payLine || '';
    actions = [{ label: `Pay ${naira(agreement.money?.firstStageDue)}`, onPress: onFund, solid: true }];
  } else if (agreement && agreement.status !== 'accepted' && !agreement.bothApproved) {
    kicker = thread.viewerRole === 'provider' ? 'AGREEMENT SENT' : 'AGREEMENT';
    title = agreement.title || agreement.scope;
    const money = agreement.money;
    const stages = (money?.stages || []).map((stage) => `${stage.name} ${naira(stage.amount)}`).filter(Boolean).join('. ');
    line = thread.viewerRole === 'provider'
      ? [agreement.scope, agreement.materialsBy ? `Materials: ${agreement.materialsBy}` : '', stages, `Full job price ${naira(money?.contractorAmount)}`, money?.line].filter(Boolean).join('. ')
      : [agreement.scope, agreement.exclusions ? `Not included: ${agreement.exclusions}` : '', agreement.materialsBy ? `Materials: ${agreement.materialsBy}` : '', stages, `Job price ${naira(money?.contractorAmount)}. Fee ${naira(feeTotal)}. Contingency (20%) ${naira(money?.contingencyFee)}. Total ${naira(money?.totalPayable)}. First stage ${naira(money?.firstStageDue)}`].filter(Boolean).join(' ');
    if (thread.viewerRole === 'provider') {
      actions = agreement.homeownerApproved
        ? (agreement.approvedByMe ? [] : [{ label: 'Approve agreement', onPress: onApprove, solid: true }])
        : [{ label: 'Edit agreement', onPress: onEdit }, { label: 'Regenerate', onPress: onQuote }, { label: 'Withdraw', onPress: onWithdraw }];
    } else if (!agreement.approvedByMe) {
      actions = [
        { label: 'Request changes', onPress: onRequestChanges },
        { label: 'Approve agreement', onPress: onApprove, solid: true },
      ];
    }
  } else if (inspection?.status === 'accepted' && thread.viewerRole === 'provider' && !thread.arrivedAt) {
    kicker = 'INSPECTION';
    title = thread.enRouteAt ? 'Heading there' : `${inspection.day}, ${inspection.window}`;
    line = [inspection.address, inspection.landmark].filter(Boolean).join(' · ');
    actions = thread.enRouteAt
      ? [{ label: "I've arrived", onPress: () => onTravel('arrived'), green: true }]
      : [{ label: 'Directions', onPress: onDirections }, { label: "I'm on my way", onPress: () => onTravel('en_route'), green: true }];
  } else if (inspection?.status === 'accepted') {
    kicker = 'INSPECTION BOOKED';
    title = `${inspection.day}, ${inspection.window}`;
    line = thread.arrivedAt ? `${otherName} is at the gate.` : thread.enRouteAt ? `${otherName} is on the way.` : [inspection.address, inspection.feeLabel].filter(Boolean).join(' · ');
  } else if (inspection?.status === 'proposed' || inspection?.status === 'rescheduled') {
    const mine = thread.viewerRole === 'provider' ? 'The artisan' : 'The homeowner';
    kicker = 'INSPECTION REQUEST';
    title = `${inspection.day}, ${inspection.window}`;
    line = [inspection.address, inspection.feeLabel].filter(Boolean).join(' · ');
    const canAnswer = inspection.proposedRole && inspection.proposedRole !== thread.viewerRole;
    actions = canAnswer
      ? [
        { label: 'New time', onPress: onNewTime },
        { label: 'Accept', onPress: onAcceptInspection, green: true },
      ]
      : [{ label: 'New time', onPress: onNewTime }];
    if (!canAnswer) line = 'Waiting for the other person to accept this time.';
    if (inspection.status === 'rescheduled') line = `${mine === 'The artisan' ? otherName : 'You'} can pick another time.`;
  } else if (thread.viewerRole === 'provider') {
    kicker = 'YOUR NEXT STEP';
    title = 'Suggest an inspection time';
    line = 'Or send a quote if the photos are enough.';
    actions = [
      { label: 'Send quote', onPress: onQuote },
      { label: 'Suggest a time', onPress: onBook, solid: true },
    ];
  } else if (thread.providerName) {
    kicker = 'NEXT STEP';
    title = `Book ${otherName}'s inspection`;
    line = inspection?.feeLabel || 'Pick a time that works.';
    actions = [{ label: 'Book inspection', onPress: onBook, solid: true }];
  }

  if (!title) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>{kicker}</Text>
      <Text style={styles.pinTitle}>{title}</Text>
      {line ? <Text style={styles.body}>{line}</Text> : null}
      <View style={styles.bar}>{Array.from({ length: 5 }, (_, index) => <View key={index} style={[styles.seg, index <= segment && styles.segOn]} />)}</View>
      {actions.length ? (
        <View style={styles.choiceRow}>
          {actions.map((action) => (
            <Pressable key={action.label} style={[styles.action, action.solid && styles.black, action.green && styles.green]} disabled={busy} onPress={action.onPress}>
              <Text style={action.solid || action.green ? styles.blackText : styles.body}>{busy ? '...' : action.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function PinDrop({ pin, onPick }: { pin: { latitude: number; longitude: number } | null; onPick: (next: { latitude: number; longitude: number }) => void }) {
  const center = pin || DEFAULT_PIN;
  if (Platform.OS !== 'web') {
    const maps = require('react-native-maps');
    const MapView = maps.default;
    const Marker = maps.Marker;
    return (
      <MapView
        style={styles.map}
        initialRegion={{ ...center, latitudeDelta: 0.05, longitudeDelta: 0.05 }}
        onPress={(event: { nativeEvent: { coordinate: { latitude: number; longitude: number } } }) => onPick(event.nativeEvent.coordinate)}
      >
        <Marker coordinate={center} />
      </MapView>
    );
  }
  const tile = tileUrl(center.latitude, center.longitude);
  return (
    <Pressable
      onPress={(event) => {
        const native = event.nativeEvent as { locationX?: number; locationY?: number };
        onPick(pointFromTilePress(center, native.locationX || 120, native.locationY || 55, 240, 110));
      }}
    >
      {tile ? <Image source={{ uri: tile }} style={styles.map} /> : <View style={styles.map} />}
      <Text style={styles.muted}>Tap the map to drop a pin.</Text>
    </Pressable>
  );
}

function Sheet({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <View style={styles.sheet}>
      <View style={styles.sheetHead}>
        <Text style={styles.pinTitle}>{title}</Text>
        <Pressable onPress={onClose}><Text style={styles.body}>Close</Text></Pressable>
      </View>
      {children}
    </View>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: '#fff', padding: 24, gap: 8 },
  header: { flexDirection: 'row' as const, gap: 12, alignItems: 'center' as const, padding: 16, borderBottomWidth: 1, borderBottomColor: '#eee' },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#eee', alignItems: 'center' as const, justifyContent: 'center' as const },
  avatarText: { fontWeight: '700' as const },
  headerTitle: { fontSize: 16, fontWeight: '700' as const },
  pinCard: { margin: 12, padding: 12, borderWidth: 1, borderColor: '#eee', borderRadius: 16 },
  pinTitle: { fontSize: 16, fontWeight: '700' as const },
  muted: { color: '#525252', marginTop: 2 },
  note: { color: '#737373', marginTop: 4, fontSize: 13 },
  thread: { padding: 16, gap: 10 },
  system: { textAlign: 'center' as const, color: '#737373', fontSize: 13 },
  bubble: { maxWidth: '80%' as const, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { alignSelf: 'flex-end' as const, backgroundColor: '#111' },
  theirs: { alignSelf: 'flex-start' as const, backgroundColor: '#f3f4f6' },
  mineText: { color: '#fff', fontSize: 16 },
  theirText: { color: '#111', fontSize: 16 },
  mineTime: { color: '#d4d4d4', fontSize: 11, marginTop: 4, textAlign: 'right' as const },
  time: { color: '#737373', fontSize: 11, marginTop: 4, textAlign: 'right' as const },
  photo: { width: 180, height: 140, borderRadius: 12, backgroundColor: '#eee' },
  photoMine: { alignSelf: 'flex-end' as const },
  locationCard: { alignSelf: 'flex-start' as const, width: 240, borderWidth: 1, borderColor: '#eee', borderRadius: 16, overflow: 'hidden' as const, padding: 10, gap: 4 },
  map: { width: '100%' as const, height: 110, borderRadius: 12, backgroundColor: '#e5e7eb' },
  card: { marginHorizontal: 12, marginBottom: 8, padding: 14, borderWidth: 1, borderColor: '#eee', borderRadius: 18, gap: 6 },
  kicker: { color: '#16A34A', fontSize: 12, fontWeight: '700' as const, letterSpacing: 0.4 },
  bar: { flexDirection: 'row' as const, gap: 4, marginTop: 4 },
  seg: { flex: 1, height: 4, borderRadius: 4, backgroundColor: '#e5e7eb' },
  segOn: { backgroundColor: '#16A34A' },
  body: { color: '#111', lineHeight: 20 },
  title: { fontSize: 22, fontWeight: '700' as const },
  link: { color: '#16A34A', fontWeight: '700' as const, paddingVertical: 6 },
  composer: { flexDirection: 'row' as const, gap: 8, alignItems: 'center' as const, padding: 12 },
  plus: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#f3f4f6', alignItems: 'center' as const, justifyContent: 'center' as const },
  plusText: { fontSize: 22, lineHeight: 24 },
  input: { flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: '#f3f4f6', paddingHorizontal: 14 },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#111', alignItems: 'center' as const, justifyContent: 'center' as const },
  sendText: { color: '#fff', fontSize: 18 },
  block: { marginHorizontal: 12, padding: 10, backgroundColor: '#FEF2F2', borderRadius: 12 },
  sheet: { borderTopWidth: 1, borderTopColor: '#eee', padding: 16, gap: 8, backgroundColor: '#fff' },
  sheetHead: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'center' as const },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  field: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, minHeight: 44, paddingHorizontal: 12 },
  choiceRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  choice: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  choiceOn: { backgroundColor: '#111', borderColor: '#111' },
  choiceOnText: { color: '#fff', fontWeight: '700' as const },
  action: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 },
  black: { backgroundColor: '#111', borderRadius: 999, minHeight: 48, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 16 },
  green: { backgroundColor: '#22C55E', borderColor: '#22C55E' },
  blackText: { color: '#fff', fontWeight: '700' as const },
};
