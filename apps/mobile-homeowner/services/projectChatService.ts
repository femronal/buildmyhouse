import { api } from '@/lib/api';

export const projectChatService = {
  list: (projectId: string) => api.get(`/projects/${projectId}/contractor-chats`),
  open: (projectId: string, contractorId?: string) =>
    api.get(`/projects/${projectId}/contractor-chats/open${contractorId ? `?contractorId=${encodeURIComponent(contractorId)}` : ''}`),
  openGroup: (projectId: string, groupId: string) =>
    api.get(`/projects/${projectId}/groups/${encodeURIComponent(groupId)}`),
  dashboard: (projectId: string, contractorId: string) =>
    api.get(`/projects/${projectId}/scopes/${contractorId}/dashboard`),
  saveScope: (contractorId: string, body: unknown) => api.post(`/project-contractors/${contractorId}/scope`, body),
  generateScope: (contractorId: string) => api.post(`/project-contractors/${contractorId}/scope/generate`, {}),
  suggestScope: (contractorId: string, body: unknown) => api.post(`/project-contractors/${contractorId}/scope/suggest`, body),
  approveScope: (contractorId: string) => api.post(`/project-contractors/${contractorId}/scope/approve`, {}),
  requestScopeChanges: (contractorId: string) => api.post(`/project-contractors/${contractorId}/scope/changes`, {}),
  talk: (projectId: string) => api.get(`/projects/${projectId}/talk`),
  sendTalk: (projectId: string, content: string, type: 'text' | 'image' | 'file' = 'text') => api.post(`/projects/${projectId}/talk`, { content, type }),
  askAddContractor: (projectId: string, note?: string) => api.post(`/projects/${projectId}/talk/add-contractor`, { note }),
  stageDisputes: (projectId: string) => api.get(`/projects/${projectId}/stage-disputes`),
};
