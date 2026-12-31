// Export shared UI components
export { default as ImageCarousel } from './components/ImageCarousel';
export { default as VerificationCodeStep } from './components/VerificationCodeStep';
export {
  keepCodeDigits,
  isNigerianLocalNumber,
  sendButtonLabel,
  destinationLine,
  codeScreenLine,
} from './components/verification-code';
export { default as JobChatRoom } from './job-chat/JobChatRoom';
export type { JobChatClient } from './job-chat/JobChatRoom';
export { useChatPresence } from './job-chat/useChatPresence';
export type { PresenceAdapters } from './job-chat/useChatPresence';
export { GroupChatRoom } from './job-chat/group-chat-room';
export type { GroupChatMessage, GroupMember, GroupSwitcherChat } from './job-chat/group-chat-room';
export {
  AttachSheet,
  ChatBubble,
  ChatComposer,
  ChatFile,
  ChatHeader,
  ChatPhoto,
  ChatScreen,
  ChatSheet,
  ChatSystem,
  ContactBlock,
  ContractorSwitcher,
  DashboardIconButton,
  NextStepCard,
  ScopeCard,
  SheetField,
  SheetRow,
  TalkIconButton,
  clockLabel,
  dayLabel,
  scopeHasContent,
  LocationCard,
  LocationShareSheet,
  ItemCard,
  ItemDetailSheet,
  cardFromChatMessage,
  StagePicker,
  GroupAvatar,
  GroupContactBanner,
  GroupMemberChips,
  SenderLabel,
} from './job-chat/chat-chrome';

