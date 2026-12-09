import { Image } from 'expo-image';
import { Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import LogoMark from '@/assets/images/logo-text-black.svg';

type Preview = {
  title: string;
  serviceCategory: string;
  city: string;
  state: string;
  verified: boolean;
  line: string;
};

const EXAMPLE_REVIEW = {
  quote: 'He explained the fault and the price before he touched anything.',
  name: 'Ada O., Lekki',
};

function tradeName(category: string) {
  const value = category.trim().toLowerCase();
  if (!value || value === 'general') return 'artisan';
  return value;
}

function heroHeight(width: number) {
  if (width >= 768) return 340;
  if (width <= 360) return 110;
  if (width >= 390) return 176;
  return Math.round(110 + ((176 - 110) * (width - 360)) / 30);
}

function Mark({ glyph, tone }: { glyph: string; tone: 'green' | 'amber' }) {
  const green = tone === 'green';
  return (
    <View style={[styles.mark, { backgroundColor: green ? '#DCFCE7' : '#FEF3C7' }]}>
      {glyph === 'clock' ? <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: '#A16207' }} /> : <Text style={{ color: green ? '#16A34A' : '#A16207', fontSize: 14, fontWeight: '700' }}>{glyph}</Text>}
    </View>
  );
}

export default function HomeownerJobEntry({
  preview,
  name,
  email,
  busy,
  error,
  onName,
  onEmail,
  onSubmit,
}: {
  preview: Preview;
  name: string;
  email: string;
  busy: boolean;
  error: string;
  onName: (value: string) => void;
  onEmail: (value: string) => void;
  onSubmit: () => void;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const trade = tradeName(preview.serviceCategory);
  const area = [preview.city, preview.state].filter(Boolean).join(', ');
  const pad = wide ? 40 : width <= 360 ? 16 : 20;

  const story = (
    <View style={{ gap: wide ? 14 : 8 }}>
      <Text style={[styles.title, wide ? { fontSize: 44, lineHeight: 48 } : width <= 360 ? { fontSize: 26, lineHeight: 30 } : null]}>
        Your {trade} is ready to chat
      </Text>
      <Text style={styles.sub}>
        You are about to speak with a qualified {trade}. Talk first. You only pay when you agree on a price.
      </Text>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>YOUR JOB</Text>
        <Text style={styles.cardTitle}>{preview.title}</Text>
        {area ? <Text style={styles.muted}>{area}</Text> : null}
        <View style={styles.review}>
          <View style={styles.reviewTop}>
            <Text style={styles.stars}>★★★★★</Text>
            <Text style={styles.example}>EXAMPLE</Text>
          </View>
          <Text style={styles.quote}>"{EXAMPLE_REVIEW.quote}"</Text>
          <Text style={styles.reviewName}>{EXAMPLE_REVIEW.name}</Text>
        </View>
      </View>
      <TextInput value={name} onChangeText={onName} placeholder="Your name" placeholderTextColor="#737373" style={styles.input} />
      <TextInput value={email} onChangeText={onEmail} placeholder="Email" autoCapitalize="none" keyboardType="email-address" placeholderTextColor="#737373" style={styles.input} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={styles.primary} onPress={onSubmit} disabled={busy}>
        <Text style={styles.primaryText}>{busy ? 'Sending...' : 'Open job chat'}</Text>
      </Pressable>
      <Text style={styles.helper}>We email you a 6-digit code. No password.</Text>
      <View style={styles.idRow}>
        <Mark glyph={preview.verified ? '✓' : 'clock'} tone={preview.verified ? 'green' : 'amber'} />
        <Text style={[styles.idText, { color: preview.verified ? '#16A34A' : '#525252' }]}>
          {preview.verified ? 'ID and papers checked by BuildMyHouse' : 'Verification in progress. Checked before any paid work starts.'}
        </Text>
      </View>
    </View>
  );

  const reassurances = (
    <View style={{ gap: 16 }}>
      <Reassure glyph="❝" title="Talk first, pay later" body="You only pay when you agree on a price." />
      <Reassure glyph="✓" title="You approve every stage" body={preview.line} />
      <Reassure glyph="◉" title="BuildMyHouse is in the loop" body="BuildMyHouse can read this chat to help if anything goes wrong." />
    </View>
  );

  return (
    <ScrollView style={styles.page} contentContainerStyle={{ padding: pad, paddingBottom: 28, gap: wide ? 28 : 12 }} keyboardShouldPersistTaps="handled">
      <View style={[styles.top, { maxWidth: 1080, alignSelf: 'center', width: '100%' }]}>
        <LogoMark width={118} height={15} />
        <View style={styles.pill}>
          <View style={styles.dot} />
          <Text style={styles.pillText}>buildmyhouse.app</Text>
        </View>
      </View>
      <View style={[styles.columns, wide && styles.columnsWide, { maxWidth: 1080, alignSelf: 'center', width: '100%' }]}>
        <View style={{ flex: 1, gap: wide ? 14 : 8 }}>
          {wide ? null : <Hero height={heroHeight(width)} />}
          {story}
          {wide ? null : reassurances}
        </View>
        {wide ? (
          <View style={{ flex: 1, gap: 28 }}>
            <Hero height={heroHeight(width)} />
            {reassurances}
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Hero({ height }: { height: number }) {
  return (
    <Image
      source={require('@/assets/job-chat/homeowner-hero.jpg')}
      style={{ width: '100%', height, borderRadius: 16 }}
      contentFit="cover"
      contentPosition="top"
    />
  );
}

function Reassure({ glyph, title, body }: { glyph: string; title: string; body: string }) {
  return (
    <View style={styles.reassure}>
      <Mark glyph={glyph} tone="green" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.reassureTitle}>{title}</Text>
        <Text style={styles.reassureBody}>{body}</Text>
      </View>
    </View>
  );
}

const styles = {
  page: { flex: 1, backgroundColor: '#fff' },
  top: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, gap: 8 },
  pill: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, backgroundColor: '#F4F4F5', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E' },
  pillText: { color: '#111', fontSize: 12, fontWeight: '600' as const },
  columns: { gap: 12 },
  columnsWide: { flexDirection: 'row' as const, alignItems: 'flex-start' as const, gap: 40 },
  title: { fontSize: 32, lineHeight: 36, fontWeight: '700' as const, color: '#111', letterSpacing: -0.6 },
  sub: { fontSize: 15, lineHeight: 21, color: '#525252' },
  card: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 16, padding: 14, gap: 2 },
  cardLabel: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.6, color: '#737373' },
  cardTitle: { fontSize: 18, fontWeight: '700' as const, color: '#111' },
  muted: { color: '#525252', fontSize: 14 },
  review: { borderTopWidth: 1, borderTopColor: '#E5E7EB', marginTop: 10, paddingTop: 10, gap: 4 },
  reviewTop: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const },
  stars: { color: '#16A34A', letterSpacing: 1, fontSize: 14 },
  example: { color: '#A8A29E', fontSize: 10, fontWeight: '700' as const, letterSpacing: 0.6, borderWidth: 1, borderColor: '#E7E5E4', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  quote: { color: '#292524', fontSize: 14, lineHeight: 20 },
  reviewName: { color: '#737373', fontSize: 13 },
  input: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontSize: 16, color: '#111' },
  error: { color: '#DC2626' },
  primary: { backgroundColor: '#111', borderRadius: 999, minHeight: 52, alignItems: 'center' as const, justifyContent: 'center' as const },
  primaryText: { color: '#fff', fontWeight: '700' as const, fontSize: 16 },
  helper: { textAlign: 'center' as const, color: '#737373', fontSize: 13 },
  idRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  idText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600' as const },
  mark: { width: 28, height: 28, borderRadius: 14, alignItems: 'center' as const, justifyContent: 'center' as const },
  reassure: { flexDirection: 'row' as const, gap: 10, alignItems: 'flex-start' as const },
  reassureTitle: { fontSize: 15, fontWeight: '700' as const, color: '#111' },
  reassureBody: { fontSize: 14, lineHeight: 20, color: '#525252' },
};
