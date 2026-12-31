import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { API_BASE_URL } from '@/lib/api';
import { getAuthToken } from '@/lib/auth';
import { jobChatDeviceSecret } from '@/lib/job-invite-device';
import { keepCodeDigits } from '@buildmyhouse/shared-ui';

const CHOICES = ['whatsapp', 'sms', 'email'] as const;

export default function ContactPreferenceScreen() {
  const router = useRouter();
  const [channel, setChannel] = useState<string>('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [backup, setBackup] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    void (async () => {
      const auth = await getAuthToken();
      if (!auth) return;
      const response = await fetch(`${API_BASE_URL}/auth/me/channels`, { headers: { Authorization: `Bearer ${auth}` } });
      const body = await response.json().catch(() => ({}));
      setChannel(body.preferredChannel || '');
      setPhone(body.phone || '');
      setEmail(body.email || '');
      setVerifiedPhone(body.verifiedPhone || body.backupNigerianPhone || '');
    })();
  }, []);

  const save = async (next: string) => {
    const auth = await getAuthToken();
    if (!auth) return;
    const response = await fetch(`${API_BASE_URL}/auth/me/channels`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
      body: JSON.stringify({ channel: next }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setMessage(body.message || 'Could not save that choice.');
      return;
    }
    setChannel(next);
    setMessage('Saved.');
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#0A1628', padding: 24, gap: 12 }}>
      <Pressable onPress={() => router.back()} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ color: '#fff' }}>Back</Text></Pressable>
      <Text style={{ fontSize: 28, fontWeight: '700', color: '#fff' }}>How we contact you</Text>
      {CHOICES.map((choice) => {
        const disabled = (choice !== 'email' && !verifiedPhone && !phone) || (choice === 'email' && (!email || email.endsWith('@participants.buildmyhouse.invalid')));
        return (
          <Pressable
            key={choice}
            disabled={disabled}
            onPress={() => { void save(choice); }}
            style={{ minHeight: 48, borderWidth: 1, borderColor: channel === choice ? '#C6F432' : '#1E3A5F', borderRadius: 12, justifyContent: 'center', paddingHorizontal: 16, opacity: disabled ? 0.4 : 1 }}
          >
            <Text style={{ fontSize: 16, color: '#fff' }}>{choice === 'whatsapp' ? 'WhatsApp' : choice === 'sms' ? 'SMS' : 'Email'}</Text>
          </Pressable>
        );
      })}
      <Text style={{ marginTop: 12, fontSize: 16, color: '#fff' }}>Add a Nigerian number</Text>
      <TextInput value={backup} onChangeText={setBackup} placeholder="08012345678" placeholderTextColor="#94A3B8" keyboardType="phone-pad" accessibilityLabel="Nigerian number" style={{ minHeight: 48, borderWidth: 1, borderColor: '#1E3A5F', borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: '#fff' }} />
      {!challengeId ? (
        <Pressable
          onPress={() => {
            void (async () => {
              const auth = await getAuthToken();
              const nextSecret = await jobChatDeviceSecret('backup-phone');
              setSecret(nextSecret);
              const response = await fetch(`${API_BASE_URL}/auth/me/backup-phone/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
                body: JSON.stringify({ phone: backup, deviceSecret: nextSecret }),
              });
              const body = await response.json().catch(() => ({}));
              if (!response.ok) {
                setMessage(body.message || 'Could not send a code.');
                return;
              }
              setChallengeId(body.challengeId);
              setMessage('Enter the 6-digit code we sent you.');
            })();
          }}
          style={{ minHeight: 48, backgroundColor: '#C6F432', borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: '#0A1628', fontWeight: '700' }}>Send code</Text>
        </Pressable>
      ) : (
        <>
          <TextInput value={code} onChangeText={(value) => setCode(keepCodeDigits(value))} keyboardType="number-pad" maxLength={6} accessibilityLabel="6-digit code" style={{ minHeight: 48, borderWidth: 1, borderColor: '#1E3A5F', borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: '#fff' }} />
          <Pressable
            onPress={() => {
              void (async () => {
                const auth = await getAuthToken();
                const verify = await fetch(`${API_BASE_URL}/auth/me/backup-phone/verify`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
                  body: JSON.stringify({ challengeId, code, deviceSecret: secret }),
                });
                setMessage(verify.ok ? 'Nigerian number saved.' : 'That code is not right.');
                if (verify.ok) setVerifiedPhone(backup);
              })();
            }}
            style={{ minHeight: 48, backgroundColor: '#C6F432', borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: '#0A1628', fontWeight: '700' }}>Save number</Text>
          </Pressable>
        </>
      )}
      {message ? <Text style={{ color: '#CBD5E1' }}>{message}</Text> : null}
    </View>
  );
}
