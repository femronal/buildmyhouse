import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import PinDrop from './PinDrop';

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
  changesRequested?: boolean;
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
  fundingDeclaredAt?: string | null;
  fundingConfirmedAt?: string | null;
  projectId?: string | null;
  paymentAccount?: { bankName: string; accountNumber: string; accountName: string } | null;
  paymentCode?: string | null;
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

function conversationStarted(thread: Thread) {
  return (thread.messages || []).some((message) => message.type === 'text' || message.type === 'image' || message.type === 'file' || message.type === 'location');
}

function shortBrief(value?: string | null) {
  if (!value) return '';
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length <= 240) return text;
  return `${text.slice(0, 237).trim()}...`;
}

function useVisualViewport() {
  const [box, setBox] = useState<{ height: number; offset: number } | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const update = () => {
      const view = window.visualViewport;
      setBox({ height: view?.height || window.innerHeight, offset: view?.offsetTop || 0 });
    };
    update();
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return box;
}

const MATERIALS = ['To be agreed', 'Homeowner', 'Artisan', 'BuildMyHouse'];
type StageDraft = { name: string; amount: string; duration: string; doneWhen: string };
const STARTER_STAGES: StageDraft[] = [
  { name: 'Preparation and materials', amount: '', duration: 'As agreed', doneWhen: 'Materials are on site and the area is ready.' },
  { name: 'The work and handover', amount: '', duration: 'As agreed', doneWhen: 'The agreed work is finished and the homeowner has checked it.' },
];

