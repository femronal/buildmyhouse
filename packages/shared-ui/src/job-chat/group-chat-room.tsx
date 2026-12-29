import { type ReactNode, useEffect, useRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import {
  AttachSheet,
  ChatBubble,
  ChatComposer,
  ChatFile,
  ChatHeader,
  ChatPhoto,
  ChatScreen,
  ChatSystem,
  ContactBlock,
  ContractorSwitcher,
  GroupContactBanner,
  GroupMemberChips,
  LocationCard,
  LocationShareSheet,
  SenderLabel,
  TalkIconButton,
  clockLabel,
  dayLabel,
  type ChatTheme,
} from './chat-chrome';
import { Users } from 'lucide-react-native';

export type GroupMember = { id: string; name?: string; role?: string; pictureUrl?: string | null };
export type GroupChatMessage = {
  id: string;
  senderId: string;
  content: string;
  type?: string;
  payload?: Record<string, unknown> | null;
  createdAt: string;
  sender?: { id: string; fullName?: string } | null;
};
export type GroupSwitcherChat = {
  id: string;
  name?: string;
  role?: string;
  unreadCount?: number;
  pictureUrl?: string | null;
  kind?: string;
};

export function GroupRemovedScreen({
  theme = 'light',
  paddingTop,
  name,
  projectName,
  onBack,
  onTalk,
}: {
  theme?: ChatTheme;
  paddingTop: number;
  name: string;
  projectName?: string;
  onBack: () => void;
  onTalk: () => void;
}) {
  const dark = theme === 'dark';
  return (
    <View style={{ flex: 1, backgroundColor: dark ? '#0A1628' : '#fff' }}>
      <ChatHeader
        theme={theme}
        paddingTop={paddingTop}
        name={name}
        role={`Group${projectName ? ` · ${projectName}` : ''}`}
        group
        onBack={onBack}
      />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: dark ? '#1E3A5F' : '#F3F4F6', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
          <Users size={32} color={dark ? '#C6F432' : '#111'} />
        </View>
        <Text style={{ color: dark ? '#fff' : '#111', fontSize: 24, fontFamily: 'Poppins_700Bold', textAlign: 'center', marginBottom: 12 }}>
          You are no longer in this group
        </Text>
        <Text style={{ color: dark ? '#CBD5E1' : '#525252', fontSize: 15, lineHeight: 22, fontFamily: 'Poppins_400Regular', textAlign: 'center', marginBottom: 24 }}>
          BuildMyHouse removed you from {name}. Your private chat with the homeowner is still open.
        </Text>
        <Pressable onPress={onTalk} style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 48, paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#111', fontFamily: 'Poppins_700Bold' }}>Talk to BuildMyHouse</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function GroupChatRoom({
  theme = 'light',
  paddingTop,
  loading,
  missing,
  name,
  memberCount,
  projectName,
  members,
  messages,
  currentUserId,
  contactsOpen,
  readOnly,
  closed,
  draft,
  onDraft,
  onSend,
  sending,
  blocked,
  onEditBlocked,
  notice,
  onBack,
  onTalk,
  switcherChats,
  selectedSwitcherId,
  onSelectChat,
  desktop,
  sheet,
  onOpenSheet,
  onCloseSheet,
  onPhoto,
  onVideo,
  onFile,
  locationOpen,
  onOpenLocation,
  onCloseLocation,
  onSendLocation,
  resolveUrl,
  footerNote,
  messageId,
  headerRight,
}: {
  theme?: ChatTheme;
  paddingTop: number;
  loading?: boolean;
  missing?: string;
  name: string;
  memberCount: number;
  projectName?: string;
  members: GroupMember[];
  messages: GroupChatMessage[];
  currentUserId?: string;
  contactsOpen?: boolean;
  readOnly?: boolean;
  closed?: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  blocked?: string;
  onEditBlocked: () => void;
  notice?: string;
  onBack: () => void;
  onTalk?: () => void;
  switcherChats?: GroupSwitcherChat[];
  selectedSwitcherId?: string;
  onSelectChat?: (id: string) => void;
  desktop?: boolean;
  sheet?: boolean;
  onOpenSheet: () => void;
  onCloseSheet: () => void;
  onPhoto: () => void;
  onVideo: () => void;
  onFile: () => void;
  locationOpen?: boolean;
  onOpenLocation: () => void;
  onCloseLocation: () => void;
  onSendLocation: (content: string, payload: Record<string, unknown>) => void;
  resolveUrl: (url: string) => string;
  footerNote?: string;
  messageId?: string;
  headerRight?: ReactNode;
}) {
  const scrollRef = useRef<ScrollView>(null);
  const cardY = useRef<Record<string, number>>({});
  const dark = theme === 'dark';
  const roleById = Object.fromEntries(members.map((member) => [member.id, member]));

  useEffect(() => {
    if (!messages.length) return;
    if (messageId && cardY.current[messageId] != null) {
      setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, cardY.current[messageId] - 24), animated: true }), 80);
      return;
    }
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [messages.length, messageId]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: dark ? '#0A1628' : '#fff' }}>
        <ChatHeader theme={theme} paddingTop={paddingTop} name="Group" group onBack={onBack} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={dark ? '#C6F432' : '#111'} />
          <Text style={{ color: dark ? '#CBD5E1' : '#525252', marginTop: 12, fontFamily: 'Poppins_400Regular' }}>Loading group...</Text>
        </View>
      </View>
    );
  }

  if (missing) {
    return (
      <View style={{ flex: 1, backgroundColor: dark ? '#0A1628' : '#fff' }}>
        <ChatHeader theme={theme} paddingTop={paddingTop} name="Group" group onBack={onBack} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
          <Text style={{ color: dark ? '#CBD5E1' : '#525252', textAlign: 'center', fontFamily: 'Poppins_400Regular' }}>{missing}</Text>
        </View>
      </View>
    );
  }

  const switcher = switcherChats && onSelectChat ? (
    <ContractorSwitcher
      chats={switcherChats}
      selectedId={selectedSwitcherId}
      desktop={desktop}
      onSelect={onSelectChat}
      theme={theme}
    />
  ) : null;

  let lastDay = '';

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: dark ? '#0A1628' : '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ChatScreen theme={theme}>
        <ChatHeader
          theme={theme}
          paddingTop={paddingTop}
          name={name}
          role={`Group · ${memberCount} member${memberCount === 1 ? '' : 's'}${projectName ? ` · ${projectName}` : ''}`}
          group
          onBack={onBack}
          right={headerRight || (onTalk ? <TalkIconButton theme={theme} onPress={onTalk} /> : null)}
        />
        {!desktop ? switcher : null}
        <GroupMemberChips members={members} theme={theme} />
        <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column' }}>
          {desktop ? switcher : null}
          <View style={{ flex: 1 }}>
            <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
              {messages.map((msg) => {
                const day = dayLabel(msg.createdAt);
                const showDay = Boolean(day && day !== lastDay);
                if (showDay) lastDay = day;
                const mine = msg.senderId === currentUserId;
                const person = roleById[msg.senderId];
                const senderName = person?.name || msg.sender?.fullName;
                const senderRole = person?.role;
                const body = (() => {
                  if (msg.type === 'system' && msg.content.includes('while you were out')) {
                    return (
                      <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: dark ? '#334155' : '#D1D5DB', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 }}>
                        <Text style={{ textAlign: 'center', color: dark ? '#94A3B8' : '#737373', fontSize: 13, fontFamily: 'Poppins_400Regular' }}>{msg.content}</Text>
                      </View>
                    );
                  }
                  if (msg.type === 'system') return <ChatSystem theme={theme} text={msg.content} />;
                  if (msg.type === 'image') return <ChatPhoto uri={resolveUrl(msg.content)} mine={mine} />;
                  if (msg.type === 'location') return <LocationCard theme={theme} payload={msg.payload as any} content={msg.content} mine={mine} directions={dark} />;
                  if (msg.type === 'file') {
                    return (
                      <ChatFile
                        theme={theme}
                        mine={mine}
                        label={msg.content.includes('video') || msg.content.endsWith('.mp4') ? 'Open video' : 'Open document'}
                        onPress={() => { void Linking.openURL(resolveUrl(msg.content)); }}
                      />
                    );
                  }
                  return <ChatBubble theme={theme} mine={mine} text={msg.content} time={clockLabel(msg.createdAt)} />;
                })();
                return (
                  <View
                    key={msg.id}
                    onLayout={(event) => {
                      cardY.current[msg.id] = event.nativeEvent.layout.y;
                    }}
                    style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '100%' }}
                  >
                    {showDay ? <ChatSystem theme={theme} text={day} /> : null}
                    {!mine && msg.type !== 'system' ? <SenderLabel name={senderName} role={senderRole} theme={theme} /> : null}
                    {body}
                  </View>
                );
              })}
            </ScrollView>
            {!contactsOpen ? <GroupContactBanner theme={theme} /> : null}
            {notice ? <Text style={{ color: dark ? '#FCA5A5' : '#a32d2d', paddingHorizontal: 12, paddingBottom: 6, fontFamily: 'Poppins_400Regular' }}>{notice}</Text> : null}
            {blocked ? <ContactBlock message={blocked} onEdit={onEditBlocked} /> : null}
            {footerNote ? (
              <Text style={{ color: dark ? '#94A3B8' : '#737373', textAlign: 'center', paddingHorizontal: 16, paddingBottom: 6, fontFamily: 'Poppins_400Regular', fontSize: 12 }}>
                {footerNote}
              </Text>
            ) : null}
            {readOnly ? (
              <Text style={{ color: dark ? '#CBD5E1' : '#525252', textAlign: 'center', padding: 16, fontFamily: 'Poppins_400Regular' }}>
                {closed ? 'This group is closed.' : 'You can read this group. Members send the messages.'}
              </Text>
            ) : (
              <ChatComposer
                theme={theme}
                value={draft}
                onChange={onDraft}
                onSend={onSend}
                onAttach={onOpenSheet}
                sending={sending}
                placeholder="Write a message"
              />
            )}
          </View>
        </View>
        {sheet ? (
          <AttachSheet
            theme={theme}
            onClose={onCloseSheet}
            onPhoto={onPhoto}
            onVideo={onVideo}
            onLocation={onOpenLocation}
            onFile={onFile}
          />
        ) : null}
        {locationOpen ? (
          <LocationShareSheet theme={theme} onClose={onCloseLocation} onSend={onSendLocation} />
        ) : null}
      </ChatScreen>
    </KeyboardAvoidingView>
  );
}
