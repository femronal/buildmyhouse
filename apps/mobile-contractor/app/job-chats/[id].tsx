import { useLocalSearchParams } from 'expo-router';
import JobChatRoom from '@/components/job-chat/JobChatRoom';

export default function SignedInJobChatScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  return <JobChatRoom jobId={String(params.id || '')} />;
}