export default function JobChatRoom({ jobId, client, projectPath, onUpload, onVerify, onMoreWork }: {
  jobId: string;
  client: JobChatClient;
  projectPath?: (projectId: string) => string;
  onUpload?: (kind: 'image' | 'video' | 'file') => Promise<{ url: string; type: string; name?: string } | null>;
  onVerify?: () => void;
  onMoreWork?: () => void;
}) {
  const scrollRef = useRef<ScrollView>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [sheet, setSheet] = useState<'attach' | 'pin' | 'address' | 'book' | 'quote' | 'fund' | 'decline' | null>(null);
  const [holdReply, setHoldReply] = useState(false);
  const [day, setDay] = useState(upcomingDays()[0].key);
  const [windowLabel, setWindowLabel] = useState(WINDOWS[2]);
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [mapsLink, setMapsLink] = useState('');
  const [pin, setPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [scope, setScope] = useState('');
  const [stagesDraft, setStagesDraft] = useState<StageDraft[]>(STARTER_STAGES);
  const [materialsNote, setMaterialsNote] = useState('');
  const [questions, setQuestions] = useState<string[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [listening, setListening] = useState(false);
  const [quoteStep, setQuoteStep] = useState<'choose' | 'review'>('choose');
  const [sendingLabel, setSendingLabel] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const recorder = useRef<any>(null);
  const cardOpen = useRef(new Animated.Value(1)).current;
  const [sendError, setSendError] = useState('');
  const [sheetError, setSheetError] = useState('');
  const [jobOpen, setJobOpen] = useState(false);
  const [exclusions, setExclusions] = useState('');
  const [materialsBy, setMaterialsBy] = useState(MATERIALS[0]);
  const [feeInput, setFeeInput] = useState('');
  const viewport = useVisualViewport();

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

  useEffect(() => {
    Animated.timing(cardOpen, { toValue: composerFocused ? 0 : 1, duration: 220, useNativeDriver: false }).start();
  }, [cardOpen, composerFocused]);

  const days = useMemo(() => upcomingDays(), []);

  const send = async (content: string, type = 'text', payload?: LocationPayload) => {
    try {
      const body = await client.post(`/job-chats/${jobId}/messages`, { content, type, payload });
      if (body?.code === 'contact_blocked') {
        setBlocked(body.message);
        setSendError('');
        return;
      }
      if (body?.suggestDecline) setSheet('decline');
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
    setSheet(null);
    setSendingLabel(kind === 'video' ? 'Sending video...' : kind === 'file' ? 'Sending file...' : 'Sending photo...');
    try {
      const uploaded = await onUpload?.(kind);
      if (!uploaded?.url) return;
      await send(uploaded.url, kind === 'image' ? 'image' : 'file');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'The file was not sent.');
    } finally {
      setSendingLabel('');
    }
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

  const act = async (work: () => Promise<void>, fallback: string) => {
    try {
      setSendError('');
      await work();
      await load();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : fallback);
    }
  };

  if (error && !thread) {
    return <View style={styles.page}><Text style={styles.title}>Could not open this job chat</Text><Text style={styles.body}>{error}</Text></View>;
  }
  if (!thread) return <View style={styles.page}><Text style={styles.body}>Opening your job chat...</Text></View>;
  if (thread.ended) {
    return <View style={styles.page}><Text style={styles.title}>This job chat is no longer yours</Text><Text style={styles.body}>{thread.line}</Text></View>;
  }

  const otherName = thread.viewerRole === 'provider' ? firstName(thread.homeownerName) : firstName(thread.providerName);
  const roleLabel = thread.viewerRole === 'provider' ? 'Homeowner' : 'Artisan';
  const agreement = thread.agreement;
  const feeTotal = (agreement?.money?.monitoringFee || 0) + (agreement?.money?.coordinationFee || 0);
  const showNoReply = noReplyYet(thread) && !holdReply;
  const started = conversationStarted(thread);
  const homeownerNotes = (thread.messages || []).filter((message) => message.senderRole === 'homeowner' && message.type === 'text').map((message) => message.content).join('\n');
  const homeownerPhotos = (thread.messages || []).filter((message) => message.senderRole === 'homeowner' && message.type === 'image');
  const screenStyle = [
    styles.screen,
    Platform.OS === 'web' && viewport ? { position: 'fixed' as const, top: viewport.offset, left: 0, right: 0, height: viewport.height } : null,
  ];

  const openQuote = () => {
    setSheetError('');
    setQuestions([]);
    setQuoteStep(agreement ? 'review' : 'choose');
    if (agreement) {
      setScope(agreement.scope || '');
      setExclusions(agreement.exclusions || '');
      setMaterialsBy(agreement.materialsBy || MATERIALS[0]);
      const stages = agreement.money?.stages || [];
      if (stages.length) {
        setStagesDraft(stages.map((stage) => ({
          name: stage.name || 'Stage',
          amount: stage.amount ? String(stage.amount) : '',
          duration: stage.duration || 'As agreed',
          doneWhen: stage.doneWhen || 'This stage is finished.',
        })));
      }
    }
    setSheet('quote');
  };

  const fillSuggestion = (draft: any) => {
    if (draft?.scope) setScope(String(draft.scope));
    if (typeof draft?.exclusions === 'string') setExclusions(draft.exclusions);
    if (draft?.materialsBy) setMaterialsBy(String(draft.materialsBy));
    if (typeof draft?.materialsNote === 'string') setMaterialsNote(draft.materialsNote);
    if (Array.isArray(draft?.stages) && draft.stages.length) {
      setStagesDraft(draft.stages.map((stage: any) => ({
        name: stage.name || 'Stage',
        amount: stage.amount ? String(stage.amount) : '',
        duration: stage.duration || 'As agreed',
        doneWhen: stage.doneWhen || 'This stage is finished.',
      })));
    }
    const nextQuestions = Array.isArray(draft?.questions) ? draft.questions.map(String) : [];
    if (draft?.voiceTranscript) nextQuestions.unshift(`Heard: ${draft.voiceTranscript}`);
    if (draft?.voiceMissing) nextQuestions.unshift('The voice note was not heard. Record it again, or check this quote from the chat.');
    setQuestions(nextQuestions);
    setQuoteStep('review');
  };

  const suggestFromChat = async (extra?: { audioBase64?: string; mimeType?: string; transcript?: string }) => {
    setSuggesting(true);
    setSheetError('');
    try {
      fillSuggestion(await client.post(`/job-chats/${jobId}/agreements/suggest`, extra || {}));
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'The suggestion was not ready.');
    } finally {
      setSuggesting(false);
    }
  };

  const readAudio = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error('The voice note could not be read.'));
    reader.readAsDataURL(blob);
  });

  const toggleVoice = async () => {
    const host = globalThis as { MediaRecorder?: any; navigator?: { mediaDevices?: { getUserMedia: (options: { audio: boolean }) => Promise<any> } }; document?: { createElement: (tag: string) => any } };
    if (listening && recorder.current) {
      recorder.current.stop();
      return;
    }
    if (Platform.OS === 'web' && host.MediaRecorder && host.navigator?.mediaDevices) {
      try {
        const stream = await host.navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new host.MediaRecorder(stream);
        const chunks: any[] = [];
        rec.ondataavailable = (event: { data?: { size?: number } }) => { if (event.data?.size) chunks.push(event.data); };
        rec.onstop = async () => {
          stream.getTracks().forEach((track: { stop: () => void }) => track.stop());
          setListening(false);
          const blob = new Blob(chunks, { type: rec.mimeType || 'audio/mp4' });
          if (!blob.size) {
            setSheetError('The voice note was empty. Try again.');
            return;
          }
          await suggestFromChat({ audioBase64: await readAudio(blob), mimeType: blob.type });
        };
        recorder.current = rec;
        rec.start();
        setListening(true);
        setSheetError('');
        return;
      } catch {
        setListening(false);
      }
    }
    if (Platform.OS !== 'web' || !host.document) {
      setSheetError('Record the voice note from the phone browser.');
      return;
    }
    const input = host.document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*';
    input.capture = 'user';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setSuggesting(true);
      try {
        const audioBase64 = await readAudio(file);
        await suggestFromChat({ audioBase64, mimeType: file.type || 'audio/mp4' });
      } catch (err) {
        setSheetError(err instanceof Error ? err.message : 'The voice note was not sent.');
      } finally {
        setSuggesting(false);
      }
    };
    input.click();
  };

  return (
    <KeyboardAvoidingView style={screenStyle} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Animated.View style={{ overflow: 'hidden', opacity: cardOpen, maxHeight: cardOpen.interpolate({ inputRange: [0, 1], outputRange: [0, jobOpen ? 720 : 136] }) }}>
      <View style={styles.header}>
        <Text style={styles.headerTitle} numberOfLines={1}>{otherName} · {roleLabel}{thread.area ? ` · ${thread.area}` : ''}</Text>
      </View>
      <Pressable style={styles.job} onPress={() => setJobOpen((open) => !open)}>
        <View style={{ flex: 1 }}>
          <Text style={styles.pinTitle} numberOfLines={1}>{thread.title || 'Job'}</Text>
          <Text style={styles.muted} numberOfLines={1}>{[thread.area, thread.urgency, `${thread.photoCount || 0} photos`].filter(Boolean).join(' · ')}</Text>
        </View>
        <Text style={styles.body}>{jobOpen ? '⌃' : '⌄'}</Text>
      </Pressable>
      {jobOpen ? (
        <View style={styles.expanded}>
          <Text style={styles.kicker}>Homeowner's own words</Text>
          <Text style={styles.body}>{homeownerNotes || 'The homeowner has not written a description yet.'}</Text>
          {homeownerPhotos.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {homeownerPhotos.map((photo) => <Image key={photo.id} source={{ uri: photo.content }} style={styles.thumb} />)}
            </ScrollView>
          ) : null}
          {thread.viewerRole !== 'homeowner' && thread.providerBrief ? (
            <>
              <Text style={styles.kicker}>Reported problem</Text>
              <Text style={styles.body}>{shortBrief(thread.providerBrief)}</Text>
            </>
          ) : null}
          <Text style={styles.muted}>Reported by the homeowner. Not a confirmed diagnosis.</Text>
        </View>
      ) : null}
      </Animated.View>
      <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.thread} keyboardShouldPersistTaps="handled">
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
              <View key={message.id} style={message.mine ? styles.mineWrap : undefined}>
                <View style={styles.locationCard}>
                  {tile ? <Image source={{ uri: tile }} style={styles.map} /> : null}
                  <Text style={styles.pinTitle}>{payload.address || message.content}</Text>
                  {payload.landmark ? <Text style={styles.muted}>{payload.landmark}</Text> : null}
                  {url ? <Pressable onPress={() => Linking.openURL(url)}><Text style={styles.link}>{thread.viewerRole === 'provider' ? 'Get directions' : 'Open in Google Maps'}</Text></Pressable> : null}
                </View>
                <Receipt message={message} />
              </View>
            );
          }
          if (message.type === 'image') {
            return (
              <View key={message.id} style={message.mine ? styles.mineWrap : undefined}>
                <Image source={{ uri: message.content }} style={[styles.photo, message.mine ? styles.photoMine : null]} />
                <Receipt message={message} />
              </View>
            );
          }
          if (message.type === 'file') {
            return (
              <View key={message.id} style={message.mine ? styles.mineWrap : undefined}>
                <Pressable style={[styles.bubble, message.mine ? styles.mine : styles.theirs]} onPress={() => Linking.openURL(message.content)}>
                  <Text style={message.mine ? styles.mineText : styles.theirText}>{message.content.includes('video') || message.content.endsWith('.mp4') ? 'Open video' : 'Open document'}</Text>
                </Pressable>
                <Receipt message={message} />
              </View>
            );
          }
          return (
            <View key={message.id} style={[styles.bubble, message.mine ? styles.mine : styles.theirs]}>
              <Text style={message.mine ? styles.mineText : styles.theirText}>{message.content}</Text>
              <Text style={message.mine ? styles.mineTime : styles.time}>{clock(message.createdAt)}{message.mine ? (message.read ? '  Seen' : '  Sent') : ''}</Text>
            </View>
          );
        })}
        {sendingLabel ? (
          <View style={[styles.bubble, styles.mine, styles.sendingRow]}>
            <ActivityIndicator color="#fff" />
            <Text style={styles.mineText}>{sendingLabel}</Text>
          </View>
        ) : null}
      </ScrollView>

      {sendError ? (
        <View style={styles.block}>
          <Text style={styles.body}>{sendError}</Text>
          <Pressable onPress={() => setSendError('')}><Text style={styles.link}>Close</Text></Pressable>
        </View>
      ) : null}
      {blocked ? (
        <View style={styles.block}>
          <Text style={styles.body}>{blocked}</Text>
          <Pressable onPress={() => setBlocked('')}><Text style={styles.link}>Edit message</Text></Pressable>
        </View>
      ) : null}

      <StatusCard
        thread={thread}
        otherName={otherName}
        started={started}
        showNoReply={showNoReply}
        feeTotal={feeTotal}
        onBook={() => { setSheetError(''); setSheet('book'); }}
        onQuote={openQuote}
        onAcceptInspection={() => act(async () => { await client.post(`/job-chats/${jobId}/inspection/respond`, { action: 'accept' }); }, 'The time was not accepted.')}
        onNewTime={() => { setSheetError(''); setSheet('book'); }}
        onWait={() => setHoldReply(true)}
        onReplace={() => act(async () => { await client.post(`/job-chats/${jobId}/replacement`, {}); }, 'Could not ask for another artisan.')}
        onApprove={() => act(async () => { if (agreement) await client.post(`/job-chats/${jobId}/agreements/${agreement.id}/approve`, {}); }, 'The quote was not approved.')}
        onEdit={openQuote}
        onFund={() => { setSheetError(''); setSheet('fund'); }}
        onOpenProject={() => { if (thread.projectId && projectPath) Linking.openURL(projectPath(thread.projectId)); }}
        onMoreWork={onMoreWork}
        onVerify={onVerify}
        onDirections={() => {
          const url = mapsUrl({ latitude: thread.inspection?.latitude, longitude: thread.inspection?.longitude, address: thread.inspection?.address || undefined });
          if (url) Linking.openURL(url);
        }}
        onRequestChanges={() => act(async () => {
          if (!agreement) return;
          await client.post(`/job-chats/${jobId}/agreements/${agreement.id}/changes`, {});
        }, 'The change request was not sent.')}
      />

      {!thread.closed ? (
        <View style={styles.composer}>
          <Pressable style={styles.plus} onPress={() => setSheet('attach')}><Text style={styles.plusText}>+</Text></Pressable>
          <TextInput value={draft} onChangeText={setDraft} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} placeholder="Message" placeholderTextColor="#737373" style={styles.input} />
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
        <Sheet title="Suggest a time" action="Send" onClose={() => setSheet(null)} onSubmit={async () => {
          const fee = feeInput.trim() ? Number(feeInput) : null;
          if (fee != null && !(fee >= 0)) {
            setSheetError('Enter the inspection fee in naira, or leave it blank.');
            return;
          }
          const chosen = days.find((item) => item.key === day);
          try {
            await client.post(`/job-chats/${jobId}/inspection/book`, {
              day: chosen ? `${chosen.label} ${chosen.day} ${chosen.month}` : day,
              window: windowLabel,
              address: address.trim() || thread.inspection?.address || thread.area,
              latitude: thread.inspection?.latitude,
              longitude: thread.inspection?.longitude,
              fee,
            });
            setSheet(null);
            setSheetError('');
            await load();
          } catch (err) {
            setSheetError(err instanceof Error ? err.message : 'The time was not sent.');
          }
        }}>
          <Text style={styles.label}>Day</Text>
          <View style={styles.choiceRow}>
            {days.map((item) => (
              <Pressable key={item.key} style={[styles.choice, day === item.key && styles.choiceOn]} onPress={() => setDay(item.key)}>
                <Text style={day === item.key ? styles.choiceOnText : styles.body}>{item.label} {item.day}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Window</Text>
          <View style={styles.choiceRow}>
            {WINDOWS.map((item) => (
              <Pressable key={item} style={[styles.choice, windowLabel === item && styles.choiceOn]} onPress={() => setWindowLabel(item)}>
                <Text style={windowLabel === item ? styles.choiceOnText : styles.body}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Address</Text>
          <TextInput value={address} onChangeText={setAddress} placeholder={thread.inspection?.address || thread.area || 'Inspection address'} style={styles.field} />
          <Text style={styles.label}>Inspection fee (₦)</Text>
          <TextInput value={feeInput} onChangeText={setFeeInput} placeholder={thread.inspection?.feeLabel || 'Not priced yet'} keyboardType="decimal-pad" style={styles.field} />
          {sheetError ? <Text style={styles.error}>{sheetError}</Text> : null}
        </Sheet>
      ) : null}
      {sheet === 'quote' && quoteStep === 'choose' ? (
        <Sheet title="Send a quote" hint="A quote is how this becomes a professional job." onClose={() => setSheet(null)}>
          <PulseChoice
            label={suggesting ? 'Writing the quote...' : 'Let BuildMyHouse write the quote from this chat'}
            onPress={() => { void suggestFromChat(); }}
            busy={suggesting || listening}
          />
          <PulseChoice
            label={listening ? 'Tap to stop. We are listening.' : suggesting ? 'Turning the voice note into a quote...' : 'Record a voice note. BuildMyHouse will turn it into a quote.'}
            onPress={() => { void toggleVoice(); }}
            busy={suggesting && !listening}
          />
          <Pressable onPress={() => setQuoteStep('review')}><Text style={styles.link}>Write the stages yourself</Text></Pressable>
          {sheetError ? <Text style={styles.error}>{sheetError}</Text> : null}
        </Sheet>
      ) : null}
      {sheet === 'quote' && quoteStep === 'review' ? (
        <Sheet title="Send a quote" hint="Check this quote and change anything that is wrong. Then send." action="Send quote" onClose={() => setSheet(null)} onSubmit={async () => {
          if (!scope.trim()) {
            setSheetError('Write the work to be done.');
            return;
          }
          const stages = stagesDraft.map((stage) => ({
            name: stage.name.trim() || 'Stage',
            amount: Number(stage.amount),
            duration: stage.duration.trim() || 'As agreed',
            doneWhen: stage.doneWhen.trim() || 'This stage is finished.',
          }));
          if (stages.some((stage) => !(stage.amount > 0))) {
            setSheetError('Enter a price in naira for every stage.');
            return;
          }
          const scopeText = materialsNote.trim() ? `${scope.trim()}\n\nMaterials: ${materialsNote.trim()}` : scope.trim();
          try {
            await client.post(`/job-chats/${jobId}/agreements`, {
              title: thread.title,
              scope: scopeText,
              exclusions,
              materialsBy,
              contractorAmount: stages.reduce((sum, stage) => sum + stage.amount, 0),
              inspectionChoice: 'skipped',
              stages,
            });
            setSheet(null);
            setSheetError('');
            await load();
          } catch (err) {
            setSheetError(err instanceof Error ? err.message : 'The quote was not sent.');
          }
        }}>
          {questions.map((question) => <Text key={question} style={styles.note}>{question}</Text>)}
          <Pressable onPress={() => { void suggestFromChat({ transcript: [scope, materialsNote, exclusions].filter(Boolean).join('\n') }); }}>
            <Text style={styles.link}>{suggesting ? 'Writing another quote...' : 'Write it again'}</Text>
          </Pressable>
          <Text style={styles.label}>The work</Text>
          <TextInput value={scope} onChangeText={setScope} placeholder="Work to be done" style={styles.field} />
          <Text style={styles.label}>Left out</Text>
          <TextInput value={exclusions} onChangeText={setExclusions} placeholder="Parts or work left out" style={styles.field} />
          <Text style={styles.label}>Who buys materials?</Text>
          <View style={styles.choiceRow}>
            {MATERIALS.map((item) => (
              <Pressable key={item} style={[styles.choice, materialsBy === item && styles.choiceOn]} onPress={() => setMaterialsBy(item)}>
                <Text style={materialsBy === item ? styles.choiceOnText : styles.body}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Materials to buy</Text>
          <TextInput value={materialsNote} onChangeText={setMaterialsNote} placeholder="What needs to be bought" style={styles.field} />
          {stagesDraft.map((stage, index) => (
            <View key={`stage-${index}`} style={styles.details}>
              <Text style={styles.label}>Stage {index + 1}</Text>
              <TextInput value={stage.name} onChangeText={(value) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, name: value } : row))} placeholder="Stage name" style={styles.field} />
              <Text style={styles.label}>How long</Text>
              <TextInput value={stage.duration} onChangeText={(value) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, duration: value } : row))} placeholder="As agreed" style={styles.field} />
              <Text style={styles.label}>Your price (₦)</Text>
              <TextInput value={stage.amount} onChangeText={(value) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, amount: value } : row))} placeholder="0" keyboardType="decimal-pad" style={styles.field} />
              <Text style={styles.label}>Finished when</Text>
              <TextInput value={stage.doneWhen} onChangeText={(value) => setStagesDraft((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, doneWhen: value } : row))} placeholder="This stage is finished." style={styles.field} />
              {stagesDraft.length > 1 ? (
                <Pressable onPress={() => setStagesDraft((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>
                  <Text style={styles.link}>Remove stage</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          <Pressable onPress={() => setStagesDraft((rows) => [...rows, { name: 'Another stage', amount: '', duration: 'As agreed', doneWhen: 'This stage is finished.' }])}>
            <Text style={styles.link}>Add a stage</Text>
          </Pressable>
          {sheetError ? <Text style={styles.error}>{sheetError}</Text> : null}
        </Sheet>
      ) : null}
      {sheet === 'decline' ? (
        <Sheet title="Decline this job?" hint="If you are unavailable, BuildMyHouse can connect the homeowner with another artisan." action="Decline job" onClose={() => setSheet(null)} onSubmit={async () => {
          try {
            await client.post(`/job-chats/${jobId}/decline`, { reason: 'not_available' });
            setSheet(null);
            await load();
          } catch (err) {
            setSheetError(err instanceof Error ? err.message : 'The job was not declined.');
          }
        }}>
          <Pressable onPress={() => setSheet(null)}><Text style={styles.link}>Continue chatting</Text></Pressable>
          {sheetError ? <Text style={styles.error}>{sheetError}</Text> : null}
        </Sheet>
      ) : null}
      {sheet === 'fund' && agreement?.money ? (
        <Sheet title="Fund stage 1" onClose={() => setSheet(null)}>
          <Text style={styles.pinTitle}>{naira(agreement.money.firstStageDue)}</Text>
          <Text style={styles.body}>{thread.payLine}</Text>
          {thread.paymentAccount ? (
            <View style={styles.details}>
              <Text style={styles.label}>Pay into this BuildMyHouse account</Text>
              <Text style={styles.body}>{thread.paymentAccount.bankName}</Text>
              <Text style={styles.pinTitle}>{thread.paymentAccount.accountNumber}</Text>
              <Text style={styles.body}>{thread.paymentAccount.accountName}</Text>
            </View>
          ) : (
            <Text style={styles.muted}>BuildMyHouse will show the account here once it is saved in admin.</Text>
          )}
          <Text style={styles.body}>Use this as the payment description: {thread.paymentCode || 'the project code'}</Text>
          <Text style={styles.muted}>Bank transfer. BuildMyHouse confirms the payment before work starts.</Text>
          <Pressable style={styles.black} onPress={async () => {
            try {
              await client.post(`/job-chats/${jobId}/funding/declare`, { amount: agreement.money?.firstStageDue });
              setSheetError('');
              setSheet(null);
              await load();
            } catch (err) {
              setSheetError(err instanceof Error ? err.message : 'The payment was not declared.');
            }
          }}><Text style={styles.blackText}>I've sent {naira(agreement.money.firstStageDue)}</Text></Pressable>
          {sheetError ? <Text style={styles.error}>{sheetError}</Text> : null}
        </Sheet>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function Receipt({ message }: { message: ChatMessage }) {
  if (!message.mine) return null;
  return <Text style={styles.receipt}>{message.read ? 'Seen' : 'Sent'}</Text>;
}

function WaitingMark() {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  return <Animated.View style={[styles.waitDot, { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]} />;
}

function PulseChoice({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(scale, { toValue: 1.02, duration: 800, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 800, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [scale]);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable style={styles.bigChoice} onPress={onPress} disabled={busy}>
        <Text style={styles.bigChoiceText}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

function StatusCard({ thread, otherName, started, showNoReply, feeTotal, onBook, onQuote, onAcceptInspection, onNewTime, onWait, onReplace, onApprove, onEdit, onFund, onDirections, onOpenProject, onMoreWork, onVerify, onRequestChanges }: {
  thread: Thread;
  otherName: string;
  started: boolean;
  showNoReply: boolean;
  feeTotal: number;
  onBook: () => void;
  onQuote: () => void;
  onAcceptInspection: () => void;
  onNewTime: () => void;
  onWait: () => void;
  onReplace: () => void;
  onApprove: () => void;
  onEdit: () => void;
  onFund: () => void;
  onDirections: () => void;
  onOpenProject: () => void;
  onMoreWork?: () => void;
  onVerify?: () => void;
  onRequestChanges: () => void;
}) {
  const agreement = thread.agreement;
  const inspection = thread.inspection;
  const money = agreement?.money;
  let title = '';
  let line = '';
  let waiting = '';
  let actions: { label: string; onPress: () => void; solid?: boolean }[] = [];
  const homeownerMoney = thread.viewerRole !== 'provider' && money;

  if (thread.fundingConfirmedAt && thread.projectId) {
    title = 'This job chat is finished.';
    line = 'The messages from before payment are in the project chat.';
    actions = [{ label: 'Open the project', onPress: onOpenProject, solid: true }];
    if (onMoreWork) actions.push({ label: 'See new jobs', onPress: onMoreWork });
  } else if (thread.status === 'finding_replacement') {
    title = 'Finding another artisan';
    line = 'Your photos and notes stay with the job. Your chat stays here.';
  } else if (showNoReply) {
    title = `${otherName} hasn't answered yet`;
    line = 'You can give them more time, or we can find someone else now.';
    actions = [
      { label: 'Find another artisan', onPress: onReplace, solid: true },
      { label: 'Give them 15 min', onPress: onWait },
    ];
  } else if (agreement?.bothApproved && !thread.providerVerified) {
    title = thread.viewerRole === 'provider' ? 'Complete verification before work can begin.' : 'Waiting for artisan verification.';
    if (thread.viewerRole === 'provider' && onVerify) actions = [{ label: 'Complete verification', onPress: onVerify, solid: true }];
  } else if (agreement?.bothApproved && thread.providerVerified && !thread.fundingConfirmedAt) {
    if (thread.viewerRole === 'provider') {
      waiting = thread.fundingDeclaredAt ? 'Payment is waiting for confirmation.' : 'Waiting for the homeowner to pay the first stage.';
    } else if (thread.fundingDeclaredAt) {
      waiting = 'Payment is waiting for confirmation.';
    } else {
      title = 'Your first stage is ready for funding.';
      line = thread.payLine || '';
      actions = [{ label: 'Declare payment', onPress: onFund, solid: true }];
    }
  } else if (agreement && !agreement.bothApproved) {
    title = (agreement.version || 1) > 1 ? 'The quotation has been updated.' : 'Review and approve the quotation.';
    const stages = agreement.money?.stages || [];
    line = stages.length
      ? stages.map((stage) => `${stage.name} · ${stage.duration || 'As agreed'} · ${naira(stage.amount)}`).join('\n')
      : agreement.scope;
    if (agreement.changesRequested) waiting = 'The homeowner asked for changes.';
    else if (agreement.approvedByMe) waiting = 'Waiting for the other person to approve.';
    const approveLabel = (agreement.version || 1) > 1 ? 'Approve updated quote' : 'Approve';
    if (thread.viewerRole === 'provider' && (!agreement.approvedByMe || agreement.changesRequested)) {
      actions = [
        { label: approveLabel, onPress: onApprove, solid: true },
        { label: 'Edit quotation', onPress: onEdit },
      ];
    } else if (thread.viewerRole !== 'provider' && (!agreement.approvedByMe || agreement.changesRequested)) {
      actions = [
        { label: approveLabel, onPress: onApprove, solid: true },
        { label: 'Request changes', onPress: onRequestChanges },
      ];
    }
  } else if (inspection?.status === 'accepted') {
    title = 'Your appointment time is agreed.';
    line = [inspection.day, inspection.window, inspection.address, inspection.feeLabel].filter(Boolean).join(' · ');
    if (thread.viewerRole === 'provider') actions = [{ label: 'Send a quote', onPress: onQuote, solid: true }];
    line = [line, thread.viewerRole === 'provider'
      ? 'Ask the client to pay through BuildMyHouse. That brings more jobs, a stronger rating, and work with Nigerians abroad. BuildMyHouse does not take a commission from your price.'
      : 'After the visit, agree a price you are happy with. Pay only through BuildMyHouse. Paying in the app avoids problems, and it does not add to the job cost.'
    ].filter(Boolean).join('\n');
  } else if (inspection?.status === 'proposed' || inspection?.status === 'rescheduled') {
    const canAnswer = Boolean(inspection.proposedRole && inspection.proposedRole !== thread.viewerRole);
    line = [inspection.day, inspection.window, inspection.address, inspection.feeLabel].filter(Boolean).join(' · ');
    if (canAnswer) {
      title = inspection.proposedRole === 'provider' ? 'Your artisan has suggested a time.' : `${otherName} has suggested a time.`;
      actions = [
        { label: 'Accept time', onPress: onAcceptInspection, solid: true },
        { label: 'Suggest another time', onPress: onNewTime },
      ];
    } else {
      waiting = 'Waiting for the other person to accept this time.';
    }
  } else if (thread.viewerRole === 'provider' && started) {
    title = 'Does this job need an inspection?';
    actions = [
      { label: 'Suggest a time', onPress: onBook, solid: true },
      { label: 'Quote without a visit', onPress: onQuote },
    ];
  } else if (thread.viewerRole === 'provider') {
    waiting = 'You can message the homeowner now.';
  } else if (started) {
    waiting = '';
  } else if (thread.providerName) {
    waiting = `You can message ${otherName} now.`;
  }

  if (!title && !waiting) return null;
  return (
    <View style={styles.next}>
      {title ? <Text style={styles.pinTitle}>{title}</Text> : null}
      {waiting ? (
        <View style={styles.waitingRow}>
          <WaitingMark />
          <Text style={styles.muted}>{waiting}</Text>
        </View>
      ) : null}
      {line ? <Text style={styles.body} numberOfLines={12}>{line}</Text> : null}
      {homeownerMoney && agreement && !agreement.bothApproved ? (
        <View style={styles.details}>
          <Text style={styles.body}>Job price {naira(money?.contractorAmount)}</Text>
          <Text style={styles.body}>Fee {naira(feeTotal)}</Text>
          <Text style={styles.body}>Contingency {naira(money?.contingencyFee)}</Text>
          <Text style={styles.body}>Total budget {naira(money?.totalPayable)}</Text>
          <Text style={styles.pinTitle}>Due now {naira(money?.firstStageDue)}</Text>
          {thread.payLine ? <Text style={styles.muted}>{thread.payLine}</Text> : null}
        </View>
      ) : null}
      {thread.viewerRole === 'provider' && money && agreement && !agreement.bothApproved ? (
        <>
          <Text style={styles.body}>Your price {naira(money.contractorAmount)}</Text>
          {money.line ? <Text style={styles.muted}>{money.line}</Text> : null}
        </>
      ) : null}
      {inspection?.status === 'accepted' && thread.viewerRole === 'provider' ? (
        <Pressable onPress={onDirections}><Text style={styles.link}>Directions</Text></Pressable>
      ) : null}
      {actions.map((action) => (
        <Pressable key={action.label} style={[styles.stepButton, action.solid && styles.black]} onPress={action.onPress}>
          <Text style={action.solid ? styles.blackText : styles.body}>{action.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Sheet({ title, hint, action, children, onClose, onSubmit }: {
  title: string;
  hint?: string;
  action?: string;
  children: ReactNode;
  onClose: () => void;
  onSubmit?: () => void | Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  return (
    <View style={styles.overlay}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <Text style={[styles.pinTitle, { flex: 1 }]}>{title}</Text>
          <Pressable onPress={onClose}><Text style={styles.body}>Close</Text></Pressable>
        </View>
        {hint ? <Text style={styles.muted}>{hint}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.sheetScroll} contentContainerStyle={{ gap: 8 }}>
          {children}
        </ScrollView>
        {onSubmit && action ? (
          <Pressable
            style={styles.black}
            disabled={pending}
            onPress={async () => {
              setPending(true);
              try { await onSubmit(); } finally { setPending(false); }
            }}
          >
            <Text style={styles.blackText}>{pending ? 'Sending...' : action}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: '#fff', position: 'relative' as const },
  page: { flex: 1, backgroundColor: '#fff', padding: 24, gap: 8 },
  header: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#eee' },
  job: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#eee' },
  expanded: { maxHeight: 180, overflow: 'scroll' as const, backgroundColor: '#f3f4f6', paddingHorizontal: 16, paddingVertical: 10, gap: 6 },
  messages: { flex: 1, minHeight: 0 },
  thumb: { width: 72, height: 72, borderRadius: 8, backgroundColor: '#e5e7eb' },
  next: { borderTopWidth: 1, borderTopColor: '#eee', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, gap: 8 },
  stepButton: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, minHeight: 44, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 14 },
  label: { fontSize: 12, fontWeight: '600' as const, marginTop: 4 },
  error: { color: '#a32d2d', fontSize: 13 },
  details: { gap: 2 },
  overlay: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' as const, zIndex: 30 },
  backdrop: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)', zIndex: 1 },
  sheetScroll: { maxHeight: 520 },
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
  mineWrap: { alignSelf: 'flex-end' as const, maxWidth: '80%' as const },
  receipt: { color: '#737373', fontSize: 12, marginTop: 4, textAlign: 'right' as const },
  sendingRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  bigChoice: { backgroundColor: '#111', borderRadius: 18, padding: 18, minHeight: 84, justifyContent: 'center' as const },
  bigChoiceText: { color: '#fff', fontSize: 18, fontWeight: '700' as const, lineHeight: 24 },
  waitingRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  waitDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#d4d4d4', borderTopColor: '#111' },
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
  composer: { flexDirection: 'row' as const, gap: 8, alignItems: 'center' as const, padding: 12, borderTopWidth: 1, borderTopColor: '#eee', backgroundColor: '#fff' },
  plus: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#f3f4f6', alignItems: 'center' as const, justifyContent: 'center' as const },
  plusText: { fontSize: 22, lineHeight: 24 },
  input: { flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: '#f3f4f6', paddingHorizontal: 14, fontSize: 16 },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#111', alignItems: 'center' as const, justifyContent: 'center' as const },
  sendText: { color: '#fff', fontSize: 18 },
  block: { marginHorizontal: 12, padding: 10, backgroundColor: '#FEF2F2', borderRadius: 12 },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 10, maxHeight: '92%' as const, zIndex: 2 },
  sheetHead: { flexDirection: 'row' as const, justifyContent: 'space-between' as const, alignItems: 'center' as const },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  field: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, minHeight: 44, paddingHorizontal: 12, fontSize: 16 },
  choiceRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  choice: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  choiceOn: { backgroundColor: '#111', borderColor: '#111' },
  choiceOnText: { color: '#fff', fontWeight: '700' as const },
  action: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10 },
  black: { backgroundColor: '#111', borderRadius: 999, minHeight: 48, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 16 },
  green: { backgroundColor: '#22C55E', borderColor: '#22C55E' },
  blackText: { color: '#fff', fontWeight: '700' as const },
};
