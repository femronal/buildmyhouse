import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-upload';

type Stage = { name: string; amount: number; doneWhen: string; duration: string; depositDue?: number };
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
  exclusions?: string | null;
  materialsBy?: string | null;
  aiGenerated?: boolean;
  approvedByMe?: boolean;
  bothApproved?: boolean;
  money?: Money;
};
type Thread = {
  ended?: boolean;
  line?: string;
  id: string;
  title?: string;
  serviceCategory?: string;
  city?: string;
  state?: string;
  status?: string;
  closed?: boolean;
  viewerRole?: 'homeowner' | 'provider' | 'admin';
  providerVerified?: boolean;
  inspectionChoice?: string;
  fundingDeclaredAt?: string | null;
  fundingConfirmedAt?: string | null;
  fundingAmount?: number | null;
  projectId?: string | null;
  payLine?: string;
  monitoringLine?: string;
  messages?: { id: string; mine?: boolean; senderName?: string; content: string; type: string }[];
  agreement?: Agreement | null;
};

const STEPS = ['Chat', 'Inspection', 'Agreement', 'Fund stage 1', 'Job starts'];

function naira(value?: number | null) {
  if (value == null || Number.isNaN(Number(value))) return '';
  return `₦${Math.round(Number(value)).toLocaleString('en-NG')}`;
}

function stepIndex(thread: Thread) {
  if (thread.status === 'project_active') return 4;
  if (thread.status === 'funding_pending' || thread.status === 'verification_pending') return 3;
  if (thread.status === 'awaiting_approval') return 2;
  if (thread.inspectionChoice && thread.inspectionChoice !== 'undecided') return 1;
  return 0;
}

