import { type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

const FONT = 'Poppins_400Regular';
const FONT_MED = 'Poppins_600SemiBold';
const FONT_BOLD = 'Poppins_700Bold';

export function scopeHasContent(scope?: { title?: string | null; scope?: string | null; stages?: unknown[] | null } | null) {
  if (!scope) return false;
  const title = String(scope.title || '').trim();
  const body = String(scope.scope || '').trim();
  const stages = Array.isArray(scope.stages) ? scope.stages : [];
  return Boolean(title || body || stages.length);
}

export function ChatScreen({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, backgroundColor: '#fff', position: 'relative' }}>{children}</View>;
}

export function ChatHeader({
  paddingTop,
  name,
  role,
  pictureUrl,
  onBack,
  right,
}: {
  paddingTop: number;
  name: string;
  role?: string;
  pictureUrl?: string | null;
  onBack: () => void;
  right?: ReactNode;
}) {
  return (
    <View style={{ paddingTop, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#eee', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 28, lineHeight: 30, color: '#111', fontFamily: FONT }}>‹</Text>
      </Pressable>
      {pictureUrl ? (
        <Image source={{ uri: pictureUrl }} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#eee' }} />
      ) : (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#eee', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONT_BOLD, color: '#111' }}>{(name || '?').slice(0, 1)}</Text>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontFamily: FONT_BOLD, fontSize: 16, color: '#111' }}>{name}</Text>
        {role ? <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 12, color: '#525252', marginTop: 1 }}>{role}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function TalkIconButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Talk to BuildMyHouse"
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#f3f4f6', alignItems: 'center', justifyContent: 'center' }}
      {...(Platform.OS === 'web' ? ({ title: 'Talk to BuildMyHouse' } as object) : null)}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H11l-4 3.2V15H7.5A2.5 2.5 0 0 1 5 12.5v-6Z" fill="none" stroke="#111" strokeWidth={1.8} strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}

export function DashboardIconButton({ onPress, progress }: { onPress: () => void; progress?: number | null }) {
  const pct = Math.max(0, Math.min(100, Number(progress) || 0));
  const radius = 5.2;
  const circ = 2 * Math.PI * radius;
  const dash = (pct / 100) * circ;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open project dashboard"
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#f3f4f6', alignItems: 'center', justifyContent: 'center' }}
      {...(Platform.OS === 'web' ? ({ title: 'Open project dashboard' } as object) : null)}
    >
      <Svg width={22} height={22} viewBox="0 0 24 24">
        <Path d="M4.5 11.2 12 5l7.5 6.2V19a1 1 0 0 1-1 1h-4.2v-5.2H9.7V20H5.5a1 1 0 0 1-1-1v-7.8Z" fill="none" stroke="#111" strokeWidth={1.7} strokeLinejoin="round" />
        <Circle cx={12} cy={13.2} r={radius} fill="none" stroke="#e5e7eb" strokeWidth={1.8} />
        <Circle cx={12} cy={13.2} r={radius} fill="none" stroke="#C6F432" strokeWidth={1.8} strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" transform="rotate(-90 12 13.2)" />
      </Svg>
      {progress != null ? (
        <View style={{ position: 'absolute', right: -2, bottom: -2, minWidth: 18, height: 14, borderRadius: 7, backgroundColor: '#111', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
          <Text style={{ color: '#C6F432', fontSize: 8, fontFamily: FONT_BOLD }}>{Math.round(pct)}%</Text>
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
}: {
  chats: Array<{ id: string; name?: string; role?: string; unreadCount?: number; pictureUrl?: string | null }>;
  selectedId?: string;
  desktop?: boolean;
  onSelect: (id: string) => void;
}) {
  if (chats.length < 2) return null;
  return (
    <ScrollView
      horizontal={!desktop}
      style={desktop ? { width: 220, borderRightWidth: 1, borderRightColor: '#eee', flexGrow: 0 } : { flexGrow: 0, maxHeight: 64 }}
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
              backgroundColor: active ? '#111' : '#f3f4f6',
              gap: 8,
            }}
          >
            {chat.pictureUrl ? (
              <Image source={{ uri: chat.pictureUrl }} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#ddd' }} />
            ) : (
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: active ? '#333' : '#e5e7eb', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: FONT_BOLD, fontSize: 12, color: active ? '#fff' : '#111' }}>{(chat.name || '?').slice(0, 1)}</Text>
              </View>
            )}
            <View>
              <Text numberOfLines={1} style={{ fontFamily: FONT_MED, fontSize: 13, color: active ? '#fff' : '#111', maxWidth: 120 }}>{chat.name || chat.role}</Text>
              <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 11, color: active ? '#d4d4d4' : '#525252' }}>{chat.role}</Text>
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
}: {
  mine?: boolean;
  text: string;
  time?: string;
  receipt?: string;
}) {
  return (
    <View style={{ maxWidth: '80%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, alignSelf: mine ? 'flex-end' : 'flex-start', backgroundColor: mine ? '#111' : '#f3f4f6' }}>
      <Text style={{ color: mine ? '#fff' : '#111', fontSize: 16, fontFamily: FONT, lineHeight: 22 }}>{text}</Text>
      {time || receipt ? (
        <Text style={{ color: mine ? '#d4d4d4' : '#737373', fontSize: 11, marginTop: 4, textAlign: 'right', fontFamily: FONT }}>
          {[time, receipt].filter(Boolean).join('  ')}
        </Text>
      ) : null}
    </View>
  );
}

export function ChatPhoto({ uri, mine }: { uri: string; mine?: boolean }) {
  return <Image source={{ uri }} style={{ width: 180, height: 140, borderRadius: 12, backgroundColor: '#eee', alignSelf: mine ? 'flex-end' : 'flex-start' }} />;
}

export function ChatSystem({ text }: { text: string }) {
  return <Text style={{ textAlign: 'center', color: '#737373', fontSize: 13, fontFamily: FONT }}>{text}</Text>;
}

export function ChatFile({ label, mine, onPress }: { label: string; mine?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ maxWidth: '80%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, alignSelf: mine ? 'flex-end' : 'flex-start', backgroundColor: mine ? '#111' : '#f3f4f6' }}>
      <Text style={{ color: mine ? '#fff' : '#111', fontSize: 16, fontFamily: FONT }}>{label}</Text>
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
}: {
  kicker?: string;
  title?: string | null;
  body?: string | null;
  stages?: Array<{ name?: string; amount?: number }>;
  showActions?: boolean;
  onApprove?: () => void;
  onChanges?: () => void;
}) {
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: '#eee', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, gap: 8, backgroundColor: '#fff' }}>
      {kicker ? <Text style={{ color: '#16A34A', fontSize: 12, fontFamily: FONT_BOLD, letterSpacing: 0.4 }}>{kicker}</Text> : null}
      {title ? <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, color: '#111' }}>{title}</Text> : null}
      {body ? <Text style={{ color: '#111', lineHeight: 20, fontFamily: FONT }}>{body}</Text> : null}
      {(stages || []).map((stage, index) => (
        <View key={`${stage.name}-${index}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ flex: 1, color: '#111', fontFamily: FONT }}>{stage.name}</Text>
          <Text style={{ color: '#111', fontFamily: FONT_MED }}>₦{Number(stage.amount || 0).toLocaleString('en-NG')}</Text>
        </View>
      ))}
      {showActions ? (
        <View style={{ gap: 8 }}>
          <Pressable onPress={onApprove} style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#111', fontFamily: FONT_BOLD }}>Approve</Text>
          </Pressable>
          <Pressable onPress={onChanges} style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#111', fontFamily: FONT }}>Ask for changes</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export function NextStepCard({ title, line, action, onPress }: { title: string; line?: string; action: string; onPress: () => void }) {
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: '#eee', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, gap: 8 }}>
      <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, color: '#111' }}>{title}</Text>
      {line ? <Text style={{ color: '#525252', fontFamily: FONT }}>{line}</Text> : null}
      <Pressable onPress={onPress} style={{ backgroundColor: '#111', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontFamily: FONT_BOLD }}>{action}</Text>
      </Pressable>
    </View>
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

export function ChatComposer({
  value,
  onChange,
  onSend,
  onAttach,
  sending,
  placeholder = 'Message',
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onAttach?: () => void;
  sending?: boolean;
  placeholder?: string;
}) {
  return (
    <View nativeID="project-chat-composer" style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderTopWidth: 1, borderTopColor: '#eee', backgroundColor: '#fff' }}>
      {onAttach ? (
        <Pressable accessibilityLabel="Attach" onPress={onAttach} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#f3f4f6', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 22, lineHeight: 24, color: '#111' }}>+</Text>
        </Pressable>
      ) : null}
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#737373"
        onSubmitEditing={onSend}
        style={{ flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: '#f3f4f6', paddingHorizontal: 14, fontSize: 16, fontFamily: FONT, color: '#111' }}
      />
      <Pressable disabled={sending} onPress={onSend} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#111', alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.4 : 1 }}>
        <Text style={{ color: '#fff', fontSize: 18 }}>↑</Text>
      </Pressable>
    </View>
  );
}

export function ChatSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', zIndex: 30 }}>
      <Pressable onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)' }} />
      <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 10, maxHeight: '92%' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, flex: 1 }}>{title}</Text>
          <Pressable onPress={onClose} style={{ backgroundColor: '#F3F4F6', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
            <Text style={{ color: '#525252', fontFamily: FONT_MED }}>Close</Text>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 10 }}>
          {children}
        </ScrollView>
      </View>
    </View>
  );
}

export function AttachSheet({
  onClose,
  onPhoto,
  onVideo,
  onFile,
}: {
  onClose: () => void;
  onPhoto: () => void;
  onVideo: () => void;
  onFile: () => void;
}) {
  return (
    <ChatSheet title="Send" onClose={onClose}>
      <Pressable onPress={onPhoto} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' }}>
        <Text style={{ fontSize: 16, fontFamily: FONT_BOLD }}>Photo</Text>
        <Text style={{ color: '#525252', marginTop: 2, fontFamily: FONT }}>Camera or gallery</Text>
      </Pressable>
      <Pressable onPress={onVideo} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' }}>
        <Text style={{ fontSize: 16, fontFamily: FONT_BOLD }}>Video</Text>
        <Text style={{ color: '#525252', marginTop: 2, fontFamily: FONT }}>A short clip</Text>
      </Pressable>
      <Pressable onPress={onFile} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' }}>
        <Text style={{ fontSize: 16, fontFamily: FONT_BOLD }}>Document</Text>
        <Text style={{ color: '#525252', marginTop: 2, fontFamily: FONT }}>A PDF or a quote</Text>
      </Pressable>
    </ChatSheet>
  );
}

export function SheetRow({ title, hint, onPress }: { title: string; hint?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' }}>
      <Text style={{ fontSize: 16, fontFamily: FONT_BOLD, color: '#111' }}>{title}</Text>
      {hint ? <Text style={{ color: '#525252', marginTop: 2, fontFamily: FONT }}>{hint}</Text> : null}
    </Pressable>
  );
}

export function SheetField({
  value,
  onChange,
  placeholder,
  keyboardType,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad';
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor="#737373"
      keyboardType={keyboardType}
      style={{ borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, minHeight: 44, paddingHorizontal: 12, fontSize: 16, fontFamily: FONT, color: '#111' }}
    />
  );
}

export function clockLabel(value?: string) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
