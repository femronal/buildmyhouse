import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { getAuthToken } from '@/lib/auth';
import { leaveScreen } from '@/lib/leave-screen';

type Row = { id: string; title: string; city: string; status: string; role: string };

const LABEL: Record<string, string> = {
  awaiting_participant: 'Waiting to start',
  negotiating: 'In chat',
  finding_replacement: 'Finding an artisan',
  awaiting_approval: 'Agreement ready',
  verification_pending: 'Checking ID and papers',
  funding_pending: 'Funding stage 1',
  project_active: 'Job started',
  closed: 'Closed',
  ended: 'Closed',
};

const AVAILABILITY = [
  ['available', 'Available'],
  ['available_today', 'Available today'],
  ['by_appointment', 'By appointment'],
  ['busy', 'Busy'],
  ['unavailable', 'Unavailable'],
] as const;

export default function JobChatsScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [saved, setSaved] = useState('unknown');
  const [picked, setPicked] = useState('unknown');
  const [availabilityError, setAvailabilityError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getAuthToken().then(async (token) => {
      if (!token) {
        setSignedOut(true);
        setRows([]);
        return;
      }
      try {
        const rows = await api.get('/job-chats/mine') as Row[];
        setRows(rows.filter((row) => row.role === 'provider'));
      } catch {
        setRows([]);
      }
      try {
        const body = await api.get('/job-chats/availability') as { availability?: string };
        const status = body.availability || 'unknown';
        setSaved(status);
        setPicked(status);
      } catch {
        setAvailabilityError('');
      }
    });
  }, []);

  return (
    <ScrollView contentContainerStyle={{ padding: 24, gap: 12, backgroundColor: '#fff', flexGrow: 1 }}>
      <Pressable onPress={() => leaveScreen(router, '/contractor/gc-dashboard')}><Text style={{ color: '#16A34A' }}>Back</Text></Pressable>
      <Text style={{ fontSize: 28, fontWeight: '700' }}>Job chats</Text>
      {!signedOut ? (
        <View style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 16, padding: 14, gap: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: '700' }}>Your availability</Text>
          <Text style={{ color: '#737373' }}>Let BuildMyHouse know when you can take jobs.</Text>
          {AVAILABILITY.map(([value, label]) => (
            <Pressable key={value} onPress={() => setPicked(value)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: '#111', backgroundColor: picked === value ? '#111' : '#fff' }} />
              <Text>{label}</Text>
              {saved === value ? <Text style={{ color: '#16A34A', fontSize: 12 }}>Saved</Text> : null}
            </Pressable>
          ))}
          {availabilityError ? <Text style={{ color: '#a32d2d' }}>{availabilityError}</Text> : null}
          <Pressable
            disabled={saving || picked === saved}
            onPress={async () => {
              setSaving(true);
              setAvailabilityError('');
              try {
                const body = await api.post('/job-chats/availability', { status: picked }) as { availability?: string };
                const status = body.availability || picked;
                setSaved(status);
                setPicked(status);
              } catch (err) {
                setAvailabilityError(err instanceof Error ? err.message : 'Availability was not saved.');
              } finally {
                setSaving(false);
              }
            }}
            style={{ backgroundColor: picked === saved ? '#e5e7eb' : '#111', borderRadius: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: picked === saved ? '#737373' : '#fff', fontWeight: '700' }}>{saving ? 'Saving...' : 'Save availability'}</Text>
          </Pressable>
        </View>
      ) : null}
      {signedOut ? <Text style={{ color: '#737373' }}>Open the link from your email to enter a job chat.</Text> : null}
      {rows === null ? <Text>Loading...</Text> : null}
      {rows?.map((row) => (
        <Pressable key={row.id} onPress={() => router.push(`/job-chats/${row.id}` as never)} style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 16, padding: 14, gap: 4 }}>
          <Text style={{ fontSize: 18, fontWeight: '700' }}>{row.title}</Text>
          <Text style={{ color: '#737373' }}>{row.city}</Text>
          <Text>{LABEL[row.status] || row.status}</Text>
        </Pressable>
      ))}
      {rows && rows.length === 0 && !signedOut ? <Text style={{ color: '#737373' }}>You have no job chats yet.</Text> : null}
    </ScrollView>
  );
}
