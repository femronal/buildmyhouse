import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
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

export default function JobChatsScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    getAuthToken().then(async (token) => {
      if (!token) {
        setSignedOut(true);
        setRows([]);
        return;
      }
      try {
        const rows = await api.get('/job-chats/mine') as Row[];
        setRows(rows.filter((row) => row.role !== 'provider'));
      } catch {
        setRows([]);
      }
    });
  }, []);

  return (
    <ScrollView contentContainerStyle={{ padding: 24, gap: 12, backgroundColor: '#fff', flexGrow: 1 }}>
      <Pressable onPress={() => leaveScreen(router, '/(tabs)/home')}><Text style={{ color: '#16A34A' }}>Back</Text></Pressable>
      <Text style={{ fontSize: 28, fontWeight: '700' }}>Job chats</Text>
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
