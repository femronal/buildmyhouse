export function projectChatHref(projectId: string, contractorId?: string, messageId?: string) {
  const id = encodeURIComponent(projectId);
  const chat = contractorId
    ? `/chat?projectId=${id}&contractorId=${encodeURIComponent(contractorId)}`
    : `/chat?projectId=${id}`;
  return messageId ? `${chat}&messageId=${encodeURIComponent(messageId)}` : chat;
}

export function projectGroupChatHref(projectId: string, groupId: string, messageId?: string) {
  const chat = `/chat?projectId=${encodeURIComponent(projectId)}&groupId=${encodeURIComponent(groupId)}`;
  return messageId ? `${chat}&messageId=${encodeURIComponent(messageId)}` : chat;
}

export function projectDashboardHref(projectId: string, contractorId?: string) {
  const id = encodeURIComponent(projectId);
  if (contractorId) return `/dashboard?projectId=${id}&contractorId=${encodeURIComponent(contractorId)}`;
  return `/dashboard?projectId=${id}`;
}

export function talkToBuildMyHouseHref(projectId: string, contractorId?: string) {
  const chat = `/talk-to-buildmyhouse?projectId=${encodeURIComponent(projectId)}`;
  return contractorId ? `${chat}&contractorId=${encodeURIComponent(contractorId)}` : chat;
}
