import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import {
  CodeChannel,
  VerificationOptions,
  codeScreenLine,
  destinationLine,
  isNigerianLocalNumber,
  keepCodeDigits,
  sendButtonLabel,
} from './verification-code';

type SendResult = { challengeId: string; channel: CodeChannel; maskedPhone?: string | null; maskedEmail?: string | null };
type StatusResult = { channel: CodeChannel; smsFallback?: boolean; expired?: boolean };

export default function VerificationCodeStep(props: {
  tone?: 'light' | 'dark';
  name?: string | null;
  submitLabel: string;
  heading?: string;
  loadOptions: () => Promise<VerificationOptions>;
  send: (channel: CodeChannel, phone?: string, name?: string) => Promise<SendResult>;
  status?: (challengeId: string) => Promise<StatusResult>;
  verify: (challengeId: string, code: string) => Promise<unknown>;
  onVerified: (result: unknown) => void | Promise<void>;
  extra?: React.ReactNode;
}) {
  const dark = props.tone === 'dark';
  const colors = {
    bg: dark ? '#0A1628' : '#fff',
    text: dark ? '#fff' : '#111',
    muted: dark ? '#CBD5E1' : '#525252',
    line: dark ? '#1E3A5F' : '#e5e7eb',
    button: dark ? '#C6F432' : '#111',
    buttonText: dark ? '#0A1628' : '#fff',
    error: dark ? '#FCA5A5' : '#DC2626',
  };
  const [options, setOptions] = useState<VerificationOptions | null>(null);
  const [name, setName] = useState(props.name || '');
  const [phone, setPhone] = useState('');
  const [askPhone, setAskPhone] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [channel, setChannel] = useState<CodeChannel | null>(null);
  const [code, setCode] = useState('');
  const [smsFallback, setSmsFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    let cancelled = false;
    void props.loadOptions().then((next) => {
      if (cancelled) return;
      setOptions(next);
      setChannel(next.defaultChannel);
      if (next.name && !name) setName(next.name);
    }).catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : 'Could not open this link.');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!cooldown) return;
    const timer = setInterval(() => setCooldown((value) => (value > 0 ? value - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!challengeId || !props.status) return;
    const timer = setInterval(() => {
      void props.status?.(challengeId).then((next) => {
        if (next.smsFallback) {
          setSmsFallback(true);
          setChannel('sms');
        }
        if (next.expired) setError('This code has expired. Send a new code.');
      }).catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [challengeId]);

  const canEmail = Boolean(options?.channels.includes('email') || options?.maskedEmail);
  const missingName = !props.name && !options?.name;
  const needsPhoneField = askPhone || Boolean(options?.needsPhone);

  const send = async (nextChannel: CodeChannel, nextPhone?: string) => {
    setBusy(true);
    setError('');
    try {
      const sent = await props.send(nextChannel, nextPhone, name.trim() || undefined);
      setChallengeId(sent.challengeId);
      setChannel(sent.channel);
      setSmsFallback(sent.channel === 'sms' && nextChannel === 'whatsapp');
      setCooldown(60);
      setCode('');
      setTimeout(() => inputRef.current?.focus(), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The code was not sent. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (code.length !== 6) {
      setError('Enter the 6-digit code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await props.verify(challengeId, code);
      await props.onVerified(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That code is not right.');
    } finally {
      setBusy(false);
    }
  };

  const boxes = useMemo(() => Array.from({ length: 6 }, (_, index) => code[index] || ''), [code]);

  if (!options) {
    return (
      <View style={{ padding: 24, backgroundColor: colors.bg, flex: 1 }}>
        {error ? <Text style={{ color: colors.error, fontSize: 16 }}>{error}</Text> : <ActivityIndicator color={colors.text} />}
      </View>
    );
  }

  return (
    <View style={{ padding: 24, backgroundColor: colors.bg, flex: 1, gap: 12 }}>
      {!challengeId ? (
        <>
          {props.heading ? <Text style={{ fontSize: 16, lineHeight: 22, color: colors.text }}>{props.heading}</Text> : null}
          <Text style={{ fontSize: 28, fontWeight: '700', color: colors.text }}>{name || options.name || 'Confirm your details'}</Text>
          {missingName ? (
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Your name"
              placeholderTextColor={colors.muted}
              accessibilityLabel="Your name"
              style={{ minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: colors.text }}
            />
          ) : null}
          <Text style={{ fontSize: 16, lineHeight: 22, color: colors.muted }}>
            {needsPhoneField
              ? 'What is your phone number?'
              : destinationLine(channel, options)}
          </Text>
          {needsPhoneField ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 16, color: colors.text }}>+234</Text>
              <TextInput
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                placeholder="8012345678"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Nigerian phone number"
                style={{ flex: 1, minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: colors.text }}
              />
            </View>
          ) : null}
          {props.extra}
          <Pressable
            accessibilityRole="button"
            disabled={busy || cooldown > 0}
            onPress={() => {
              if (needsPhoneField) {
                if (!isNigerianLocalNumber(phone)) {
                  setError('Use a Nigerian number that starts with 07, 08 or 09.');
                  return;
                }
                void send(options.channels.includes('whatsapp') ? 'whatsapp' : (options.channels.includes('sms') ? 'sms' : 'whatsapp'), phone);
                return;
              }
              void send(channel || options.defaultChannel || 'email');
            }}
            style={{ backgroundColor: colors.button, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
          >
            {busy ? <ActivityIndicator color={colors.buttonText} /> : <Text style={{ color: colors.buttonText, fontWeight: '700' }}>{cooldown ? `Send a new code in ${cooldown} seconds` : sendButtonLabel(needsPhoneField ? (options.channels.includes('sms') && !options.channels.includes('whatsapp') ? 'sms' : 'whatsapp') : channel)}</Text>}
          </Pressable>
          {canEmail && channel !== 'email' ? (
            <Pressable onPress={() => { setAskPhone(false); setChannel('email'); void send('email'); }} style={{ minHeight: 48, justifyContent: 'center' }}>
              <Text style={{ color: colors.text, textAlign: 'center' }}>Send it to my email instead</Text>
            </Pressable>
          ) : null}
          {options.useNigerianNumber && !askPhone ? (
            <Pressable onPress={() => setAskPhone(true)} style={{ minHeight: 48, justifyContent: 'center' }}>
              <Text style={{ color: colors.text, textAlign: 'center' }}>Use my Nigerian number</Text>
            </Pressable>
          ) : null}
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.muted }}>
            BuildMyHouse will also use WhatsApp, SMS or email to tell you about replies and actions waiting for you. You can change this in your profile.
          </Text>
        </>
      ) : (
        <>
          <Text style={{ fontSize: 28, fontWeight: '700', color: colors.text }}>{codeScreenLine(channel, smsFallback)}</Text>
          <Pressable onPress={() => inputRef.current?.focus()} style={{ flexDirection: 'row', gap: 8, justifyContent: 'space-between' }}>
            {boxes.map((digit, index) => (
              <View key={index} style={{ flex: 1, minHeight: 56, borderWidth: 1, borderColor: colors.line, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 24, fontWeight: '700', color: colors.text }}>{digit}</Text>
              </View>
            ))}
          </Pressable>
          <TextInput
            ref={inputRef}
            value={code}
            onChangeText={(value) => setCode(keepCodeDigits(value))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            accessibilityLabel="6-digit code"
            maxLength={6}
            {...({ inputMode: 'numeric' } as object)}
            style={{ position: 'absolute', opacity: 0, height: 1, width: 1, fontSize: 16 }}
          />
          {props.extra}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => { void verify(); }}
            style={{ backgroundColor: colors.button, borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
          >
            {busy ? <ActivityIndicator color={colors.buttonText} /> : <Text style={{ color: colors.buttonText, fontWeight: '700' }}>{props.submitLabel}</Text>}
          </Pressable>
          {canEmail ? (
            <Pressable disabled={busy} onPress={() => { void send('email'); }} style={{ minHeight: 48, justifyContent: 'center' }}>
              <Text style={{ color: colors.text, textAlign: 'center' }}>Send it to my email instead</Text>
            </Pressable>
          ) : null}
          <Pressable disabled={busy || cooldown > 0} onPress={() => { void send(channel || 'whatsapp'); }} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text style={{ color: colors.muted, textAlign: 'center' }}>{cooldown ? `Send a new code in ${cooldown} seconds` : 'Send a new code'}</Text>
          </Pressable>
        </>
      )}
      {error ? <Text style={{ color: colors.error, fontSize: 16 }}>{error}</Text> : null}
    </View>
  );
}
