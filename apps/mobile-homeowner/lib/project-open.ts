export function projectChatHref(projectId: string, contractorId?: string) {
  const id = encodeURIComponent(projectId);
  if (contractorId) return `/chat?projectId=${id}&contractorId=${encodeURIComponent(contractorId)}`;
  return `/chat?projectId=${id}`;
}

export function projectDashboardHref(projectId: string, contractorId?: string) {
  const id = encodeURIComponent(projectId);
  if (contractorId) return `/dashboard?projectId=${id}&contractorId=${encodeURIComponent(contractorId)}`;
  return `/dashboard?projectId=${id}`;
}

export function talkToBuildMyHouseHref(projectId: string) {
  return `/talk-to-buildmyhouse?projectId=${encodeURIComponent(projectId)}`;
}
