import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import PinDrop from './PinDrop';
import { NextStepCard, ShowMeHowSheet, type ChatTheme } from './chat-chrome';
import { useChatPresence, type PresenceAdapters } from './useChatPresence';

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
type LineItem = { item: string; quantity?: number | null; unitPrice?: number | null; amount?: number | null; flag?: string | null; ask?: string | null };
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
  lineItems?: LineItem[];
};
type NextStep = {
  id: string;
  cardKey: string;
  label?: string;
  title: string;
  body: string;
  action: string;
  secondary?: string | null;
  showHow?: boolean;
  dismissLabel?: string | null;
  stageId?: string | null;
  payload?: { imageMessageId?: string; audioMessageId?: string; hasPhoto?: boolean; hasVideo?: boolean } | null;
  money?: boolean;
};
type LocationPayload = { latitude?: number | null; longitude?: number | null; address?: string; landmark?: string; url?: string; kind?: string; title?: string; body?: string; action?: string };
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
  conversationId?: string;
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
  projectContractorId?: string | null;
  paymentAccount?: { bankName: string; accountNumber: string; accountName: string } | null;
  paymentCode?: string | null;
  providerBrief?: string | null;
  whatsappFallbackUrl?: string | null;
  messages?: ChatMessage[];
  agreement?: Agreement | null;
  nextStep?: NextStep | null;
};

const RoomStylesContext = createContext<any>(null);
function useRoomStyles() {
  return useContext(RoomStylesContext) || lightStyles;
}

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

