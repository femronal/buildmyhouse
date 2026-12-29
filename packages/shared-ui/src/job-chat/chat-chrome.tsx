import { type ReactNode, useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

const FONT = 'Poppins_400Regular';
const FONT_MED = 'Poppins_600SemiBold';
const FONT_BOLD = 'Poppins_700Bold';

export type ChatTheme = 'light' | 'dark';

const THEME = {
  light: {
    bg: '#fff',
    card: '#f3f4f6',
    text: '#111',
    muted: '#525252',
    faint: '#737373',
    line: '#eee',
    mine: '#111',
    mineText: '#fff',
    input: '#f3f4f6',
    sheet: '#fff',
    icon: '#111',
    send: '#111',
    sendText: '#fff',
    row: '#fff',
    close: '#F3F4F6',
  },
  dark: {
    bg: '#0A1628',
    card: '#1E3A5F',
    text: '#fff',
    muted: '#CBD5E1',
    faint: '#94A3B8',
    line: '#1E3A5F',
    mine: '#C6F432',
    mineText: '#0A1628',
    input: '#1E3A5F',
    sheet: '#0A1628',
    icon: '#fff',
    send: '#C6F432',
    sendText: '#0A1628',
    row: '#1E3A5F',
    close: '#1E3A5F',
  },
} as const;

function palette(theme?: ChatTheme) {
  return THEME[theme === 'dark' ? 'dark' : 'light'];
}

export function scopeHasContent(scope?: { title?: string | null; scope?: string | null; stages?: unknown[] | null } | null) {
  if (!scope) return false;
  const title = String(scope.title || '').trim();
  const body = String(scope.scope || '').trim();
  const stages = Array.isArray(scope.stages) ? scope.stages : [];
  return Boolean(title || body || stages.length);
}

export function ChatScreen({ children, theme }: { children: ReactNode; theme?: ChatTheme }) {
  return <View style={{ flex: 1, backgroundColor: palette(theme).bg, position: 'relative' }}>{children}</View>;
}

export function GroupAvatar({ theme, size = 40 }: { theme?: ChatTheme; size?: number }) {
  const dark = theme === 'dark';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: dark ? '#C6F432' : '#111', alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24">
        <Circle cx={9} cy={8} r={3} fill="none" stroke={dark ? '#0A1628' : '#C6F432'} strokeWidth={1.8} />
        <Circle cx={16} cy={9} r={2.4} fill="none" stroke={dark ? '#0A1628' : '#C6F432'} strokeWidth={1.8} />
        <Path d="M4.5 18c.6-3 2.6-4.5 4.5-4.5S13 15 13.5 18" fill="none" stroke={dark ? '#0A1628' : '#C6F432'} strokeWidth={1.8} strokeLinecap="round" />
        <Path d="M14 17.5c.4-2 1.7-3 3-3s2.4.9 2.8 2.6" fill="none" stroke={dark ? '#0A1628' : '#C6F432'} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

export function ChatHeader({
  paddingTop,
  name,
  role,
  pictureUrl,
  onBack,
  right,
  theme,
  group,
}: {
  paddingTop: number;
  name: string;
  role?: string;
  pictureUrl?: string | null;
  onBack: () => void;
  right?: ReactNode;
  theme?: ChatTheme;
  group?: boolean;
}) {
  const colors = palette(theme);
  return (
    <View style={{ paddingTop, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bg }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 28, lineHeight: 30, color: colors.text, fontFamily: FONT }}>‹</Text>
      </Pressable>
      {group ? (
        <GroupAvatar theme={theme} />
      ) : pictureUrl ? (
        <Image source={{ uri: pictureUrl }} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.card }} />
      ) : (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONT_BOLD, color: colors.text }}>{(name || '?').slice(0, 1)}</Text>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontFamily: FONT_BOLD, fontSize: 16, color: colors.text }}>{name}</Text>
        {role ? <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 12, color: colors.muted, marginTop: 1 }}>{role}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function TalkIconButton({ onPress, theme }: { onPress: () => void; theme?: ChatTheme }) {
  const colors = palette(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Talk to BuildMyHouse"
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}
      {...(Platform.OS === 'web' ? ({ title: 'Talk to BuildMyHouse' } as object) : null)}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H11l-4 3.2V15H7.5A2.5 2.5 0 0 1 5 12.5v-6Z" fill="none" stroke={colors.icon} strokeWidth={1.8} strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}

export function DashboardIconButton({ onPress, progress, theme }: { onPress: () => void; progress?: number | null; theme?: ChatTheme }) {
  const colors = palette(theme);
  const pct = Math.max(0, Math.min(100, Number(progress) || 0));
  const radius = 5.2;
  const circ = 2 * Math.PI * radius;
  const dash = (pct / 100) * circ;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open project dashboard"
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}
      {...(Platform.OS === 'web' ? ({ title: 'Open project dashboard' } as object) : null)}
    >
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Path d="M4.5 11.2 12 5l7.5 6.2V19a1 1 0 0 1-1 1h-4.2v-5.2H9.7V20H5.5a1 1 0 0 1-1-1v-7.8Z" fill="none" stroke={colors.icon} strokeWidth={1.7} strokeLinejoin="round" />
        <Circle cx={12} cy={13.2} r={radius} fill="none" stroke={theme === 'dark' ? '#334155' : '#e5e7eb'} strokeWidth={1.8} />
        <Circle cx={12} cy={13.2} r={radius} fill="none" stroke="#C6F432" strokeWidth={1.8} strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" transform="rotate(-90 12 13.2)" />
      </Svg>
      {progress != null ? (
        <View style={{ position: 'absolute', right: -2, bottom: -2, minWidth: 18, height: 14, borderRadius: 7, backgroundColor: theme === 'dark' ? '#C6F432' : '#111', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
          <Text style={{ color: theme === 'dark' ? '#0A1628' : '#C6F432', fontSize: 8, fontFamily: FONT_BOLD }}>{Math.round(pct)}%</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function ContractorSwitcher({
  chats,
  selectedId,
  desktop,
  onSelect,
  theme,
}: {
  chats: Array<{ id: string; name?: string; role?: string; unreadCount?: number; pictureUrl?: string | null; kind?: string }>;
  selectedId?: string;
  desktop?: boolean;
  onSelect: (id: string) => void;
  theme?: ChatTheme;
}) {
  const colors = palette(theme);
  if (chats.length < 2) return null;
  return (
    <ScrollView
      horizontal={!desktop}
      style={desktop ? { width: 220, borderRightWidth: 1, borderRightColor: colors.line, flexGrow: 0 } : { flexGrow: 0, maxHeight: 64 }}
      contentContainerStyle={desktop ? { padding: 12, gap: 8 } : { paddingHorizontal: 12, paddingVertical: 8, gap: 8, alignItems: 'center' }}
      showsHorizontalScrollIndicator={false}
    >
      {chats.map((chat) => {
        const active = chat.id === selectedId;
        return (
          <Pressable
            key={chat.id}
            onPress={() => onSelect(chat.id)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              alignSelf: 'flex-start',
              flexGrow: 0,
              flexShrink: 0,
              height: 44,
              paddingHorizontal: 10,
              borderRadius: 22,
              backgroundColor: active ? (theme === 'dark' ? '#C6F432' : '#111') : colors.card,
              gap: 8,
            }}
          >
            {chat.kind === 'group' ? (
              <GroupAvatar theme={active && theme !== 'dark' ? 'dark' : theme} size={28} />
            ) : chat.pictureUrl ? (
              <Image source={{ uri: chat.pictureUrl }} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#ddd' }} />
            ) : (
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: active ? '#333' : '#e5e7eb', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: FONT_BOLD, fontSize: 12, color: active ? '#fff' : '#111' }}>{(chat.name || '?').slice(0, 1)}</Text>
              </View>
            )}
            <View>
              <Text numberOfLines={1} style={{ fontFamily: FONT_MED, fontSize: 13, color: active ? (theme === 'dark' ? '#0A1628' : '#fff') : colors.text, maxWidth: 120 }}>{chat.name || chat.role}</Text>
              <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 11, color: active ? (theme === 'dark' ? '#1E3A5F' : '#d4d4d4') : colors.muted }}>{chat.role}</Text>
            </View>
            {Number(chat.unreadCount) > 0 ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#C6F432' }} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function ChatBubble({
  mine,
  text,
  time,
  receipt,
  theme,
}: {
  mine?: boolean;
  text: string;
  time?: string;
  receipt?: string;
  theme?: ChatTheme;
}) {
  const colors = palette(theme);
  return (
    <View style={{ maxWidth: '80%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, alignSelf: mine ? 'flex-end' : 'flex-start', backgroundColor: mine ? colors.mine : colors.card }}>
      <Text style={{ color: mine ? colors.mineText : colors.text, fontSize: 16, fontFamily: FONT, lineHeight: 22 }}>{text}</Text>
      {time || receipt ? (
        <Text style={{ color: mine ? (theme === 'dark' ? '#1E3A5F' : '#d4d4d4') : colors.faint, fontSize: 11, marginTop: 4, textAlign: 'right', fontFamily: FONT }}>
          {[time, receipt].filter(Boolean).join('  ')}
        </Text>
      ) : null}
    </View>
  );
}

export function ChatPhoto({ uri, mine }: { uri: string; mine?: boolean }) {
  return <Image source={{ uri }} style={{ width: 180, height: 140, borderRadius: 12, backgroundColor: '#eee', alignSelf: mine ? 'flex-end' : 'flex-start' }} />;
}

export function ChatSystem({ text, theme }: { text: string; theme?: ChatTheme }) {
  return <Text style={{ textAlign: 'center', color: palette(theme).faint, fontSize: 13, fontFamily: FONT }}>{text}</Text>;
}

export function ChatFile({ label, mine, onPress, theme }: { label: string; mine?: boolean; onPress: () => void; theme?: ChatTheme }) {
  const colors = palette(theme);
  return (
    <Pressable onPress={onPress} style={{ maxWidth: '80%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, alignSelf: mine ? 'flex-end' : 'flex-start', backgroundColor: mine ? colors.mine : colors.card }}>
      <Text style={{ color: mine ? colors.mineText : colors.text, fontSize: 16, fontFamily: FONT }}>{label}</Text>
    </Pressable>
  );
}

export function ScopeCard({
  kicker,
  title,
  body,
  stages,
  showActions,
  onApprove,
  onChanges,
  theme,
  inline,
  agreedVersion,
}: {
  kicker?: string;
  title?: string | null;
  body?: string | null;
  stages?: Array<{ name?: string; amount?: number }>;
  showActions?: boolean;
  onApprove?: () => void;
  onChanges?: () => void;
  theme?: ChatTheme;
  inline?: boolean;
  agreedVersion?: boolean;
}) {
  const colors = palette(theme);
  return (
    <View style={{
      borderTopWidth: inline ? 0 : 1,
      borderTopColor: colors.line,
      borderWidth: inline ? 1 : 0,
      borderColor: theme === 'dark' ? '#2A4A73' : '#e5e7eb',
      borderRadius: inline ? 16 : 0,
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: 8,
      gap: 8,
      backgroundColor: inline ? colors.card : colors.bg,
      alignSelf: inline ? 'stretch' : undefined,
    }}>
      {kicker ? <Text style={{ color: '#16A34A', fontSize: 12, fontFamily: FONT_BOLD, letterSpacing: 0.4 }}>{kicker}</Text> : null}
      {agreedVersion ? <Text style={{ color: colors.muted, fontSize: 12, fontFamily: FONT }}>The agreed version stays in place until you approve the new one.</Text> : null}
      {title ? <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, color: colors.text }}>{title}</Text> : null}
      {body ? <Text style={{ color: colors.text, lineHeight: 20, fontFamily: FONT }}>{body}</Text> : null}
      {(stages || []).map((stage, index) => (
        <View key={`${stage.name}-${index}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ flex: 1, color: colors.text, fontFamily: FONT }}>{stage.name}</Text>
          <Text style={{ color: colors.text, fontFamily: FONT_MED }}>₦{Number(stage.amount || 0).toLocaleString('en-NG')}</Text>
        </View>
      ))}
      {showActions ? (
        <View style={{ gap: 8 }}>
          <Pressable onPress={onApprove} style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#111', fontFamily: FONT_BOLD }}>Approve</Text>
          </Pressable>
          <Pressable onPress={onChanges} style={{ borderWidth: 1, borderColor: theme === 'dark' ? '#334155' : '#e5e7eb', borderRadius: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: colors.text, fontFamily: FONT }}>Ask for changes</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export function NextStepCard({
  title,
  line,
  action,
  onPress,
  theme,
  label,
  secondary,
  onSecondary,
  showHow,
  onShowHow,
  dismissLabel,
  onDismiss,
  extra,
}: {
  title: string;
  line?: string;
  action: string;
  onPress: () => void;
  theme?: ChatTheme;
  label?: string;
  secondary?: string | null;
  onSecondary?: () => void;
  showHow?: boolean;
  onShowHow?: () => void;
  dismissLabel?: string | null;
  onDismiss?: () => void;
  extra?: ReactNode;
}) {
  const colors = palette(theme);
  const dark = theme === 'dark';
  return (
    <View style={{ marginHorizontal: 12, marginBottom: 8, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: dark ? '#C6F432' : '#111', backgroundColor: dark ? '#13263F' : '#fff', gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#C6F432' }} />
          <Text style={{ color: dark ? '#C6F432' : '#3F4A12', fontFamily: FONT_BOLD, fontSize: 11, letterSpacing: 0.4 }}>{label || 'NEXT STEP · ONLY YOU SEE THIS'}</Text>
        </View>
        {onDismiss ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onDismiss} style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#1E3A5F' : '#f3f4f6' }}>
            <Text style={{ color: colors.text, fontSize: 16, lineHeight: 18 }}>×</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={{ fontSize: 18, fontFamily: FONT_BOLD, color: colors.text, lineHeight: 24 }}>{title}</Text>
      {line ? <Text style={{ color: colors.muted, fontFamily: FONT, lineHeight: 20 }}>{line}</Text> : null}
      {extra}
      <Pressable onPress={onPress} style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#0A1628', fontFamily: FONT_BOLD }}>{action}</Text>
      </Pressable>
      {secondary && onSecondary ? (
        <Pressable onPress={onSecondary} style={{ borderWidth: 1, borderColor: dark ? '#334155' : '#e5e7eb', borderRadius: 999, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.text, fontFamily: FONT_BOLD }}>{secondary}</Text>
        </Pressable>
      ) : null}
      {showHow || dismissLabel ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          {showHow && onShowHow ? (
            <Pressable onPress={onShowHow}><Text style={{ color: dark ? '#C6F432' : '#3F4A12', fontFamily: FONT_BOLD, paddingVertical: 6 }}>Show me how</Text></Pressable>
          ) : <View />}
          {dismissLabel && onDismiss ? (
            <Pressable onPress={onDismiss}><Text style={{ color: colors.muted, fontFamily: FONT, paddingVertical: 6 }}>{dismissLabel}</Text></Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function ShowMeHowSheet({
  theme,
  steps,
  lastAction,
  onClose,
  onFinish,
}: {
  theme?: ChatTheme;
  steps: { title: string; body: string }[];
  lastAction: string;
  onClose: () => void;
  onFinish: () => void;
}) {
  const colors = palette(theme);
  const [step, setStep] = useState(0);
  const current = steps[step] || steps[0];
  const last = step >= steps.length - 1;
  return (
    <ChatSheet title="Show me how" onClose={onClose} theme={theme}>
      <View style={{ height: 8, borderRadius: 999, backgroundColor: theme === 'dark' ? '#1E3A5F' : '#f3f4f6', overflow: 'hidden' }}>
        <View style={{ width: `${((step + 1) / Math.max(steps.length, 1)) * 100}%`, height: 8, backgroundColor: '#C6F432' }} />
      </View>
      <Text style={{ color: colors.muted, fontFamily: FONT }}>{step + 1} of {steps.length}</Text>
      <Text style={{ color: colors.text, fontFamily: FONT_BOLD, fontSize: 20 }}>{current?.title}</Text>
      <Text style={{ color: colors.muted, fontFamily: FONT, lineHeight: 22 }}>{current?.body}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {step > 0 ? (
          <Pressable onPress={() => setStep((value) => value - 1)} style={{ flex: 1, borderWidth: 1, borderColor: theme === 'dark' ? '#334155' : '#e5e7eb', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: colors.text, fontFamily: FONT_BOLD }}>Back</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => { if (last) onFinish(); else setStep((value) => value + 1); }}
          style={{ flex: 1, backgroundColor: '#C6F432', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: '#0A1628', fontFamily: FONT_BOLD }}>{last ? lastAction : 'Next'}</Text>
        </Pressable>
      </View>
    </ChatSheet>
  );
}

export function ContactBlock({ message, onEdit }: { message: string; onEdit: () => void }) {
  return (
    <View style={{ marginHorizontal: 12, padding: 10, backgroundColor: '#FEF2F2', borderRadius: 12 }}>
      <Text style={{ color: '#111', fontFamily: FONT, lineHeight: 20 }}>{message}</Text>
      <Pressable onPress={onEdit}><Text style={{ color: '#16A34A', fontFamily: FONT_BOLD, paddingVertical: 6 }}>Edit message</Text></Pressable>
    </View>
  );
}

export function GroupContactBanner({ theme }: { theme?: ChatTheme }) {
  const dark = theme === 'dark';
  return (
    <View style={{ marginHorizontal: 16, marginTop: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: '#C6F432', backgroundColor: dark ? '#13263F' : '#F7FBE8' }}>
      <Text style={{ color: dark ? '#E8F9A8' : '#3F4A12', fontFamily: FONT, lineHeight: 20, textAlign: 'center' }}>
        Phone numbers, emails and social handles stay blocked here until every contractor in this group has their own scope funded.
      </Text>
    </View>
  );
}

export function GroupMemberChips({
  members,
  theme,
}: {
  members: Array<{ id: string; name?: string; role?: string; pictureUrl?: string | null }>;
  theme?: ChatTheme;
}) {
  const colors = palette(theme);
  if (!members.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 8 }} style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      {members.map((member) => (
        <View key={member.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, height: 40, borderRadius: 20, backgroundColor: colors.card }}>
          {member.pictureUrl ? (
            <Image source={{ uri: member.pictureUrl }} style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#ddd' }} />
          ) : (
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: theme === 'dark' ? '#0A1628' : '#e5e7eb', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: FONT_BOLD, fontSize: 11, color: colors.text }}>{(member.name || '?').slice(0, 1)}</Text>
            </View>
          )}
          <View>
            <Text style={{ fontFamily: FONT_MED, fontSize: 12, color: colors.text }}>{member.name}</Text>
            <Text style={{ fontFamily: FONT, fontSize: 10, color: colors.muted }}>{member.role}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

export function SenderLabel({ name, role, theme }: { name?: string; role?: string; theme?: ChatTheme }) {
  if (!name) return null;
  return (
    <Text style={{ fontFamily: FONT_MED, fontSize: 12, color: palette(theme).muted, marginBottom: 4 }}>
      {role ? `${name} · ${role}` : name}
    </Text>
  );
}

export function ChatComposer({
  value,
  onChange,
  onSend,
  onAttach,
  sending,
  placeholder = 'Message',
  theme,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onAttach?: () => void;
  sending?: boolean;
  placeholder?: string;
  theme?: ChatTheme;
}) {
  const colors = palette(theme);
  return (
    <View nativeID="project-chat-composer" style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.bg }}>
      {onAttach ? (
        <Pressable accessibilityLabel="Attach" onPress={onAttach} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 22, lineHeight: 24, color: colors.text }}>+</Text>
        </Pressable>
      ) : null}
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        onSubmitEditing={onSend}
        style={{ flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: colors.input, paddingHorizontal: 14, fontSize: 16, fontFamily: FONT, color: colors.text }}
      />
      <Pressable disabled={sending} onPress={onSend} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.send, alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.4 : 1 }}>
        <Text style={{ color: colors.sendText, fontSize: 18 }}>↑</Text>
      </Pressable>
    </View>
  );
}

export function ChatSheet({ title, onClose, children, theme }: { title: string; onClose: () => void; children: ReactNode; theme?: ChatTheme }) {
  const colors = palette(theme);
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', zIndex: 30 }}>
      <Pressable onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' }} />
      <View style={{ backgroundColor: colors.sheet, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 10, maxHeight: '92%' }}>
        <View style={{ width: 42, height: 4, borderRadius: 2, backgroundColor: colors.faint, alignSelf: 'center', marginBottom: 4 }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, flex: 1, color: colors.text }}>{title}</Text>
          <Pressable onPress={onClose} style={{ backgroundColor: colors.close, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
            <Text style={{ color: colors.muted, fontFamily: FONT_MED }}>Close</Text>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 10 }}>
          {children}
        </ScrollView>
      </View>
    </View>
  );
}

function AttachIcon({ name, color }: { name: 'photo' | 'video' | 'location' | 'material' | 'team' | 'file'; color: string }) {
  if (name === 'photo') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path d="M4 8h3l1.5-2h7L17 8h3v11H4V8z" stroke={color} strokeWidth={1.8} fill="none" />
        <Circle cx={12} cy={13.5} r={3.2} stroke={color} strokeWidth={1.8} fill="none" />
      </Svg>
    );
  }
  if (name === 'video') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path d="M4 7h11v10H4V7z" stroke={color} strokeWidth={1.8} fill="none" />
        <Path d="M15 10l5-2.5v9L15 14" stroke={color} strokeWidth={1.8} fill="none" />
      </Svg>
    );
  }
  if (name === 'location') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z" stroke={color} strokeWidth={1.8} fill="none" />
        <Circle cx={12} cy={11} r={2} stroke={color} strokeWidth={1.8} fill="none" />
      </Svg>
    );
  }
  if (name === 'material') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path d="M4 8l8-4 8 4-8 4-8-4z" stroke={color} strokeWidth={1.8} fill="none" />
        <Path d="M4 8v8l8 4 8-4V8" stroke={color} strokeWidth={1.8} fill="none" />
      </Svg>
    );
  }
  if (name === 'team') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Circle cx={9} cy={9} r={3} stroke={color} strokeWidth={1.8} fill="none" />
        <Path d="M4 19c.6-3 2.6-4.5 5-4.5S13.4 16 14 19" stroke={color} strokeWidth={1.8} fill="none" />
        <Circle cx={16.5} cy={9.5} r={2.4} stroke={color} strokeWidth={1.8} fill="none" />
        <Path d="M15.2 19c.4-2 1.6-3.2 3.3-3.2 1.2 0 2.2.6 2.8 1.8" stroke={color} strokeWidth={1.8} fill="none" />
      </Svg>
    );
  }
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path d="M7 4h7l4 4v12H7V4z" stroke={color} strokeWidth={1.8} fill="none" />
      <Path d="M14 4v4h4" stroke={color} strokeWidth={1.8} fill="none" />
    </Svg>
  );
}

function AttachRow({
  title,
  hint,
  onPress,
  theme,
  icon,
}: {
  title: string;
  hint: string;
  onPress: () => void;
  theme?: ChatTheme;
  icon: 'photo' | 'video' | 'location' | 'material' | 'team' | 'file';
}) {
  const colors = palette(theme);
  return (
    <Pressable
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: 12,
        borderRadius: 16,
        backgroundColor: colors.row,
        borderWidth: theme === 'dark' ? 1 : 0,
        borderColor: '#2A4A73',
        borderBottomWidth: theme === 'dark' ? 1 : 1,
        borderBottomColor: theme === 'dark' ? '#2A4A73' : '#f3f4f6',
      }}
    >
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: theme === 'dark' ? '#16375C' : '#E8EEF6', alignItems: 'center', justifyContent: 'center' }}>
        <AttachIcon name={icon} color={theme === 'dark' ? '#fff' : '#111'} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, color: colors.text }}>{title}</Text>
        <Text style={{ color: colors.muted, marginTop: 2, fontFamily: FONT }}>{hint}</Text>
      </View>
    </Pressable>
  );
}

export function AttachSheet({
  onClose,
  onPhoto,
  onVideo,
  onFile,
  onLocation,
  onMaterial,
  onTeam,
  onProjectFile,
  theme,
  lockedNote,
}: {
  onClose: () => void;
  onPhoto: () => void;
  onVideo: () => void;
  onFile?: () => void;
  onLocation?: () => void;
  onMaterial?: () => void;
  onTeam?: () => void;
  onProjectFile?: () => void;
  theme?: ChatTheme;
  lockedNote?: string;
}) {
  const projectSheet = Boolean(onLocation || onMaterial || onTeam || onProjectFile);
  return (
    <ChatSheet title="Send" onClose={onClose} theme={theme}>
      <Text style={{ color: palette(theme).muted, fontFamily: FONT, marginBottom: 4 }}>
        {projectSheet ? 'Add to the chat, or to the stage in progress' : 'Add to the chat'}
      </Text>
      <AttachRow title="Photo" hint="Camera or gallery" onPress={onPhoto} theme={theme} icon="photo" />
      <AttachRow title="Video" hint="A short clip" onPress={onVideo} theme={theme} icon="video" />
      {onLocation ? <AttachRow title="Location" hint="Share a place or a map pin" onPress={onLocation} theme={theme} icon="location" /> : null}
      {onFile ? <AttachRow title={onLocation ? 'File' : 'Document'} hint={onLocation ? 'A PDF, photo or document for this chat' : 'A PDF or a quote'} onPress={onFile} theme={theme} icon="file" /> : null}
      {onMaterial ? <AttachRow title="Material" hint="Add to Stage in progress" onPress={onMaterial} theme={theme} icon="material" /> : null}
      {onTeam ? <AttachRow title="Team member" hint="Add to Stage in progress" onPress={onTeam} theme={theme} icon="team" /> : null}
      {onProjectFile ? <AttachRow title="File" hint="Project photos or videos for the stage in progress" onPress={onProjectFile} theme={theme} icon="file" /> : null}
      {lockedNote ? <Text style={{ color: palette(theme).muted, fontFamily: FONT, lineHeight: 20 }}>{lockedNote}</Text> : null}
    </ChatSheet>
  );
}

export function SheetRow({ title, hint, onPress, theme }: { title: string; hint?: string; onPress: () => void; theme?: ChatTheme }) {
  const colors = palette(theme);
  return (
    <Pressable onPress={onPress} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: theme === 'dark' ? '#1E3A5F' : '#f3f4f6' }}>
      <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, color: colors.text }}>{title}</Text>
      {hint ? <Text style={{ color: colors.muted, marginTop: 2, fontFamily: FONT }}>{hint}</Text> : null}
    </Pressable>
  );
}

export function SheetField({
  value,
  onChange,
  placeholder,
  keyboardType,
  theme,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad';
  theme?: ChatTheme;
}) {
  const colors = palette(theme);
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={colors.faint}
      keyboardType={keyboardType}
      style={{ borderWidth: 1, borderColor: theme === 'dark' ? '#2A4A73' : '#e5e7eb', borderRadius: 12, minHeight: 44, paddingHorizontal: 12, fontSize: 16, fontFamily: FONT, color: colors.text, backgroundColor: theme === 'dark' ? '#1E3A5F' : '#fff' }}
    />
  );
}

export function clockLabel(value?: string) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function dayLabel(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export type LocationPayload = {
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  landmark?: string | null;
  url?: string | null;
};

export function mapsUrl(payload?: LocationPayload | null) {
  if (!payload) return '';
  if (payload.url) return payload.url;
  if (payload.latitude != null && payload.longitude != null) {
    return `https://www.google.com/maps/search/?api=1&query=${payload.latitude},${payload.longitude}`;
  }
  if (payload.address) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(payload.address)}`;
  return '';
}

export function tileUrl(latitude?: number | null, longitude?: number | null) {
  if (latitude == null || longitude == null) return '';
  const zoom = 15;
  const n = 2 ** zoom;
  const x = Math.floor(((longitude + 180) / 360) * n);
  const lat = (latitude * Math.PI) / 180;
  const y = Math.floor((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n);
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

export function coordsFromMapsLink(value: string) {
  const match = value.match(/(?:@|[?&](?:query|q)=)(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

export function LocationCard({
  payload,
  content,
  mine,
  theme,
  directions,
}: {
  payload?: LocationPayload | null;
  content?: string;
  mine?: boolean;
  theme?: ChatTheme;
  directions?: boolean;
}) {
  const colors = palette(theme);
  const data = payload || {};
  const url = mapsUrl(data);
  const tile = tileUrl(data.latitude, data.longitude);
  return (
    <View style={{ maxWidth: '86%', alignSelf: mine ? 'flex-end' : 'flex-start', borderRadius: 16, overflow: 'hidden', backgroundColor: colors.card, borderWidth: theme === 'dark' ? 1 : 0, borderColor: '#2A4A73' }}>
      {tile ? <Image source={{ uri: tile }} style={{ width: 240, height: 120, backgroundColor: '#ddd' }} /> : null}
      <View style={{ padding: 12, gap: 4 }}>
        <Text style={{ color: colors.text, fontFamily: FONT_BOLD, fontSize: 15 }}>{data.address || content || 'Shared location'}</Text>
        {data.landmark ? <Text style={{ color: colors.muted, fontFamily: FONT }}>{data.landmark}</Text> : null}
        {url ? (
          <Pressable onPress={() => Linking.openURL(url)}>
            <Text style={{ color: '#16A34A', fontFamily: FONT_MED }}>{directions ? 'Get directions' : 'Open in Google Maps'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function LocationShareSheet({
  theme,
  onClose,
  onSend,
}: {
  theme?: ChatTheme;
  onClose: () => void;
  onSend: (content: string, payload: LocationPayload) => void;
}) {
  const colors = palette(theme);
  const [mode, setMode] = useState<'pick' | 'pin' | 'address'>('pick');
  const [pin, setPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [mapsLink, setMapsLink] = useState('');
  const [note, setNote] = useState('');

  const useGps = () => {
    const host = globalThis as any;
    if (!host.navigator?.geolocation) {
      setMode('address');
      setNote('Location is off for this site. Type the address or paste a Maps link.');
      return;
    }
    host.navigator.geolocation.getCurrentPosition(
      (position: { coords: { latitude: number; longitude: number } }) => {
        setPin({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setAddress(address || 'Shared location');
        setMode('pin');
      },
      () => {
        setMode('address');
        setNote('Location is off for this site. Type the address or paste a Maps link.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  if (mode === 'pin') {
    const tile = tileUrl(pin?.latitude, pin?.longitude);
    return (
      <ChatSheet title="Send this location?" onClose={onClose} theme={theme}>
        {tile ? <Image source={{ uri: tile }} style={{ width: '100%', height: 160, borderRadius: 12, backgroundColor: '#ddd' }} /> : null}
        <SheetField value={address} onChange={setAddress} placeholder="Address" theme={theme} />
        <SheetField value={landmark} onChange={setLandmark} placeholder="Landmark, e.g. blue gate" theme={theme} />
        <Pressable
          onPress={() => onSend(address || 'Shared location', { ...(pin || {}), address, landmark })}
          style={{ backgroundColor: theme === 'dark' ? '#C6F432' : '#111', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: theme === 'dark' ? '#0A1628' : '#fff', fontFamily: FONT_BOLD }}>Send this location</Text>
        </Pressable>
      </ChatSheet>
    );
  }

  if (mode === 'address') {
    return (
      <ChatSheet title="Share location" onClose={onClose} theme={theme}>
        <Text style={{ color: colors.muted, fontFamily: FONT }}>{note || 'Type the address or paste a Maps link.'}</Text>
        <SheetField value={address} onChange={setAddress} placeholder="14 Oyedele Street" theme={theme} />
        <SheetField value={mapsLink} onChange={setMapsLink} placeholder="maps.app.goo.gl/..." theme={theme} />
        <Pressable
          onPress={() => {
            const parsed = coordsFromMapsLink(mapsLink);
            onSend(address || mapsLink || 'Shared location', { address, landmark, url: mapsLink || undefined, ...(parsed || {}) });
          }}
          style={{ backgroundColor: theme === 'dark' ? '#C6F432' : '#111', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: theme === 'dark' ? '#0A1628' : '#fff', fontFamily: FONT_BOLD }}>Send {address || 'location'}</Text>
        </Pressable>
      </ChatSheet>
    );
  }

  return (
    <ChatSheet title="Share location" onClose={onClose} theme={theme}>
      <SheetRow title="My current location" hint="Uses your phone's GPS" onPress={useGps} theme={theme} />
      <SheetRow title="Drop a pin on the map" hint="For a gate, a side street, a landmark" onPress={() => { setMode('pin'); useGps(); }} theme={theme} />
      <SheetRow title="Paste a Google Maps link" hint="If you already have one" onPress={() => setMode('address')} theme={theme} />
    </ChatSheet>
  );
}

export type StageCardData = {
  kind?: 'material' | 'team' | 'file' | 'scope';
  removed?: boolean;
  edited?: boolean;
  editedAt?: string | null;
  stageId?: string;
  stageName?: string;
  itemId?: string;
  itemType?: 'media' | 'document';
  name?: string;
  brand?: string | null;
  photoUrl?: string | null;
  receiptUrl?: string | null;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  totalPrice?: number;
  supplier?: string | null;
  supplierContact?: string | null;
  notes?: string | null;
  role?: string;
  dailyRate?: number | null;
  phone?: string | null;
  email?: string | null;
  contactsOpen?: boolean;
  url?: string | null;
  thumbnailUrl?: string | null;
  fileType?: string | null;
  title?: string | null;
  body?: string | null;
  stages?: Array<{ name?: string; amount?: number }>;
  status?: string | null;
};

function unitPriceLabel(card: StageCardData) {
  const raw = String(card.unit || 'unit').trim() || 'unit';
  const unit = /s$/i.test(raw) && !/ss$/i.test(raw) && raw.length > 3 ? raw.replace(/s$/i, '') : raw;
  return `₦${Number(card.unitPrice || 0).toLocaleString('en-NG')} per ${unit}`;
}

function readMessagePayload(msg: any) {
  const raw = msg?.payload;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return raw;
}

export function cardFromChatMessage(msg: any): StageCardData | null {
  if (msg?.card?.kind) return msg.card;
  const payload = readMessagePayload(msg);
  const content = String(msg?.content || '');
  const added = content.match(/^(Material added|Team member added|File added):\s*(.*)$/i);
  const kind = payload.kind || (added
    ? added[1].toLowerCase().startsWith('team')
      ? 'team'
      : added[1].toLowerCase().startsWith('file')
        ? 'file'
        : 'material'
    : null);
  if (!kind && msg?.type !== 'card') return null;
  return {
    ...payload,
    kind: kind || payload.kind,
    stageId: payload.stageId,
    itemId: payload.itemId,
    itemType: payload.itemType,
    name: payload.name || added?.[2] || content,
  };
}

function cardPhoto(card: StageCardData) {
  if (card.kind !== 'file') return card.photoUrl;
  if (card.thumbnailUrl) return card.thumbnailUrl;
  if (card.fileType === 'photo' || card.fileType === 'image') return card.url;
  return null;
}

export function ItemCard({
  card,
  viewer,
  theme,
  onPress,
  onEdit,
  onView,
  resolveUrl,
}: {
  card: StageCardData;
  viewer: 'homeowner' | 'contractor';
  theme?: ChatTheme;
  onPress?: () => void;
  onEdit?: () => void;
  onView?: () => void;
  resolveUrl?: (url?: string | null) => string;
}) {
  const colors = palette(theme);
  const src = (url?: string | null) => (resolveUrl ? resolveUrl(url) : url || '');
  const open = onView || onPress;
  const surface = theme === 'dark' ? colors.card : '#F8FAFC';
  const kicker = theme === 'dark' ? '#C6F432' : '#3F6212';
  if (card.removed) {
    return (
      <View style={{ borderRadius: 16, padding: 14, backgroundColor: surface, borderWidth: 1, borderColor: theme === 'dark' ? '#2A4A73' : '#e5e7eb' }}>
        <Text style={{ color: kicker, fontFamily: FONT_BOLD, fontSize: 12, letterSpacing: 0.4 }}>
          {card.kind === 'team' ? 'TEAM MEMBER' : card.kind === 'file' ? 'FILE' : 'MATERIAL'}
        </Text>
        {card.name ? <Text style={{ color: colors.text, fontFamily: FONT_BOLD, fontSize: 16, marginTop: 6 }}>{card.name}</Text> : null}
        <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 6 }}>
          {viewer === 'homeowner' ? 'Removed by your contractor' : 'Removed by you'}
        </Text>
      </View>
    );
  }
  const photo = cardPhoto(card);
  const body = (
    <View style={{ borderRadius: 16, padding: 14, backgroundColor: surface, borderWidth: 1, borderColor: theme === 'dark' ? '#2A4A73' : '#e5e7eb', gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#C6F432' }} />
        <Text style={{ color: kicker, fontFamily: FONT_BOLD, fontSize: 12, letterSpacing: 0.4 }}>
          {card.kind === 'team' ? 'TEAM MEMBER ADDED' : card.kind === 'file' ? 'FILE ADDED' : 'MATERIAL ADDED'}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {photo ? (
          <Image source={{ uri: src(photo) }} style={{ width: 72, height: 72, borderRadius: 12, backgroundColor: '#ddd' }} resizeMode="cover" />
        ) : (
          <View style={{ width: 72, height: 72, borderRadius: 12, backgroundColor: theme === 'dark' ? '#0A1628' : '#f3f4f6', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 22 }}>{card.kind === 'team' ? '👷' : card.kind === 'file' ? '📄' : '📦'}</Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.text, fontFamily: FONT_BOLD, fontSize: 16 }}>{card.name}</Text>
          {card.kind === 'material' && card.quantity != null ? (
            <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 2 }}>
              {card.quantity} {card.unit} · {unitPriceLabel(card)}
              {card.supplier ? ` · Supplier: ${card.supplier}` : ''}
            </Text>
          ) : null}
          {card.kind === 'team' ? (
            <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 2 }}>
              {card.role}{card.dailyRate ? ` · Daily rate ₦${Number(card.dailyRate).toLocaleString('en-NG')}` : ''}
            </Text>
          ) : null}
          {card.kind === 'file' ? (
            <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 2 }}>
              {card.fileType === 'video' ? 'Video' : card.fileType === 'document' ? 'Document' : 'Photo'}
            </Text>
          ) : null}
          {card.kind === 'material' && viewer === 'homeowner' && card.contactsOpen === false ? (
            <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 2 }}>Supplier contact shows once the first stage of this scope is funded.</Text>
          ) : null}
          {card.kind === 'team' && viewer === 'contractor' && card.phone ? (
            <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 2 }}>
              {card.contactsOpen === false ? `${card.phone} · hidden from the homeowner until this scope is funded` : card.phone}
            </Text>
          ) : null}
          {card.kind === 'team' && viewer === 'homeowner' && card.contactsOpen === false ? (
            <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 2 }}>Phone and email show once the first stage of this scope is funded.</Text>
          ) : null}
          {card.kind === 'team' && viewer === 'homeowner' && card.contactsOpen !== false && (card.phone || card.email) ? (
            <Text style={{ color: colors.muted, fontFamily: FONT, marginTop: 2 }}>{[card.phone, card.email].filter(Boolean).join(' · ')}</Text>
          ) : null}
        </View>
      </View>
      {card.kind === 'material' && card.totalPrice != null ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ color: colors.muted, fontFamily: FONT }}>Total</Text>
          <Text style={{ color: colors.text, fontFamily: FONT_BOLD, fontSize: 18 }}>₦{Number(card.totalPrice || 0).toLocaleString('en-NG')}</Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text style={{ color: colors.muted, fontFamily: FONT, flex: 1 }}>{card.stageName || 'Stage'}</Text>
        {card.edited ? (
          <Text style={{ color: theme === 'dark' ? '#C6F432' : '#3F6212', backgroundColor: theme === 'dark' ? '#0A1628' : '#ECFCCB', overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, fontFamily: FONT_MED, fontSize: 12 }}>
            Edited {clockLabel(card.editedAt || undefined)}
          </Text>
        ) : null}
        {viewer === 'contractor' && onEdit ? (
          <Pressable onPress={onEdit} style={{ borderWidth: 1, borderColor: theme === 'dark' ? '#94A3B8' : '#111', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: colors.text, fontFamily: FONT_MED }}>Edit</Text>
          </Pressable>
        ) : null}
        {viewer === 'homeowner' && open ? (
          <Pressable onPress={open} style={{ borderWidth: 1, borderColor: '#111', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: '#111', fontFamily: FONT_MED }}>View</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
  if (viewer === 'homeowner' && open) {
    return <Pressable onPress={open}>{body}</Pressable>;
  }
  return body;
}

export function ItemDetailSheet({
  card,
  theme,
  resolveUrl,
  onClose,
  onOpenFile,
}: {
  card: StageCardData;
  theme?: ChatTheme;
  resolveUrl?: (url?: string | null) => string;
  onClose: () => void;
  onOpenFile?: (url: string) => void;
}) {
  const colors = palette(theme);
  const src = (url?: string | null) => (resolveUrl ? resolveUrl(url) : url || '');
  const photo = cardPhoto(card);
  const title = card.kind === 'team' ? 'Team member' : card.kind === 'file' ? 'File' : 'Material';
  return (
    <ChatSheet title={title} onClose={onClose} theme={theme}>
      {photo ? <Image source={{ uri: src(photo) }} style={{ width: '100%', height: 220, borderRadius: 16, backgroundColor: '#e5e7eb' }} resizeMode="cover" /> : null}
      <Text style={{ color: colors.text, fontFamily: FONT_BOLD, fontSize: 22 }}>{card.name}</Text>
      {card.stageName ? <Text style={{ color: colors.muted, fontFamily: FONT }}>{card.stageName}</Text> : null}
      {card.kind === 'material' ? (
        <View style={{ gap: 8 }}>
          {card.brand ? <Text style={{ color: colors.text, fontFamily: FONT }}>Brand: {card.brand}</Text> : null}
          {card.quantity != null ? <Text style={{ color: colors.text, fontFamily: FONT }}>{card.quantity} {card.unit}</Text> : null}
          {card.unitPrice != null ? <Text style={{ color: colors.text, fontFamily: FONT }}>{unitPriceLabel(card)}</Text> : null}
          {card.totalPrice != null ? <Text style={{ color: colors.text, fontFamily: FONT_BOLD, fontSize: 20 }}>Total ₦{Number(card.totalPrice || 0).toLocaleString('en-NG')}</Text> : null}
          {card.supplier ? <Text style={{ color: colors.text, fontFamily: FONT }}>Supplier: {card.supplier}</Text> : null}
          {card.contactsOpen === false ? (
            <Text style={{ color: colors.muted, fontFamily: FONT }}>Supplier contact shows once the first stage of this scope is funded.</Text>
          ) : card.supplierContact ? (
            <Text style={{ color: colors.text, fontFamily: FONT }}>Supplier contact: {card.supplierContact}</Text>
          ) : null}
          {card.notes ? <Text style={{ color: colors.muted, fontFamily: FONT }}>{card.notes}</Text> : null}
          {card.receiptUrl ? (
            <Pressable onPress={() => onOpenFile?.(src(card.receiptUrl))} style={{ borderWidth: 1, borderColor: theme === 'dark' ? '#94A3B8' : '#111', borderRadius: 999, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: colors.text, fontFamily: FONT_MED }}>Open receipt</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {card.kind === 'team' ? (
        <View style={{ gap: 8 }}>
          {card.role ? <Text style={{ color: colors.text, fontFamily: FONT }}>{card.role}</Text> : null}
          {card.dailyRate ? <Text style={{ color: colors.text, fontFamily: FONT }}>Daily rate ₦{Number(card.dailyRate).toLocaleString('en-NG')}</Text> : null}
          {card.contactsOpen === false ? (
            <Text style={{ color: colors.muted, fontFamily: FONT }}>Phone and email show once the first stage of this scope is funded.</Text>
          ) : (
            <>
              {card.phone ? <Text style={{ color: colors.text, fontFamily: FONT }}>{card.phone}</Text> : null}
              {card.email ? <Text style={{ color: colors.text, fontFamily: FONT }}>{card.email}</Text> : null}
            </>
          )}
          {card.notes ? <Text style={{ color: colors.muted, fontFamily: FONT }}>{card.notes}</Text> : null}
        </View>
      ) : null}
      {card.kind === 'file' && card.url ? (
        <Pressable onPress={() => onOpenFile?.(src(card.url))} style={{ backgroundColor: theme === 'dark' ? '#C6F432' : '#111', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: theme === 'dark' ? '#0A1628' : '#fff', fontFamily: FONT_BOLD }}>Open file</Text>
        </Pressable>
      ) : null}
    </ChatSheet>
  );
}

export function StagePicker({
  stages,
  selectedId,
  onSelect,
  theme,
}: {
  stages: Array<{ id: string; name?: string | null; status?: string | null; order?: number | null }>;
  selectedId?: string;
  onSelect: (id: string) => void;
  theme?: ChatTheme;
}) {
  const colors = palette(theme);
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.muted, fontFamily: FONT_MED }}>Stage</Text>
      {stages.map((stage, index) => {
        const open = stage.status === 'in_progress';
        const selected = stage.id === selectedId;
        const label = stage.status === 'completed' || stage.status === 'complete'
          ? 'Completed · locked'
          : stage.status === 'pending_homeowner_approval'
            ? 'Sent for approval · locked'
            : stage.status === 'in_progress'
              ? 'In progress'
              : 'Not started · locked';
        return (
          <Pressable
            key={stage.id}
            disabled={!open}
            onPress={() => onSelect(stage.id)}
            style={{
              borderWidth: selected ? 2 : 1,
              borderColor: selected ? '#C6F432' : theme === 'dark' ? '#2A4A73' : '#e5e7eb',
              borderRadius: 14,
              padding: 12,
              backgroundColor: colors.card,
              opacity: open ? 1 : 0.55,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Text style={{ flex: 1, color: colors.text, fontFamily: FONT_MED }}>
              Stage {stage.order || index + 1} · {stage.name || 'Stage'}
            </Text>
            <Text style={{ color: open ? '#0A1628' : colors.muted, backgroundColor: open ? '#C6F432' : 'transparent', overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, fontFamily: FONT_MED, fontSize: 12 }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
