import { useLocalSearchParams, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { storeAuthToken } from '@/lib/auth';
import { jobInviteDeviceSecret } from '@/lib/job-invite-device';
import { VerificationCodeStep } from '@buildmyhouse/shared-ui';
import {
  openReminderLink,
  reminderPreview,
  reminderVerificationOptions,
  reminderVerificationStatus,
  reopenReminderLink,
  sendReminderVerification,
  verifyReminderLink,
} from '@/lib/reminder-link';

type ChatChoice = { path: string; conversationId?: string };

export default function ReminderLinkScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string }>();
  const token = String(params.token || '');
  const [error, setError] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [deviceSecret, setDeviceSecret] = useState('');
  const [chats, setChats] = useState<ChatChoice[] | null>(null);
  const [line, setLine] = useState('Enter the code we send you to open this chat.');

  const finish = (body: { path?: string; chats?: ChatChoice[]; token?: string }) => {
    if (body.token) void storeAuthToken(body.token);
    const list = body.chats || [];
    if (list.length > 1) {
      setChats(list);
      setNeedCode(false);
      return;
    }
    const path = body.path || list[0]?.path;
    if (path) router.replace(path as never);
    else setError('This chat is not open.');
  };

  useEffect(() => {
    if (!token) {
      setError('This link is not valid.');
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        await reminderPreview(token);
        const secret = await jobInviteDeviceSecret(`reminder.${token}`);
        if (cancelled) return;
        setDeviceSecret(secret);
        try {
          const opened = await openReminderLink(token, secret);
          if (cancelled) return;
          if (opened.needsCode) {
            setLine(opened.line || 'Enter the code we send you to open this chat.');
            setNeedCode(true);
            return;
          }
          finish(opened);
        } catch {
          try {
            const reopened = await reopenReminderLink(token, secret);
            if (!cancelled) finish(reopened);
          } catch {
            if (!cancelled) setNeedCode(true);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'This link is not valid.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <View style={{ flex: 1, backgroundColor: '#0A1628', padding: 24 }}>
      <Head>
        <meta name="referrer" content="no-referrer" />
      </Head>
      {error ? (
        <>
          <Text style={{ fontSize: 22, fontFamily: 'Poppins_600SemiBold', color: '#fff' }}>This link is not open</Text>
          <Text style={{ marginTop: 8, fontFamily: 'Poppins_400Regular', color: '#CBD5E1' }}>{error}</Text>
        </>
      ) : chats ? (
        <ScrollView>
          <Text style={{ fontSize: 22, fontFamily: 'Poppins_600SemiBold', color: '#fff' }}>Open your chats</Text>
          {chats.map((chat) => (
            <Pressable key={chat.conversationId || chat.path} onPress={() => router.push(chat.path as never)} style={{ minHeight: 48, justifyContent: 'center', marginTop: 12 }}>
              <Text style={{ fontFamily: 'Poppins_600SemiBold', color: '#C6F432' }}>Open chat</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : needCode && deviceSecret ? (
        <VerificationCodeStep
          tone="dark"
          heading={line}
          submitLabel="Open chat"
          loadOptions={() => reminderVerificationOptions(token, deviceSecret)}
          send={(channel, phone, name) => sendReminderVerification(token, deviceSecret, channel, phone, name)}
          status={(challengeId) => reminderVerificationStatus(token, deviceSecret, challengeId)}
          verify={(challengeId, code) => verifyReminderLink(token, deviceSecret, challengeId, code)}
          onVerified={(result) => finish(result as { path?: string; chats?: ChatChoice[]; token?: string })}
        />
      ) : (
        <ActivityIndicator style={{ marginTop: 80 }} color="#C6F432" />
      )}
    </View>
  );
}