export default function JobChatRoom({ jobId, client, projectPath, onUpload, onVerify, onMoreWork, onBack, onContactPreference, onSessionExpired, sessionExpiredLine, theme = 'light', initialAction, onInitialActionHandled, presence }: {
  jobId: string;
  client: JobChatClient;
  projectPath?: (projectId: string, contractorId?: string | null) => string;
  onUpload?: (kind: 'image' | 'video' | 'file') => Promise<{ url: string; type: string; name?: string } | null>;
  onVerify?: () => void;
  onMoreWork?: () => void;
  onBack?: () => void;
  onContactPreference?: () => void;
  onSessionExpired?: () => void;
  sessionExpiredLine?: string;
  theme?: ChatTheme;
  initialAction?: { open?: string | null; cardId?: string | null };
  onInitialActionHandled?: () => void;
  presence?: PresenceAdapters | null;
}) {
  const styles = useMemo(() => roomStyles(theme), [theme]);
  const scrollRef = useRef<ScrollView>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  useChatPresence(thread?.conversationId, Boolean(thread?.conversationId && thread.viewerRole !== 'admin'), presence);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState('');
  const [sheet, setSheet] = useState<'attach' | 'pin' | 'address' | 'book' | 'quote' | 'fund' | 'decline' | 'bank' | 'how' | 'quoteView' | null>(null);
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountOwnerName, setAccountOwnerName] = useState('');
  const [howCard, setHowCard] = useState<string>('');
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
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const messageKey = useRef('');
  const recorder = useRef<any>(null);
  const handledInitialAction = useRef(false);
  const tappedInitialCard = useRef(false);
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
    load().catch((err) => {
      const message = err.message || 'Could not open the job chat.';
      setError(message);
      if (/401|expired|Unauthorized|Invalid/i.test(message)) onSessionExpired?.();
    });
  }, [jobId]);

  useEffect(() => {
    if (!thread || handledInitialAction.current || !initialAction?.open) return;
    handledInitialAction.current = true;
    onInitialActionHandled?.();
    const open = initialAction.open;
    const cardId = initialAction.cardId;
    const cardKey = thread.nextStep?.cardKey || null;
    if (cardId && open !== 'money_gc' && !tappedInitialCard.current) {
      tappedInitialCard.current = true;
      void client.post(`/job-chats/${jobId}/next-step/${cardId}`, { action: 'tapped' }).catch(() => undefined);
    }
    if (open === 'verification') {
      onVerify?.();
      return;
    }
    if (open === 'payout_account' && (!cardKey || cardKey === 'payout_account')) {
      setSheet('bank');
      return;
    }
    if (open === 'photo_quote' && (!cardKey || cardKey === 'photo_quote')) {
      setSheet('quote');
      setQuoteStep('review');
      void suggestFromChat({ imageMessageId: thread.nextStep?.payload?.imageMessageId });
      return;
    }
    if (open === 'voice_quote' && (!cardKey || cardKey === 'voice_quote')) {
      setSheet('quote');
      void suggestFromChat({ audioMessageId: thread.nextStep?.payload?.audioMessageId });
      return;
    }
    if (open === 'unclear_photo' && (!cardKey || cardKey === 'unclear_photo')) {
      setSheet('attach');
      return;
    }
    if (open === 'inspection_done' || open === 'quote') {
      if (thread.agreement && !thread.agreement.approvedByMe) setSheet('quoteView');
      else openQuote();
      return;
    }
    if (open === 'money_gc') {
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [thread, initialAction?.open, initialAction?.cardId, jobId]);

  useEffect(() => {
    if (!thread?.id || thread.ended) return;
    const timer = setInterval(() => { load().catch(() => undefined); }, 8000);
    return () => clearInterval(timer);
  }, [thread?.id, thread?.ended]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const composer = () => document.getElementById('job-chat-composer');
    const inside = (node: EventTarget | null) => {
      const root = composer();
      return Boolean(root && node instanceof Node && root.contains(node));
    };
    const onFocusIn = (event: FocusEvent) => {
      if (inside(event.target)) setComposerFocused(true);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!inside(event.target) || inside(event.relatedTarget)) return;
      setTimeout(() => {
        if (inside(document.activeElement)) return;
        setComposerFocused(false);
      }, 80);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  const days = useMemo(() => upcomingDays(), []);

  const send = async (content: string, type = 'text', payload?: LocationPayload) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    if (!messageKey.current) {
      const cryptoRef = globalThis.crypto;
      messageKey.current = cryptoRef?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }
    const clientMessageId = messageKey.current;
    try {
      const body = await client.post(`/job-chats/${jobId}/messages`, {
        content,
        type,
        clientMessageId,
        payload: { ...(payload || {}), clientMessageId },
      });
      if (body?.code === 'contact_blocked' || body?.code === 'bank_blocked') {
        setBlocked(body.message);
        setSendError('');
        await load();
        return;
      }
      if (body?.suggestDecline) setSheet('decline');
      setDraft('');
      messageKey.current = '';
      setBlocked('');
      setSendError('');
      setSheet(null);
      await load();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'The message was not sent.');
    } finally {
      sendingRef.current = false;
      setSending(false);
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
    return (
      <View style={styles.page}>
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
        ) : null}
        <Text style={styles.title}>Could not open this job chat</Text>
        <Text style={styles.body}>{/401|expired|Unauthorized|Invalid/i.test(error) ? (sessionExpiredLine || 'Open your chat link again to get a new code.') : error}</Text>
      </View>
    );
  }
  if (!thread) {
    return (
      <View style={styles.page}>
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
        ) : null}
        <Text style={styles.body}>Opening your job chat...</Text>
      </View>
    );
  }
  if (thread.ended) {
    return <View style={styles.page}><Text style={styles.title}>This job chat is no longer yours</Text><Text style={styles.body}>{thread.line}</Text></View>;
  }

  const otherName = thread.viewerRole === 'provider' ? firstName(thread.homeownerName) : firstName(thread.providerName);
  const roleLabel = thread.viewerRole === 'provider' ? 'Homeowner' : 'Artisan';
  const artisanJoined = Boolean(thread.providerJoinedAt);
  const headerTitle = thread.viewerRole === 'homeowner' && !artisanJoined
    ? 'BuildMyHouse · Job chat'
    : `${otherName} · ${roleLabel}${thread.area ? ` · ${thread.area}` : ''}`;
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
    setLineItems(Array.isArray(draft?.lineItems) ? draft.lineItems : []);
    if (draft?.unclear) setSheetError('We could not read this photo clearly. Send a clearer photo, or write the quote yourself.');
    const nextQuestions = Array.isArray(draft?.questions) ? draft.questions.map(String) : [];
    if (draft?.voiceTranscript) nextQuestions.unshift(`Heard: ${draft.voiceTranscript}`);
    if (draft?.voiceMissing) nextQuestions.unshift('The voice note was not heard. Record it again, or check this quote from the chat.');
    setQuestions(nextQuestions);
    setQuoteStep('review');
  };

  const suggestFromChat = async (extra?: { audioBase64?: string; mimeType?: string; transcript?: string; imageMessageId?: string; audioMessageId?: string }) => {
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
    <RoomStylesContext.Provider value={styles}>
    <KeyboardAvoidingView style={screenStyle} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {composerFocused ? null : (
      <View>
      <View style={styles.header}>
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
        ) : null}
        <Text style={styles.headerTitle} numberOfLines={1}>{headerTitle}</Text>
        {onContactPreference ? (
          <Pressable accessibilityRole="button" accessibilityLabel="How we contact you" onPress={onContactPreference} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 }}>
            <Text style={styles.body}>Contact</Text>
          </Pressable>
        ) : null}
      </View>
      <Pressable style={styles.job} onPress={() => setJobOpen((open) => !open)}>
        <View style={{ flex: 1 }}>
          <Text style={styles.pinTitle} numberOfLines={1}>{thread.title || 'Job'}</Text>
          <Text style={styles.muted} numberOfLines={1}>{[thread.area, thread.urgency, `${thread.photoCount || 0} ${(thread.photoCount || 0) === 1 ? 'photo' : 'photos'}`].filter(Boolean).join(' · ')}</Text>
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
      </View>
      )}
      <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.thread} keyboardShouldPersistTaps="handled">
        <Text style={styles.system}>{thread.monitoringLine}</Text>
        {thread.messages?.map((message) => {
          if (message.visibility === 'admins') return null;
          if (message.type === 'card' && message.payload?.kind === 'intake_matching') {
            return (
              <View key={message.id} style={styles.matchCard}>
                <View style={styles.matchHead}>
                  <View style={styles.matchDot} />
                  <Text style={styles.matchKicker}>BUILDMYHOUSE</Text>
                </View>
                <Text style={styles.matchTitle}>{message.payload.title || message.content}</Text>
                {message.payload.body ? <Text style={styles.matchBody}>{message.payload.body}</Text> : null}
                <View style={styles.matchDots}>
                  <View style={styles.matchDot} />
                  <View style={[styles.matchDot, { opacity: 0.45 }]} />
                  <View style={[styles.matchDot, { opacity: 0.25 }]} />
                </View>
              </View>
            );
          }
          if (message.type === 'card' && message.payload?.kind === 'intake_photos') {
            const openAttach = () => {
              if (thread.viewerRole !== 'homeowner' || thread.closed) return;
              setComposerFocused(false);
              setSheet('attach');
            };
            return (
              <Pressable key={message.id} onPress={openAttach} style={styles.photoNudge}>
                <Text style={styles.photoNudgeText}>{message.payload.title || message.content}</Text>
                <Text style={styles.photoNudgeAction}>{message.payload.action || 'Tap + to add them'} ↓</Text>
              </Pressable>
            );
          }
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
        {thread.whatsappFallbackUrl && thread.viewerRole === 'homeowner' ? (
          <Pressable onPress={() => Linking.openURL(thread.whatsappFallbackUrl as string)} style={styles.whatsappFallbackWrap}>
            <Text style={styles.whatsappFallback}>Faster on WhatsApp</Text>
          </Pressable>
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

      {thread.nextStep ? (
        <NextStepCard
          theme={theme}
          label={thread.nextStep.label}
          title={thread.nextStep.title}
          line={thread.nextStep.body}
          action={thread.nextStep.action}
          secondary={thread.nextStep.secondary}
          showHow={thread.nextStep.showHow}
          dismissLabel={thread.nextStep.dismissLabel}
          onDismiss={() => { void client.post(`/job-chats/${jobId}/next-step/${thread.nextStep?.id}`, { action: 'dismissed' }).then(() => load()); }}
          onShowHow={() => { setHowCard(thread.nextStep?.cardKey || ''); setSheet('how'); void client.post(`/job-chats/${jobId}/next-step/${thread.nextStep?.id}`, { action: 'tutorial' }); }}
          onSecondary={() => {
            void client.post(`/job-chats/${jobId}/next-step/${thread.nextStep?.id}`, { action: 'tapped' });
            if (thread.nextStep?.cardKey === 'unclear_photo') { setQuoteStep('review'); setSheet('quote'); }
          }}
          onPress={() => {
            void client.post(`/job-chats/${jobId}/next-step/${thread.nextStep?.id}`, { action: thread.nextStep?.money ? 'done' : 'tapped' }).then(() => load());
            const key = thread.nextStep?.cardKey;
            if (key === 'photo_quote') {
              setSheet('quote');
              setQuoteStep('review');
              void suggestFromChat({ imageMessageId: thread.nextStep?.payload?.imageMessageId });
            } else if (key === 'voice_quote') {
              setSheet('quote');
              void suggestFromChat({ audioMessageId: thread.nextStep?.payload?.audioMessageId });
            } else if (key === 'unclear_photo') {
              setSheet('attach');
            } else if (key === 'inspection_done') {
              openQuote();
            } else if (key === 'quote_sent') {
              setSheet('quoteView');
            } else if (key === 'payout_account') {
              setSheet('bank');
            } else if (key === 'money_gc' || key === 'money_ho') {
              void load();
            }
          }}
        />
      ) : composerFocused ? null : (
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
        onOpenProject={() => { if (thread.projectId && projectPath) Linking.openURL(projectPath(thread.projectId, thread.projectContractorId)); }}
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
      )}

      {!thread.closed ? (
        <View nativeID="job-chat-composer" style={styles.composer} onTouchStart={() => setComposerFocused(true)}>
          <Pressable style={styles.plus} onPress={() => { setComposerFocused(false); setSheet('attach'); }}><Text style={styles.plusText}>+</Text></Pressable>
          <TextInput value={draft} onChangeText={setDraft} onPressIn={() => setComposerFocused(true)} onFocus={() => { setComposerFocused(true); setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 30); }} onSubmitEditing={() => { if (!sending && draft.trim()) void send(draft.trim()); }} onBlur={() => {
            setTimeout(() => {
              if (Platform.OS === 'web' && typeof document !== 'undefined') {
                const root = document.getElementById('job-chat-composer');
                if (root && document.activeElement && root.contains(document.activeElement)) return;
              }
              setComposerFocused(false);
            }, 80);
          }} placeholder="Message" placeholderTextColor="#737373" style={styles.input} />
          <Pressable style={[styles.send, sending && styles.sendBusy]} disabled={sending} onPress={() => { if (!sending && draft.trim()) void send(draft.trim()); }}><Text style={styles.sendText}>↑</Text></Pressable>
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
        <Sheet title="Send a quote" hint="A quote is how this becomes a professional job." onClose={() => { if (listening) void toggleVoice(); setSheet(null); }}>
          {listening ? (
            <RecordingCard onStop={() => { void toggleVoice(); }} />
          ) : (
            <>
              <QuoteChoice index={0} tone="primary" icon="spark" label={suggesting ? 'Writing your quote...' : 'Let BuildMyHouse write the quote from this chat'} busy={suggesting} disabled={suggesting} onPress={() => { void suggestFromChat(); }} />
              <QuoteChoice index={1} tone="secondary" icon="mic" label="Record a voice note. BuildMyHouse will turn it into a quote." disabled={suggesting} onPress={() => { void toggleVoice(); }} />
              <WriteStages index={2} onPress={() => setQuoteStep('review')} />
            </>
          )}
          {sheetError ? <Text style={styles.error}>{sheetError}</Text> : null}
        </Sheet>
      ) : null}
      {sheet === 'quote' && quoteStep === 'review' ? (
        <Sheet title="Check your quote" hint="Check every line. Change anything that is wrong. Nothing goes to the homeowner until you tap Send quote." action="Send quote" onClose={() => setSheet(null)} onSubmit={async () => {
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
              lineItems,
            });
            setSheet(null);
            setSheetError('');
            await load();
          } catch (err) {
            setSheetError(err instanceof Error ? err.message : 'The quote was not sent.');
          }
        }}>
          {questions.map((question) => <Text key={question} style={styles.note}>{question}</Text>)}
          {lineItems.length ? (
            <View style={styles.details}>
              <Text style={styles.pinTitle}>Items on your quote</Text>
              {lineItems.map((line, index) => (
                <View key={`${line.item}-${index}`} style={styles.card}>
                  <TextInput
                    value={line.item}
                    onChangeText={(value) => setLineItems((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, item: value } : row))}
                    placeholder="Item"
                    style={styles.field}
                  />
                  <Text style={styles.label}>Qty</Text>
                  <TextInput
                    value={line.quantity != null ? String(line.quantity) : ''}
                    onChangeText={(value) => setLineItems((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, quantity: Number(value) || null } : row))}
                    placeholder="Qty"
                    keyboardType="decimal-pad"
                    style={styles.field}
                  />
                  <Text style={styles.label}>Unit price (₦)</Text>
                  <TextInput
                    value={line.unitPrice ? String(line.unitPrice) : ''}
                    onChangeText={(value) => setLineItems((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, unitPrice: Number(value) || null } : row))}
                    placeholder="Unit price"
                    keyboardType="decimal-pad"
                    style={styles.field}
                  />
                  <Text style={styles.label}>Amount (₦)</Text>
                  <TextInput
                    value={line.amount ? String(line.amount) : ''}
                    onChangeText={(value) => setLineItems((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, amount: Number(value) || null } : row))}
                    placeholder="Please fill in this amount"
                    keyboardType="decimal-pad"
                    style={styles.field}
                  />
                  {line.flag ? <Text style={styles.note}>{line.flag}</Text> : null}
                  {line.ask ? (
                    <View style={styles.choiceRow}>
                      <Pressable style={[styles.choice, styles.choiceOn, { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' }]} onPress={() => setLineItems((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, flag: null, ask: null } : row))}><Text style={styles.choiceOnText}>{/drum/i.test(line.item) ? `Yes, ${line.quantity} drums` : `Yes, ${line.quantity}`}</Text></Pressable>
                      <Pressable style={[styles.choice, { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' }]} onPress={() => setLineItems((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, flag: null, ask: null, amount: null } : row))}><Text style={styles.body}>Change it</Text></Pressable>
                    </View>
                  ) : null}
                </View>
              ))}
              <Text style={styles.muted}>Every number here comes from your photo or the chat. BuildMyHouse did not add any price.</Text>
            </View>
          ) : null}
          <Pressable onPress={() => { void suggestFromChat({ transcript: [scope, materialsNote, exclusions].filter(Boolean).join('\n') }); }}>
            <Text style={styles.link}>{suggesting ? 'Writing another quote...' : 'Write it again'}</Text>
          </Pressable>
          <Text style={styles.label}>The work</Text>
          <TextInput value={scope} onChangeText={setScope} placeholder="Work to be done" multiline style={[styles.field, { minHeight: 88, textAlignVertical: 'top', paddingVertical: 10 }]} />
          <Text style={styles.label}>Left out</Text>
          <TextInput value={exclusions} onChangeText={setExclusions} placeholder="Parts or work left out" multiline style={[styles.field, { minHeight: 64, textAlignVertical: 'top', paddingVertical: 10 }]} />
          <Text style={styles.label}>Who buys materials?</Text>
          <View style={styles.choiceRow}>
            {MATERIALS.map((item) => (
              <Pressable key={item} style={[styles.choice, materialsBy === item && styles.choiceOn]} onPress={() => setMaterialsBy(item)}>
                <Text style={materialsBy === item ? styles.choiceOnText : styles.body}>{item}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Materials to buy</Text>
          <TextInput value={materialsNote} onChangeText={setMaterialsNote} placeholder="What needs to be bought" multiline style={[styles.field, { minHeight: 64, textAlignVertical: 'top', paddingVertical: 10 }]} />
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
      {sheet === 'bank' ? (
        <Sheet title="Your bank account" hint="BuildMyHouse pays you into this account. Only BuildMyHouse sees it." action="Save bank account" onClose={() => setSheet(null)} onSubmit={async () => {
          try {
            await client.post('/contractors/bank-accounts', { bankName, accountNumber, accountOwnerName });
            setSheet(null);
            await load();
          } catch (err) {
            setSheetError(err instanceof Error ? err.message : 'The bank account was not saved.');
          }
        }}>
          <Text style={styles.label}>Bank name</Text>
          <TextInput value={bankName} onChangeText={setBankName} placeholder="Example bank" style={styles.field} />
          <Text style={styles.label}>Account number</Text>
          <TextInput value={accountNumber} onChangeText={setAccountNumber} placeholder="10 digits" keyboardType="number-pad" style={styles.field} />
          <Text style={styles.label}>Account name</Text>
          <TextInput value={accountOwnerName} onChangeText={setAccountOwnerName} placeholder="Name on the account" style={styles.field} />
          <Text style={styles.muted}>Same details as Profile, Bank Details. You can add up to 2 accounts.</Text>
          {sheetError ? <Text style={styles.error}>{sheetError}</Text> : null}
        </Sheet>
      ) : null}
      {sheet === 'quoteView' && agreement ? (
        <Sheet title={`QUOTE FROM ${(firstName(thread.providerName) || 'THE ARTISAN').toUpperCase()}`} hint={agreement.scope} onClose={() => setSheet(null)}>
          {(agreement.lineItems || []).length ? (
            <View style={styles.details}>
              <View style={[styles.row, { flexDirection: 'row', justifyContent: 'space-between', gap: 8 }]}>
                <Text style={styles.muted}>Item</Text>
                <Text style={styles.muted}>Qty</Text>
                <Text style={styles.muted}>Amount</Text>
              </View>
              {(agreement.lineItems || []).map((line, index) => (
                <View key={`${line.item}-${index}`} style={[styles.row, { flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pinTitle}>{line.item}</Text>
                    {line.unitPrice ? <Text style={styles.muted}>{naira(line.unitPrice)} each</Text> : null}
                  </View>
                  <Text style={styles.body}>{line.quantity != null ? line.quantity : ''}</Text>
                  <Text style={styles.pinTitle}>{line.amount ? naira(line.amount) : ''}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <Text style={styles.pinTitle}>{firstName(thread.providerName) ? `${firstName(thread.providerName)}'s price` : 'Price'} {naira(agreement.money?.contractorAmount)}</Text>
          <Text style={styles.body}>Who buys materials? {agreement.materialsBy || 'To be agreed'}</Text>
          {(agreement.money?.stages || []).map((stage) => <Text key={stage.name} style={styles.body}>{stage.name}</Text>)}
          <Pressable style={[styles.black, { backgroundColor: '#C6F432' }]} onPress={() => act(async () => { await client.post(`/job-chats/${jobId}/agreements/${agreement.id}/approve`, {}); setSheet(null); }, 'The quote was not approved.')}><Text style={[styles.blackText, { color: '#111' }]}>Approve</Text></Pressable>
          <Pressable style={styles.action} onPress={() => act(async () => { await client.post(`/job-chats/${jobId}/agreements/${agreement.id}/changes`, {}); setSheet(null); }, 'The change request was not sent.')}><Text style={styles.body}>Ask for changes</Text></Pressable>
        </Sheet>
      ) : null}
      {sheet === 'how' ? (
        <ShowMeHowSheet
          theme={theme}
          steps={howSteps(howCard)}
          lastAction={howCard === 'photo_quote' ? 'Got it, make my quote' : 'Got it'}
          onClose={() => setSheet(null)}
          onFinish={() => {
            setSheet(null);
            if (howCard === 'photo_quote') {
              setSheet('quote');
              setQuoteStep('review');
              void suggestFromChat({ imageMessageId: thread.nextStep?.payload?.imageMessageId });
            } else if (howCard === 'payout_account') setSheet('bank');
            else if (howCard === 'inspection_done' || howCard === 'voice_quote') openQuote();
          }}
        />
      ) : null}
    </KeyboardAvoidingView>
    </RoomStylesContext.Provider>
  );
}

function howSteps(cardKey: string) {
  if (cardKey === 'photo_quote') {
    return [
      { title: 'Tap the lime button', body: 'It says "Turn this into my quote". You do not need to find anything else.' },
      { title: 'We read your photo', body: 'BuildMyHouse reads the items and prices you wrote. It does not add any price of its own.' },
      { title: 'Check the numbers, then send', body: 'Change anything that is wrong. The homeowner sees the quote only after you tap Send quote, and approves it in the app.' },
    ];
  }
  if (cardKey === 'payout_account') {
    return [
      { title: 'Tap Add bank account', body: 'The form is the same as Profile, Bank Details.' },
      { title: 'Enter the account BuildMyHouse should pay', body: 'Do not send the account number in the chat.' },
      { title: 'Save it', body: 'You can add up to 2 accounts.' },
    ];
  }
  return [
    { title: 'Tap the lime button', body: 'It opens the next step for this job.' },
    { title: 'Check what BuildMyHouse filled in', body: 'Nothing is sent until you confirm it.' },
    { title: 'Send when it looks right', body: 'The other person sees it only after you send it.' },
  ];
}

function Receipt({ message }: { message: ChatMessage }) {
  const styles = useRoomStyles();
  if (!message.mine) return null;
  return <Text style={styles.receipt}>{message.read ? 'Seen' : 'Sent'}</Text>;
}

function WaitingMark() {
  const styles = useRoomStyles();
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  return <Animated.View style={[styles.waitDot, { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]} />;
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      setReduce(media.matches);
      const onChange = () => setReduce(media.matches);
      media.addEventListener?.('change', onChange);
      return () => media.removeEventListener?.('change', onChange);
    }
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (alive) setReduce(value); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduce;
}

function QuoteMark({ kind, light }: { kind: 'spark' | 'mic'; light?: boolean }) {
  if (kind === 'spark') {
    return <Text style={{ color: light ? '#fff' : '#16A34A', fontSize: 22, lineHeight: 26 }}>✦</Text>;
  }
  const color = light ? '#fff' : '#16A34A';
  return (
    <View style={{ width: 18, height: 22, alignItems: 'center' }}>
      <View style={{ width: 8, height: 12, borderRadius: 4, backgroundColor: color }} />
      <View style={{ position: 'absolute', top: 6, width: 14, height: 9, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, borderWidth: 2, borderColor: color, borderTopWidth: 0 }} />
      <View style={{ width: 2, height: 4, backgroundColor: color }} />
      <View style={{ width: 10, height: 2, borderRadius: 1, backgroundColor: color }} />
    </View>
  );
}

function QuoteChoice({ label, icon, tone, onPress, disabled, busy, index }: {
  label: string;
  icon: 'spark' | 'mic';
  tone: 'primary' | 'secondary';
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  index: number;
}) {
  const styles = useRoomStyles();
  const reduce = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const rise = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const [hover, setHover] = useState(false);
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (reduce) return;
    Animated.timing(rise, { toValue: 1, duration: 220, delay: 90 + index * 40, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
  }, [index, reduce, rise]);
  const fill = tone === 'primary'
    ? (pressed ? '#1F1F1F' : hover ? '#262626' : '#111')
    : (pressed ? '#E5E5E5' : hover ? '#F5F5F5' : '#fff');
  return (
    <Animated.View style={{ opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }, { scale }] }}>
      <Pressable
        disabled={disabled}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        onPressIn={() => {
          setPressed(true);
          Animated.timing(scale, { toValue: 0.97, duration: reduce ? 0 : 120, useNativeDriver: true }).start();
        }}
        onPressOut={() => {
          setPressed(false);
          Animated.timing(scale, { toValue: 1, duration: reduce ? 0 : 120, useNativeDriver: true }).start();
        }}
        onPress={onPress}
        style={[styles.quoteChoice, tone === 'primary' ? styles.quotePrimary : styles.quoteSecondary, { backgroundColor: fill }, disabled && tone === 'secondary' ? { opacity: 0.5 } : null]}
      >
        <View style={[styles.quoteIcon, tone === 'primary' ? styles.quoteIconOn : styles.quoteIconOff]}>
          {busy ? <ActivityIndicator color={tone === 'primary' ? '#fff' : '#16A34A'} /> : <QuoteMark kind={icon} light={tone === 'primary'} />}
        </View>
        <Text style={[styles.quoteLabel, tone === 'primary' && styles.quoteLabelOn]}>{label}</Text>
        <Text style={[styles.quoteChevron, tone === 'primary' && styles.quoteLabelOn]}>›</Text>
      </Pressable>
    </Animated.View>
  );
}

function WriteStages({ onPress, index }: { onPress: () => void; index: number }) {
  const styles = useRoomStyles();
  const reduce = useReduceMotion();
  const rise = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return;
    Animated.timing(rise, { toValue: 1, duration: 220, delay: 90 + index * 40, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
  }, [index, reduce, rise]);
  return (
    <Animated.View style={{ opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
      <Pressable style={styles.writePill} onPress={onPress}>
        <Text style={styles.writeIcon}>✎</Text>
        <Text style={styles.writeText}>Write the stages yourself</Text>
      </Pressable>
    </Animated.View>
  );
}

function RecordingCard({ onStop }: { onStop: () => void }) {
  const styles = useRoomStyles();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const bars = [8, 16, 12, 22, 10, 18, 26, 14, 20, 9, 17, 24, 11, 19, 13, 21];
  return (
    <View style={styles.recordCard}>
      <View style={styles.recordTop}>
        <View style={styles.recordDot} />
        <View style={styles.wave}>
          {bars.map((height, index) => <View key={index} style={[styles.waveBar, { height }]} />)}
        </View>
        <Text style={styles.recordTime}>{clock}</Text>
      </View>
      <Pressable style={styles.recordStop} onPress={onStop}>
        <View style={styles.recordSquare} />
        <Text style={styles.blackText}>Stop and make the quote</Text>
      </Pressable>
      <Text style={styles.recordHint}>BuildMyHouse turns your voice note into a quote.</Text>
    </View>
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
  const styles = useRoomStyles();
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
    title = thread.viewerRole === 'provider' ? 'Complete your details check before work can begin.' : 'BuildMyHouse is checking the artisan\'s details before funding.';
    if (thread.viewerRole === 'provider' && onVerify) actions = [{ label: 'Complete verification', onPress: onVerify, solid: true }];
  } else if (agreement?.bothApproved && thread.providerVerified && !thread.fundingConfirmedAt) {
    if (thread.viewerRole === 'provider') {
      waiting = thread.fundingDeclaredAt ? 'BuildMyHouse is confirming the payment.' : 'The first stage is not funded yet.';
    } else if (thread.fundingDeclaredAt) {
      waiting = 'BuildMyHouse is confirming the payment.';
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
          {(agreement.lineItems || []).map((line, index) => (
            <Text key={`${line.item}-${index}`} style={styles.body}>{line.item} · {line.quantity ?? ''} · {line.amount ? naira(line.amount) : ''}</Text>
          ))}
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
  const styles = useRoomStyles();
  const [pending, setPending] = useState(false);
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const reduce = useReduceMotion();
  const backdrop = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const sheet = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return;
    Animated.parallel([
      Animated.timing(backdrop, { toValue: 1, duration: 250, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }),
      Animated.timing(sheet, { toValue: 1, duration: 250, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }),
    ]).start();
  }, [backdrop, reduce, sheet]);
  const sheetMotion = wide
    ? { opacity: sheet, transform: [{ scale: sheet.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) }] }
    : { opacity: sheet, transform: [{ translateY: sheet.interpolate({ inputRange: [0, 1], outputRange: [280, 0] }) }] };
  return (
    <View style={[styles.overlay, wide && styles.overlayWide]}>
      <Animated.View style={[styles.backdrop, { opacity: backdrop }]} />
      <Pressable style={styles.backdropTap} onPress={onClose} />
      <Animated.View style={[styles.sheet, wide && styles.sheetWide, sheetMotion]}>
        <View style={styles.sheetHead}>
          <Text style={[styles.pinTitle, { flex: 1 }]}>{title}</Text>
          <Pressable style={styles.closePill} onPress={onClose}><Text style={styles.closeText}>Close</Text></Pressable>
        </View>
        {hint ? <Text style={styles.muted}>{hint}</Text> : null}
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.sheetScroll} contentContainerStyle={{ gap: 10 }}>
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
      </Animated.View>
    </View>
  );
}

const lightStyles = {
  screen: { flex: 1, backgroundColor: '#fff', position: 'relative' as const },
  page: { flex: 1, backgroundColor: '#fff', padding: 24, gap: 8 },
  header: { paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#eee', flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4 },
  back: { width: 36, height: 36, borderRadius: 18, alignItems: 'center' as const, justifyContent: 'center' as const },
  backText: { fontSize: 28, lineHeight: 30, color: '#111' },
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
  overlayWide: { justifyContent: 'center' as const, alignItems: 'center' as const, padding: 24 },
  backdrop: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)' },
  backdropTap: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 },
  sheetScroll: { maxHeight: 520 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#eee', alignItems: 'center' as const, justifyContent: 'center' as const },
  avatarText: { fontWeight: '700' as const },
  headerTitle: { flex: 1, fontSize: 16, fontWeight: '700' as const },
  pinCard: { margin: 12, padding: 12, borderWidth: 1, borderColor: '#eee', borderRadius: 16 },
  pinTitle: { fontSize: 16, fontWeight: '700' as const },
  muted: { color: '#525252', marginTop: 2 },
  note: { color: '#737373', marginTop: 4, fontSize: 13 },
  thread: { padding: 16, gap: 10 },
  system: { textAlign: 'center' as const, color: '#737373', fontSize: 13 },
  matchCard: { alignSelf: 'stretch' as const, borderWidth: 1, borderColor: '#eee', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, backgroundColor: '#fff' },
  matchHead: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, marginBottom: 8 },
  matchKicker: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.6, color: '#111' },
  matchTitle: { fontSize: 16, fontWeight: '700' as const, color: '#111', lineHeight: 22 },
  matchBody: { fontSize: 15, color: '#525252', marginTop: 8, lineHeight: 22 },
  matchDots: { flexDirection: 'row' as const, gap: 4, marginTop: 12 },
  matchDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#84CC16' },
  photoNudge: { alignSelf: 'stretch' as const, borderWidth: 1, borderColor: '#D9F99D', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, backgroundColor: '#F7FEE7' },
  photoNudgeText: { fontSize: 15, color: '#3F6212', lineHeight: 22 },
  photoNudgeAction: { fontSize: 15, fontWeight: '700' as const, color: '#3F6212', marginTop: 8 },
  whatsappFallbackWrap: { alignSelf: 'center' as const, minHeight: 44, justifyContent: 'center' as const, paddingHorizontal: 8 },
  whatsappFallback: { color: '#737373', fontSize: 13, textAlign: 'center' as const },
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
  quoteChoice: { minHeight: 72, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12 },
  quotePrimary: { backgroundColor: '#111', shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  quoteSecondary: { backgroundColor: '#fff', borderWidth: 2, borderColor: '#111' },
  quoteIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center' as const, justifyContent: 'center' as const },
  quoteIconOn: { backgroundColor: '#22C55E' },
  quoteIconOff: { backgroundColor: '#DCFCE7' },
  quoteLabel: { flex: 1, color: '#111', fontSize: 16, fontWeight: '700' as const, lineHeight: 21 },
  quoteLabelOn: { color: '#fff' },
  quoteChevron: { color: '#737373', fontSize: 28, lineHeight: 30 },
  writePill: { alignSelf: 'center' as const, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, borderWidth: 1, borderColor: '#E5E5E5', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#fff' },
  writeIcon: { color: '#111', fontSize: 16 },
  writeText: { color: '#111', fontSize: 15, fontWeight: '700' as const, textDecorationLine: 'underline' as const },
  recordCard: { borderWidth: 1, borderColor: '#E5E5E5', borderRadius: 16, padding: 14, gap: 12, backgroundColor: '#fff' },
  recordTop: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10 },
  recordDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#DC2626' },
  wave: { flex: 1, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 3, height: 28 },
  waveBar: { width: 3, borderRadius: 2, backgroundColor: '#22C55E' },
  recordTime: { color: '#111', fontWeight: '700' as const },
  recordStop: { backgroundColor: '#111', borderRadius: 999, minHeight: 48, alignItems: 'center' as const, justifyContent: 'center' as const, flexDirection: 'row' as const, gap: 8 },
  recordSquare: { width: 12, height: 12, backgroundColor: '#fff' },
  recordHint: { textAlign: 'center' as const, color: '#737373', fontSize: 13 },
  closePill: { backgroundColor: '#F3F4F6', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  closeText: { color: '#525252', fontWeight: '600' as const },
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
  sendBusy: { opacity: 0.4 },
  sendText: { color: '#fff', fontSize: 18 },
  block: { marginHorizontal: 12, padding: 10, backgroundColor: '#FEF2F2', borderRadius: 12 },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 10, maxHeight: '92%' as const, zIndex: 2, shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
  sheetWide: { width: 500, maxWidth: '100%' as const, borderRadius: 24, maxHeight: '86%' as const },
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

function roomStyles(theme?: ChatTheme) {
  if (theme !== 'dark') return lightStyles;
  return {
    ...lightStyles,
    screen: { ...lightStyles.screen, backgroundColor: '#0A1628' },
    page: { ...lightStyles.page, backgroundColor: '#0A1628' },
    header: { ...lightStyles.header, borderBottomColor: '#1E3A5F' },
    backText: { ...lightStyles.backText, color: '#fff' },
    job: { ...lightStyles.job, borderBottomColor: '#1E3A5F' },
    expanded: { ...lightStyles.expanded, backgroundColor: '#1E3A5F' },
    next: { ...lightStyles.next, borderTopColor: '#1E3A5F' },
    stepButton: { ...lightStyles.stepButton, borderColor: '#334155' },
    pinTitle: { ...lightStyles.pinTitle, color: '#fff' },
    muted: { ...lightStyles.muted, color: '#CBD5E1' },
    note: { ...lightStyles.note, color: '#94A3B8' },
    system: { ...lightStyles.system, color: '#94A3B8' },
    matchCard: { ...lightStyles.matchCard, backgroundColor: '#1E3A5F', borderColor: '#1E3A5F' },
    matchKicker: { ...lightStyles.matchKicker, color: '#C6F432' },
    matchTitle: { ...lightStyles.matchTitle, color: '#fff' },
    matchBody: { ...lightStyles.matchBody, color: '#CBD5E1' },
    bubble: lightStyles.bubble,
    mine: { ...lightStyles.mine, backgroundColor: '#C6F432' },
    theirs: { ...lightStyles.theirs, backgroundColor: '#1E3A5F' },
    mineText: { ...lightStyles.mineText, color: '#0A1628' },
    theirText: { ...lightStyles.theirText, color: '#fff' },
    mineTime: { ...lightStyles.mineTime, color: '#0A1628' },
    time: { ...lightStyles.time, color: '#94A3B8' },
    receipt: { ...lightStyles.receipt, color: '#94A3B8' },
    body: { ...lightStyles.body, color: '#fff' },
    title: { ...lightStyles.title, color: '#fff' },
    link: { ...lightStyles.link, color: '#C6F432' },
    composer: { ...lightStyles.composer, borderTopColor: '#1E3A5F', backgroundColor: '#0A1628' },
    plus: { ...lightStyles.plus, backgroundColor: '#1E3A5F' },
    plusText: { ...lightStyles.plusText, color: '#fff' },
    input: { ...lightStyles.input, backgroundColor: '#1E3A5F', color: '#fff' },
    send: { ...lightStyles.send, backgroundColor: '#C6F432' },
    sendText: { ...lightStyles.sendText, color: '#0A1628' },
    sheet: { ...lightStyles.sheet, backgroundColor: '#0A1628' },
    field: { ...lightStyles.field, borderColor: '#334155', color: '#fff', backgroundColor: '#1E3A5F' },
    choice: { ...lightStyles.choice, borderColor: '#334155' },
    choiceOn: { backgroundColor: '#C6F432', borderColor: '#C6F432' },
    choiceOnText: { color: '#0A1628', fontWeight: '700' as const },
    action: { ...lightStyles.action, borderColor: '#334155' },
    black: { ...lightStyles.black, backgroundColor: '#C6F432' },
    blackText: { color: '#0A1628', fontWeight: '700' as const },
    closePill: { ...lightStyles.closePill, backgroundColor: '#1E3A5F' },
    closeText: { ...lightStyles.closeText, color: '#CBD5E1' },
    quotePrimary: { ...lightStyles.quotePrimary, backgroundColor: '#C6F432' },
    quoteSecondary: { ...lightStyles.quoteSecondary, backgroundColor: '#0A1628', borderColor: '#C6F432' },
    quoteLabel: { ...lightStyles.quoteLabel, color: '#fff' },
    quoteLabelOn: { color: '#0A1628' },
    writePill: { ...lightStyles.writePill, backgroundColor: '#1E3A5F', borderColor: '#334155' },
    writeIcon: { ...lightStyles.writeIcon, color: '#fff' },
    writeText: { ...lightStyles.writeText, color: '#fff' },
    recordCard: { ...lightStyles.recordCard, backgroundColor: '#1E3A5F', borderColor: '#334155' },
    recordTime: { ...lightStyles.recordTime, color: '#fff' },
    recordStop: { ...lightStyles.recordStop, backgroundColor: '#C6F432' },
    recordSquare: { ...lightStyles.recordSquare, backgroundColor: '#0A1628' },
    headerTitle: { ...lightStyles.headerTitle, color: '#fff' },
    label: { ...lightStyles.label, color: '#CBD5E1' },
    card: { ...lightStyles.card, borderColor: '#1E3A5F', backgroundColor: '#13263F' },
    kicker: { ...lightStyles.kicker, color: '#C6F432' },
    locationCard: { ...lightStyles.locationCard, borderColor: '#1E3A5F', backgroundColor: '#1E3A5F' },
    pinCard: { ...lightStyles.pinCard, borderColor: '#1E3A5F' },
    avatar: { ...lightStyles.avatar, backgroundColor: '#1E3A5F' },
    avatarText: { ...lightStyles.avatarText, color: '#fff' },
  };
}
