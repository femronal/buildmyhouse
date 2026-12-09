import { Image } from 'expo-image';
import { Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import LogoMark from '@/assets/images/logo-text-white.svg';

type Preview = {
  title: string;
  city: string;
  state: string;
  verified: boolean;
  line: string;
};

function heroHeight(width: number) {
  if (width >= 768) return 280;
  if (width <= 360) return 168;
  return 200;
}

function Mark({ glyph, tone }: { glyph: string; tone: 'green' | 'amber' }) {
  const green = tone === 'green';
  return (
    <View style={[styles.mark, { backgroundColor: green ? '#DCFCE7' : '#FEF3C7' }]}>
      {glyph === 'clock' ? <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: '#A16207' }} /> : <Text style={{ color: green ? '#16A34A' : '#A16207', fontSize: 14, fontWeight: '700' }}>{glyph}</Text>}
    </View>
  );
}

export default function ArtisanJobEntry({
  preview,
  name,
  email,
  busy,
  error,
  onName,
  onEmail,
  onSubmit,
  onDecline,
}: {
  preview: Preview;
  name: string;
  email: string;
  busy: boolean;
  error: string;
  onName: (value: string) => void;
  onEmail: (value: string) => void;
  onSubmit: () => void;
  onDecline: () => void;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const area = [preview.city, preview.state].filter(Boolean).join(', ');
  const pad = wide ? 40 : width <= 360 ? 16 : 20;

  const job = (
    <View style={{ gap: 4 }}>
      <Text style={styles.cardLabel}>THE JOB</Text>
      <Text style={styles.cardTitle}>{preview.title}</Text>
      {area ? <Text style={styles.muted}>{area}</Text> : null}
      <View style={styles.verify}>
        <Mark glyph={preview.verified ? '✓' : 'clock'} tone={preview.verified ? 'green' : 'amber'} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.verifyTitle}>Your verification</Text>
          <Text style={styles.muted}>
            {preview.verified ? 'ID and papers checked by BuildMyHouse' : 'Not complete yet. We finish it before any paid work starts.'}
          </Text>
        </View>
      </View>
    </View>
  );

  const fields = (
    <View style={{ gap: 10 }}>
      <TextInput value={name} onChangeText={onName} placeholder="Your name" placeholderTextColor="#737373" style={styles.input} />
      <TextInput value={email} onChangeText={onEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" placeholderTextColor="#737373" style={styles.input} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={styles.primary} onPress={onSubmit} disabled={busy}>
        <Text style={styles.primaryText}>{busy ? 'Sending...' : 'Open job chat'}</Text>
      </Pressable>
      <Pressable style={styles.quiet} onPress={onDecline} disabled={busy}>
        <Text style={styles.quietText}>Not this time</Text>
      </Pressable>
      <Text style={styles.helper}>We email you a 6-digit code. No password.</Text>
    </View>
  );

  const reassurances = (
    <View style={{ gap: 16 }}>
      <Reassure glyph="▭" title="Jobs come to your phone" body="Open the chat, talk, and send your quote." light={wide} />
      <Reassure glyph="✓" title="You don't chase anyone" body={preview.line} light={wide} />
      <Reassure glyph="↗" title="Good work brings more work" body="Finish well here and your name goes forward for the next job." light={wide} />
    </View>
  );

  const intro = (
    <View style={{ gap: 8 }}>
      <Text style={styles.eyebrow}>NEW JOB FOR YOU</Text>
      <Text style={[styles.title, wide ? { fontSize: 48, lineHeight: 52 } : null]}>More jobs await you</Text>
      <Text style={[styles.sub, wide && { color: '#D4D4D4' }]}>Start with this one. Good work here opens the door to the next.</Text>
    </View>
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={{ paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
      {wide ? (
        <View style={{ backgroundColor: '#111', padding: pad, gap: 28 }}>
          <View style={[styles.top, { maxWidth: 1100, alignSelf: 'center', width: '100%' }]}>
            <LogoMark width={132} height={16} />
            <View style={styles.pillDark}>
              <View style={styles.dot} />
              <Text style={styles.pillTextLight}>gc.buildmyhouse.app</Text>
            </View>
          </View>
          <View style={[styles.columns, { maxWidth: 1100, alignSelf: 'center', width: '100%' }]}>
            <View style={{ flex: 1, gap: 28 }}>
              {intro}
              {reassurances}
            </View>
            <View style={{ flex: 1, gap: 16 }}>
              <Hero height={heroHeight(width)} />
              <View style={styles.formCard}>
                {job}
                {fields}
              </View>
            </View>
          </View>
          <Text style={styles.noteLight}>BuildMyHouse can read this chat to help if anything goes wrong.</Text>
        </View>
      ) : (
        <View>
          <View style={[styles.header, { padding: pad }]}>
            <View style={styles.top}>
              <LogoMark width={118} height={15} />
              <View style={styles.pillDark}>
                <View style={styles.dot} />
                <Text style={styles.pillTextLight}>gc.buildmyhouse.app</Text>
              </View>
            </View>
            {intro}
            <Hero height={heroHeight(width)} />
          </View>
          <View style={{ padding: pad, gap: 16, backgroundColor: '#fff' }}>
            <View style={styles.jobCard}>{job}</View>
            {fields}
            {reassurances}
            <Text style={styles.note}>BuildMyHouse can read this chat to help if anything goes wrong.</Text>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

function Hero({ height }: { height: number }) {
  return (
    <Image
      source={require('@/assets/job-chat/artisan-hero.jpg')}
      style={{ width: '100%', height, borderRadius: 16, backgroundColor: '#F5F0E8' }}
      contentFit="cover"
      contentPosition="top"
    />
  );
}

function Reassure({ glyph, title, body, light }: { glyph: string; title: string; body: string; light?: boolean }) {
  return (
    <View style={styles.reassure}>
      <Mark glyph={glyph} tone="green" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.reassureTitle, light && { color: '#fff' }]}>{title}</Text>
        <Text style={[styles.reassureBody, light && { color: '#D4D4D4' }]}>{body}</Text>
      </View>
    </View>
  );
}

const styles = {
  page: { flex: 1, backgroundColor: '#fff' },
  header: { backgroundColor: '#111', borderBottomLeftRadius: 28, borderBottomRightRadius: 28, gap: 12 },
  top: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, gap: 8 },
  pillDark: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, backgroundColor: '#262626', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E' },
  pillTextLight: { color: '#fff', fontSize: 12, fontWeight: '600' as const },
  columns: { flexDirection: 'row' as const, alignItems: 'flex-start' as const, gap: 36 },
  eyebrow: { color: '#22C55E', fontSize: 12, fontWeight: '700' as const, letterSpacing: 0.6 },
  title: { color: '#fff', fontSize: 32, lineHeight: 36, fontWeight: '700' as const, letterSpacing: -0.6 },
  sub: { color: '#E5E5E5', fontSize: 15, lineHeight: 21 },
  jobCard: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 16, padding: 14 },
  formCard: { backgroundColor: '#fff', borderRadius: 24, padding: 20, gap: 16 },
  cardLabel: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.6, color: '#737373' },
  cardTitle: { fontSize: 18, fontWeight: '700' as const, color: '#111' },
  muted: { color: '#525252', fontSize: 14, lineHeight: 20 },
  verify: { flexDirection: 'row' as const, gap: 10, alignItems: 'flex-start' as const, marginTop: 8 },
  verifyTitle: { fontSize: 15, fontWeight: '700' as const, color: '#111' },
  input: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontSize: 16, color: '#111', backgroundColor: '#fff' },
  error: { color: '#DC2626' },
  primary: { backgroundColor: '#22C55E', borderRadius: 999, minHeight: 52, alignItems: 'center' as const, justifyContent: 'center' as const },
  primaryText: { color: '#fff', fontWeight: '700' as const, fontSize: 16 },
  quiet: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 999, minHeight: 52, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: '#fff' },
  quietText: { color: '#111', fontWeight: '700' as const, fontSize: 16 },
  helper: { textAlign: 'center' as const, color: '#737373', fontSize: 13 },
  mark: { width: 28, height: 28, borderRadius: 14, alignItems: 'center' as const, justifyContent: 'center' as const },
  reassure: { flexDirection: 'row' as const, gap: 10, alignItems: 'flex-start' as const },
  reassureTitle: { fontSize: 15, fontWeight: '700' as const, color: '#111' },
  reassureBody: { fontSize: 14, lineHeight: 20, color: '#525252' },
  note: { color: '#737373', fontSize: 13, lineHeight: 18, textAlign: 'center' as const },
  noteLight: { color: '#A3A3A3', fontSize: 13, lineHeight: 18, textAlign: 'center' as const },
};