export default function JobChatRoom({ jobId }: { jobId: string }) {
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [blocked, setBlocked] = useState<{ kind: string; message: string } | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [sheet, setSheet] = useState<'agreement' | 'write' | 'fund' | null>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [failedSend, setFailedSend] = useState('');
  const [uploading, setUploading] = useState(false);
  const [scope, setScope] = useState('');
  const [stageName, setStageName] = useState('The agreed work');
  const [stageAmount, setStageAmount] = useState('');
  const [doneWhen, setDoneWhen] = useState('The agreed work is finished.');
  const [inspectionFee, setInspectionFee] = useState('');

  const load = async () => {
    const next = await api.get(`/job-chats/${jobId}`);
    setThread(next);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 40);
  };

  useEffect(() => {
    load().catch((err) => setError(err.message || 'Could not open the job chat.'));
  }, [jobId]);

  useEffect(() => {
    if (!thread?.id || thread.ended) return;
    const timer = setInterval(() => load().catch(() => undefined), 8000);
    return () => clearInterval(timer);
  }, [thread?.id, thread?.ended, jobId]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    setOffline(!window.navigator.onLine);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const send = async (content = draft, type = 'text') => {
    if (!content.trim()) return;
    if (offline) {
      setFailedSend(content);
      return;
    }
    try {
      const body = await api.post(`/job-chats/${jobId}/messages`, { content, type });
      if (body?.code === 'contact_blocked') {
        setBlocked({ kind: body.kind || 'phone', message: body.message });
        return;
      }
      setDraft('');
      setBlocked(null);
      setFailedSend('');
      await load();
    } catch (err) {
      setFailedSend(content);
      setError(err instanceof Error ? err.message : 'Not sent. Tap to try again.');
    }
  };

  const pickPhoto = async () => {
    setUploading(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = await prepareImageForUpload(result.assets[0]);
      const form = new FormData();
      if (Platform.OS === 'web') {
        const file = await fetch(asset.uri).then((response) => response.blob());
        form.append('file', file, 'job-photo.jpg');
      } else {
        form.append('file', { uri: asset.uri, name: 'job-photo.jpg', type: 'image/jpeg' } as never);
      }
      const uploaded = await api.post('/upload/image', form);
      await send(uploaded.url, 'image');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This photo is too big to send. Try a smaller one.');
    } finally {
      setUploading(false);
    }
  };

  if (error && !thread) {
    return <View style={styles.page}><Text style={styles.title}>Could not open this job chat</Text><Text style={styles.body}>{error}</Text></View>;
  }
  if (!thread) return <View style={styles.page}><Text style={styles.body}>Opening your job chat...</Text></View>;
  if (thread.ended) {
    return <View style={styles.page}><Text style={styles.title}>This job chat is no longer yours</Text><Text style={styles.body}>{thread.line}</Text></View>;
  }

  const agreement = thread.agreement;
  const feeTotal = (agreement?.money?.monitoringFee || 0) + (agreement?.money?.coordinationFee || 0);
  const showFund = thread.viewerRole !== 'provider' && agreement?.bothApproved && thread.providerVerified && !thread.fundingConfirmedAt;
  const currentStep = stepIndex(thread);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{thread.title}</Text>
        <Text style={styles.headerMeta}>{thread.city}, {thread.state}</Text>
        <View style={styles.rail}>
          {STEPS.map((label, index) => <Text key={label} style={[styles.step, index <= currentStep && styles.stepOn]}>{label}</Text>)}
        </View>
      </View>
      {offline ? <Text style={styles.banner}>No connection. Messages will send when you're back online.</Text> : null}
      {thread.closed ? <Text style={styles.banner}>This job chat is closed. Message BuildMyHouse if you need anything.</Text> : null}
      <ScrollView ref={scrollRef} contentContainerStyle={styles.thread}>
        <Text style={styles.system}>{thread.monitoringLine}</Text>
        {thread.status === 'finding_replacement' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Finding another {thread.serviceCategory} near {thread.city}</Text>
            <Text style={styles.body}>Your previous artisan is unavailable. We're connecting you with another suitable artisan. You can check back shortly.</Text>
          </View>
        ) : null}
        {thread.messages?.map((message) => {
          if (message.type === 'system' || message.type === 'card') return <Text key={message.id} style={styles.system}>{message.content}</Text>;
          if (message.type === 'image') {
            return <View key={message.id} style={message.mine ? styles.mine : styles.theirs}><Image source={{ uri: message.content }} style={styles.photo} /></View>;
          }
          return (
            <View key={message.id} style={message.mine ? styles.mine : styles.theirs}>
              {!message.mine ? <Text style={styles.who}>{message.senderName || 'Message'}</Text> : null}
              <Text style={message.mine ? styles.mineText : styles.theirText}>{message.content}</Text>
            </View>
          );
        })}
        {questions.map((question) => <Text key={question} style={styles.system}>{question}</Text>)}
        {agreement?.bothApproved && !thread.providerVerified ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Almost there</Text>
            <Text style={styles.body}>{thread.viewerRole === 'provider' ? 'The agreement is approved. The job starts after BuildMyHouse checks your ID and papers, and the homeowner funds stage 1.' : 'Your agreement is approved. Before work can start, BuildMyHouse is checking ID and papers. Nothing has been paid.'}</Text>
          </View>
        ) : null}
        {agreement && agreement.status !== 'invalidated' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Agreement draft is ready</Text>
            <Text style={styles.body}>Version {agreement.version} · {agreement.status.split('_').join(' ')}</Text>
            <Pressable onPress={() => setSheet('agreement')}><Text style={styles.link}>Review agreement</Text></Pressable>
          </View>
        ) : null}
        {failedSend ? <Pressable onPress={() => send(failedSend)}><Text style={styles.error}>Not sent. Tap to try again.</Text></Pressable> : null}
      </ScrollView>
      {!thread.closed ? (
        <View style={styles.composerWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actions}>
            {thread.viewerRole === 'provider' ? <Pressable style={styles.chip} onPress={() => setSheet('write')}><Text>Prepare agreement</Text></Pressable> : null}
            <Pressable style={styles.chip} onPress={async () => {
              setBusy(true);
              try {
                const body = await api.post(`/job-chats/${jobId}/agreements/generate`, {});
                setQuestions(body.questions || []);
                if (!body.questions?.length) setSheet('agreement');
                await load();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'We could not write it this time.');
              } finally {
                setBusy(false);
              }
            }}><Text>{busy ? 'Writing...' : 'Create agreement'}</Text></Pressable>
            <Pressable style={styles.chip} onPress={async () => { await api.post(`/job-chats/${jobId}/inspection`, { choice: 'skipped' }); await load(); }}><Text>No separate visit</Text></Pressable>
            <Pressable style={styles.chip} onPress={async () => { await api.post(`/job-chats/${jobId}/inspection`, { choice: 'required', fee: Number(inspectionFee) || null }); await load(); }}><Text>Inspection first</Text></Pressable>
            {showFund ? <Pressable style={styles.chip} onPress={() => setSheet('fund')}><Text>Fund stage 1</Text></Pressable> : null}
            {thread.viewerRole === 'provider' ? (
              <Pressable style={styles.chip} onPress={async () => {
                await api.post(`/job-chats/${jobId}/decline`, { reason: 'cant_take' });
                setThread({ ...thread, ended: true, line: 'You left this job. Thanks for letting us know.' });
              }}><Text>Can't take this job</Text></Pressable>
            ) : null}
            {thread.projectId ? <Pressable style={styles.chip} onPress={() => router.push(`/dashboard?projectId=${thread.projectId}` as never)}><Text>Open project</Text></Pressable> : null}
          </ScrollView>
          {thread.inspectionChoice === 'required' ? (
            <TextInput value={inspectionFee} onChangeText={setInspectionFee} placeholder="Inspection fee in naira, set by the artisan" keyboardType="number-pad" placeholderTextColor="#737373" style={styles.input} />
          ) : null}
          <View style={styles.composer}>
            <Pressable onPress={pickPhoto} style={styles.photoButton}><Text>{uploading ? '...' : 'Photo'}</Text></Pressable>
            <TextInput value={draft} onChangeText={(value) => { setDraft(value); setBlocked(null); }} placeholder="Write a message" placeholderTextColor="#737373" style={styles.composerInput} />
            <Pressable onPress={() => send()} style={styles.send}><Text style={styles.primaryText}>Send</Text></Pressable>
          </View>
        </View>
      ) : null}
      {blocked ? (
        <View style={styles.sheet}>
          <Text style={styles.cardTitle}>{blocked.kind === 'email' ? 'This looks like an email' : blocked.kind === 'phone' ? 'This looks like a phone number' : 'This looks like a way to contact each other'}</Text>
          <Text style={styles.body}>{blocked.message}</Text>
          <Pressable style={styles.primary} onPress={() => setBlocked(null)}><Text style={styles.primaryText}>Edit message</Text></Pressable>
        </View>
      ) : null}
      {sheet === 'agreement' && agreement ? (
        <View style={styles.sheet}>
          <Text style={styles.cardTitle}>{agreement.title || 'Agreement draft'}</Text>
          <Text style={styles.note}>{agreement.aiGenerated ? 'We wrote this from your chat. Check each part. Nothing is final until you both approve.' : 'Check each part. Nothing is final until you both approve.'}</Text>
          <Text style={styles.body}>{agreement.scope}</Text>
          {agreement.exclusions ? <Text style={styles.body}>Not included: {agreement.exclusions}</Text> : null}
          {agreement.materialsBy ? <Text style={styles.body}>Materials: {agreement.materialsBy}</Text> : null}
          {agreement.money?.stages?.map((stage) => <Text key={`${stage.name}-${stage.amount}`} style={styles.body}>{stage.name} · {naira(stage.amount)} · Done when: {stage.doneWhen}</Text>)}
          {thread.viewerRole === 'provider' ? <Text style={styles.pay}>{agreement.money?.line || thread.payLine}</Text> : (
            <>
              <Text style={styles.body}>Job price {naira(agreement.money?.contractorAmount)}</Text>
              <Text style={styles.body}>BuildMyHouse fee (10%) {naira(feeTotal)}</Text>
              <Text style={styles.body}>Contingency (20%) {naira(agreement.money?.contingencyFee)}</Text>
              <Text style={styles.body}>Total {naira(agreement.money?.totalPayable)}</Text>
              <Text style={styles.body}>You fund first {naira(agreement.money?.firstStageDue)}</Text>
              <Text style={styles.pay}>{thread.payLine}</Text>
            </>
          )}
          <Text style={styles.note}>{agreement.approvedByMe ? 'You approved this version.' : 'You have not approved this version.'} {agreement.bothApproved ? 'You both approved it.' : 'Both of you still need to approve the same version.'}</Text>
          {!agreement.approvedByMe && agreement.status === 'proposed' ? (
            <Pressable style={styles.primary} onPress={async () => { await api.post(`/job-chats/${jobId}/agreements/${agreement.id}/approve`, {}); setSheet(null); await load(); }}><Text style={styles.primaryText}>Approve agreement</Text></Pressable>
          ) : null}
          <Pressable style={styles.quiet} onPress={() => setSheet(null)}><Text style={styles.quietText}>Back to chat</Text></Pressable>
        </View>
      ) : null}
      {sheet === 'write' ? (
        <View style={styles.sheet}>
          <Text style={styles.cardTitle}>Prepare agreement</Text>
          <Text style={styles.note}>You get the stage amounts you set. BuildMyHouse adds its fee on the homeowner's bill.</Text>
          <TextInput value={scope} onChangeText={setScope} placeholder="Work to be done" placeholderTextColor="#737373" style={styles.input} />
          <TextInput value={stageName} onChangeText={setStageName} placeholder="Stage name" placeholderTextColor="#737373" style={styles.input} />
          <TextInput value={doneWhen} onChangeText={setDoneWhen} placeholder="Done when" placeholderTextColor="#737373" style={styles.input} />
          <TextInput value={stageAmount} onChangeText={setStageAmount} placeholder="Amount in naira" keyboardType="number-pad" placeholderTextColor="#737373" style={styles.input} />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable style={styles.primary} onPress={async () => {
            const amount = Number(String(stageAmount).replace(/,/g, ''));
            const fee = Number(String(inspectionFee).replace(/,/g, ''));
            const stages = thread.inspectionChoice === 'required'
              ? [{ name: 'Inspection', doneWhen: 'The visit is done and the findings are written down.', amount: fee, duration: '1 visit' }]
              : [];
            stages.push({ name: stageName || 'The agreed work', doneWhen, amount, duration: 'As agreed' });
            try {
              await api.post(`/job-chats/${jobId}/agreements`, { title: thread.title, scope, stages, inspectionChoice: thread.inspectionChoice || 'skipped', inspectionFee: fee || null, contractorAmount: 0 });
              setSheet('agreement');
              await load();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Add the missing price to continue.');
            }
          }}><Text style={styles.primaryText}>Send agreement</Text></Pressable>
          <Pressable style={styles.quiet} onPress={() => setSheet(null)}><Text style={styles.quietText}>Back</Text></Pressable>
        </View>
      ) : null}
      {sheet === 'fund' && agreement?.money ? (
        <View style={styles.sheet}>
          <Text style={styles.cardTitle}>Fund stage 1</Text>
          <Text style={styles.headerTitle}>{naira(agreement.money.firstStageDue)}</Text>
          <Text style={styles.pay}>{thread.payLine}</Text>
          <Text style={styles.body}>Tell BuildMyHouse after you send this amount. The job starts once it is confirmed and the artisan is verified.</Text>
          {thread.fundingDeclaredAt ? <Text style={styles.note}>You told us you sent {naira(thread.fundingAmount)}. We are checking it.</Text> : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable style={styles.primary} onPress={async () => {
            const body = await api.post(`/job-chats/${jobId}/funding/declare`, { amount: agreement.money?.firstStageDue });
            if (body.duplicate) setError(`You already told us you sent ${naira(agreement.money?.firstStageDue)}. We are checking it.`);
            setSheet(null);
            await load();
          }}><Text style={styles.primaryText}>I've sent it</Text></Pressable>
          <Pressable style={styles.quiet} onPress={() => setSheet(null)}><Text style={styles.quietText}>Back</Text></Pressable>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: '#fff' },
  page: { flex: 1, backgroundColor: '#fff', padding: 24, gap: 12, justifyContent: 'center' as const },
  header: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: '#eee' },
  headerTitle: { fontSize: 20, fontWeight: '700' as const, color: '#111' },
  headerMeta: { color: '#737373', marginTop: 2 },
  rail: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginTop: 10 },
  step: { fontSize: 12, color: '#737373' },
  stepOn: { color: '#16A34A', fontWeight: '700' as const },
  thread: { padding: 16, gap: 10 },
  title: { fontSize: 28, fontWeight: '700' as const, color: '#111' },
  body: { fontSize: 16, lineHeight: 22, color: '#111' },
  pay: { fontSize: 16, lineHeight: 22, color: '#111' },
  note: { color: '#737373', lineHeight: 20 },
  error: { color: '#DC2626' },
  link: { color: '#16A34A', fontWeight: '600' as const, paddingVertical: 8 },
  system: { textAlign: 'center' as const, color: '#737373', paddingVertical: 6 },
  mine: { alignSelf: 'flex-end' as const, backgroundColor: '#111', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, maxWidth: '80%' as const },
  theirs: { alignSelf: 'flex-start' as const, backgroundColor: '#f3f4f6', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, maxWidth: '80%' as const },
  mineText: { color: '#fff', fontSize: 16 },
  theirText: { color: '#111', fontSize: 16 },
  who: { color: '#737373', fontSize: 12, marginBottom: 4 },
  photo: { width: 180, height: 140, borderRadius: 12 },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 16, padding: 14, gap: 6, backgroundColor: '#fff' },
  cardTitle: { fontSize: 18, fontWeight: '700' as const },
  banner: { backgroundColor: '#FFFBEB', color: '#B45309', padding: 10, textAlign: 'center' as const },
  composerWrap: { borderTopWidth: 1, borderTopColor: '#eee', padding: 10, gap: 8 },
  actions: { gap: 8, paddingBottom: 4 },
  chip: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44, justifyContent: 'center' as const },
  composer: { flexDirection: 'row' as const, gap: 8, alignItems: 'center' as const },
  composerInput: { flex: 1, borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, paddingHorizontal: 12, minHeight: 44 },
  photoButton: { minWidth: 44, minHeight: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  send: { backgroundColor: '#22C55E', borderRadius: 12, minHeight: 44, paddingHorizontal: 14, alignItems: 'center' as const, justifyContent: 'center' as const },
  primary: { backgroundColor: '#22C55E', borderRadius: 12, minHeight: 48, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: 16 },
  primaryText: { color: '#111', fontWeight: '700' as const, textAlign: 'center' as const },
  quiet: { minHeight: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  quietText: { textAlign: 'center' as const, color: '#111' },
  input: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, paddingHorizontal: 12, minHeight: 48 },
  sheet: { position: 'absolute' as const, left: 0, right: 0, bottom: 0, maxHeight: '88%' as const, backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, gap: 10, borderWidth: 1, borderColor: '#e5e7eb' },
};
