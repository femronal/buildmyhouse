import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Modal, Linking } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Bell, Briefcase, Clock, Users, ChevronRight, ChevronDown, ChevronUp, MessageCircle, FileText, User, AlertCircle, X, Trash2, DollarSign, Check, Home, Landmark, Package, Camera } from "lucide-react-native";
import { useState, useMemo, useEffect, useCallback } from "react";
import { usePendingRequests, useGCEarnings, useContractorHomeNextSteps } from "../../hooks/useGC";
import { useUnpaidProjects, useDeleteProject } from "../../hooks/useProjects";
import { useUnreadCount } from "@/hooks/useNotifications";
import { useUserConversations } from "../../hooks/useChat";
import { useAppAlert } from "../../components/AppAlertProvider";
import { useGCProfile } from "@/hooks/useGCProfile";
import { useBankAccounts } from "@/hooks/useBankAccounts";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useResponsivePadding } from "@/lib/responsive-layout";
import { needsContractorIntroOnboarding } from "@/lib/onboarding";
import { api } from "@/lib/api";
import { InviteClientSheet } from "@/components/InviteClientSheet";
import { buildGcWhatsAppSupportUrl } from "@/lib/whatsapp-support";
import {
  actionLabel,
  finishedLabel,
  hasLimeAction,
  homeLoadState,
  jobChatChip,
  moneyLine,
  quietLink,
  showsBankCard,
  stageLabel,
  stageSegments,
  stepText,
  type HomeJob,
  type StageSegment,
} from "@/lib/gc-home";

const shortName = (fullName?: string | null) => {
  const full = String(fullName || '').trim();
  if (!full) return '';
  const [first, last] = full.split(/\s+/);
  return last ? `${first} ${last[0]}.` : first;
};

const SEGMENT_COLOR: Record<StageSegment, string> = {
  complete: '#CBD5E1',
  action: '#C6F432',
  other: '#64748B',
  paused: '#F59E0B',
  later: '#0A1628',
};

function HouseMark({ size = 14, color = '#C6F432' }: { size?: number; color?: string }) {
  return <Home size={size} color={color} strokeWidth={2.2} />;
}

function EmptyHouse() {
  return (
    <View style={{ width: 92, height: 78, alignItems: 'center', justifyContent: 'flex-end', marginBottom: 16 }}>
      <View style={{ width: 0, height: 0, borderLeftWidth: 34, borderRightWidth: 34, borderBottomWidth: 26, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#C6F432' }} />
      <View style={{ width: 52, height: 40, borderWidth: 3, borderColor: '#E2E8F0', borderTopWidth: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Check size={22} color="#C6F432" strokeWidth={3} />
      </View>
    </View>
  );
}

function ActionIcon({ job }: { job: HomeJob }) {
  const label = actionLabel(job) || '';
  if (/bank/i.test(label)) return <Landmark size={18} color="#0A1628" strokeWidth={2.2} />;
  if (/material/i.test(label)) return <Package size={18} color="#0A1628" strokeWidth={2.2} />;
  if (/proof|photo/i.test(label)) return <Camera size={18} color="#0A1628" strokeWidth={2.2} />;
  if (/team/i.test(label)) return <Users size={18} color="#0A1628" strokeWidth={2.2} />;
  return <FileText size={18} color="#0A1628" strokeWidth={2.2} />;
}

export default function GCDashboardScreen() {
  const router = useRouter();
  const introParams = useLocalSearchParams<{ listingIntro?: string | string[] }>();
  const listingIntro = (Array.isArray(introParams.listingIntro) ? introParams.listingIntro[0] : introParams.listingIntro) === '1';
  const [showListingIntro, setShowListingIntro] = useState(false);
  const [listingIntroDismissed, setListingIntroDismissed] = useState(false);
  const [showInviteClient, setShowInviteClient] = useState(false);
  const [listingCount, setListingCount] = useState(0);
  const { horizontalPad, headerPaddingTop, scrollBottomPadding } =
    useResponsivePadding("stackBottomNav");
  const { showAlert } = useAppAlert();
  const { data: profileData } = useGCProfile();
  const { data: bankAccounts = [] } = useBankAccounts();
  const { data: currentUser, isLoading: loadingCurrentUser, isError: currentUserError } = useCurrentUser();
  const isAuthenticated = !!currentUser?.id;
  const { data: unreadData } = useUnreadCount(isAuthenticated);
  const notificationUnreadCount = unreadData?.unreadCount ?? 0;
  const [showUnpaidModal, setShowUnpaidModal] = useState(false);
  const [selectedUnpaidProject, setSelectedUnpaidProject] = useState<any | null>(null);
  const [showPausedModal, setShowPausedModal] = useState(false);
  const [selectedPausedProject, setSelectedPausedProject] = useState<any | null>(null);
  const [showAuthPromptModal, setShowAuthPromptModal] = useState(false);
  const [finishedOpen, setFinishedOpen] = useState(false);
  const deleteProjectMutation = useDeleteProject();

  useEffect(() => {
    if (loadingCurrentUser || currentUserError) return;
    if (!currentUser?.id) {
      router.replace('/');
      return;
    }
    if (needsContractorIntroOnboarding(currentUser)) {
      router.replace('/contractor/onboarding');
    }
  }, [currentUser, currentUserError, loadingCurrentUser, router]);

  useEffect(() => {
    if (!listingIntro || loadingCurrentUser || !currentUser) return;
    if ((currentUser as { listingManagementIntroSeenAt?: string | null }).listingManagementIntroSeenAt) return;
    const timer = setTimeout(() => setShowListingIntro(true), 5000);
    void api.get('/artisans/my-listings').then((rows) => setListingCount(Array.isArray(rows) ? rows.length : 0)).catch(() => setListingCount(0));
    return () => clearTimeout(timer);
  }, [listingIntro, loadingCurrentUser, currentUser]);

  useEffect(() => {
    if (loadingCurrentUser || !currentUser) return;
    const profile = currentUser as { hasClaimedListing?: boolean; inviteClientPromptSeenAt?: string | null; listingManagementIntroSeenAt?: string | null };
    if (!profile.hasClaimedListing || profile.inviteClientPromptSeenAt) return;
    const introPending = listingIntro && !listingIntroDismissed && !profile.listingManagementIntroSeenAt;
    if (introPending || showListingIntro) return;
    const delay = listingIntro ? 1000 : 3000;
    const timer = setTimeout(() => setShowInviteClient(true), delay);
    return () => clearTimeout(timer);
  }, [loadingCurrentUser, currentUser, listingIntro, listingIntroDismissed, showListingIntro]);

  const dismissListingIntro = async (openListings: boolean) => {
    setShowListingIntro(false);
    setListingIntroDismissed(true);
    try {
      await api.post('/artisans/my-listings/intro-seen', {});
    } catch {
      // The modal should still close if the acknowledgement cannot be saved yet.
    }
    if (openListings) router.push('/contractor/listings' as any);
  };
  
  const { data: pendingRequests = [] } = usePendingRequests();
  const { data: unpaidProjects = [] } = useUnpaidProjects();
  const { data: earnings = [], isLoading: loadingEarnings } = useGCEarnings();
  const {
    data: homeData,
    isLoading: loadingHome,
    isError: homeError,
    refetch: refetchHome,
  } = useContractorHomeNextSteps(isAuthenticated);
  const homeJobs = homeData?.jobs || [];
  const finishedJobs = homeData?.finished || [];
  const loadState = homeLoadState({ loading: loadingHome, error: homeError, jobs: homeJobs });

  useFocusEffect(
    useCallback(() => {
      if (isAuthenticated) void refetchHome();
    }, [isAuthenticated, refetchHome]),
  );
  
  const { data: conversations = [] } = useUserConversations(isAuthenticated);
  const totalUnreadCount = useMemo(() => {
    return conversations.reduce((sum: number, conv: any) => sum + (conv.unreadCount || 0), 0);
  }, [conversations]);

  const handleUnpaidProjectPress = (project: any) => {
    setSelectedUnpaidProject(project);
    setShowUnpaidModal(true);
  };

  const handleCloseModal = () => {
    setShowUnpaidModal(false);
    setSelectedUnpaidProject(null);
  };

  const handlePausedProjectPress = (project: any) => {
    setSelectedPausedProject(project);
    setShowPausedModal(true);
  };

  const handleDeleteSelectedUnpaidProject = async () => {
    if (!selectedUnpaidProject?.id) return;

    showAlert(
      'Delete Unpaid Project?',
      `This will permanently delete "${selectedUnpaidProject.name}".\n\nOnly do this if the homeowner has taken too long to pay. This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteProjectMutation.mutateAsync(selectedUnpaidProject.id);
              showAlert('Deleted', 'Project deleted successfully.', [{ text: 'OK' }]);
              handleCloseModal();
              void refetchHome();
            } catch (error: any) {
              showAlert('Delete Failed', error?.message || 'Failed to delete project. Please try again.', [
                { text: 'OK' },
              ]);
            }
          },
        },
      ],
    );
  };

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const displayName = shortName(profileData?.fullName) || 'there';

  const paidToYou = useMemo(
    () => earnings.reduce((sum, item) => sum + (Number(item.paidToYou ?? item.earned) || 0), 0),
    [earnings],
  );
  const leftOnThisJob = useMemo(
    () => earnings.reduce((sum, item) => sum + (Number(item.leftOnThisJob ?? item.pending) || 0), 0),
    [earnings],
  );

  const unpaidProjectFor = (job: HomeJob) => {
    const found = unpaidProjects.find((project: any) => project.id === job.projectId);
    if (found) return found;
    return {
      id: job.projectId,
      name: job.title,
      status: job.projectStatus,
      homeowner: { fullName: job.homeownerName },
      budget: 0,
      projectRequests: job.destination?.quoteId ? [{ id: job.destination.quoteId, status: 'accepted', stageId: null }] : [],
    };
  };

  const openJobChatOrProject = (job: HomeJob) => {
    if (job.destination?.path) {
      router.push(job.destination.path as any);
      return;
    }
    if (job.jobChatId) {
      router.push(`/job-chats/${job.jobChatId}` as any);
      return;
    }
    if (job.projectId) router.push(`/contractor/chat?projectId=${job.projectId}` as any);
  };

  const openHomeJob = (job: HomeJob, fromQuietLink = false) => {
    if (job.displayState === 'paused') {
      handlePausedProjectPress({ id: job.projectId, name: job.title });
      return;
    }
    if (job.projectStatus === 'inspection' && job.destination?.quoteId) {
      openJobChatOrProject(job);
      return;
    }
    if (job.unpaid && job.projectId) {
      const linkedChat = Boolean(job.jobChatId || job.type === 'job_chat');
      if (fromQuietLink && linkedChat) {
        openJobChatOrProject(job);
        return;
      }
      handleUnpaidProjectPress(unpaidProjectFor(job));
      return;
    }
    openJobChatOrProject(job);
  };

  const openWhatsAppHelp = () => {
    Linking.openURL(buildGcWhatsAppSupportUrl()).catch(() => {});
  };

  if (loadingCurrentUser || !isAuthenticated) {
    return (
      <View className="flex-1 bg-[#0A1628] justify-center items-center">
        <ActivityIndicator size="large" color="#C6F432" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#0A1628]">
      <View
        className="pb-4 flex-row items-center justify-between"
        style={{ paddingTop: headerPaddingTop, paddingHorizontal: horizontalPad }}
      >
        <View className="flex-1 min-w-0 mr-3">
          <Text className="text-slate-300 text-base" style={{ fontFamily: 'Poppins_500Medium' }}>
            {greeting} 👋
          </Text>
          <Text className="text-white text-3xl" style={{ fontFamily: 'Poppins_700Bold' }} numberOfLines={1}>
            {displayName}
          </Text>
          <TouchableOpacity onPress={() => router.push('/job-chats' as any)}>
            <Text className="text-[#C6F432] text-sm mt-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>Job chats</Text>
          </TouchableOpacity>
        </View>
        <View className="flex-row flex-shrink-0">
          <TouchableOpacity
            onPress={() => router.push('/contractor/chat')}
            accessibilityLabel="Messages"
            className="w-12 h-12 bg-[#1E3A5F] rounded-full items-center justify-center mr-2"
          >
            <MessageCircle size={22} color="#FFFFFF" strokeWidth={2} />
            {totalUnreadCount > 0 && (
              <View className="absolute -top-1 -right-1 w-5 h-5 bg-red-600 rounded-full items-center justify-center border-2 border-[#0A1628]">
                <Text className="text-white text-xs" style={{ fontFamily: 'Poppins_700Bold' }}>
                  {totalUnreadCount > 9 ? '9+' : totalUnreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/contractor/gc-notifications')}
            accessibilityLabel="Notifications"
            className="w-12 h-12 bg-[#1E3A5F] rounded-full items-center justify-center mr-2"
          >
            <Bell size={22} color="#FFFFFF" strokeWidth={2} />
            {notificationUnreadCount > 0 && (
              <View className="absolute -top-1 -right-1 w-5 h-5 bg-red-600 rounded-full items-center justify-center border-2 border-[#0A1628]">
                <Text className="text-white text-xs" style={{ fontFamily: 'Poppins_700Bold' }}>
                  {notificationUnreadCount > 9 ? '9+' : notificationUnreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              if (!isAuthenticated) {
                setShowAuthPromptModal(true);
                return;
              }
              router.push('/contractor/gc-profile');
            }}
            accessibilityLabel="Profile"
            className="w-12 h-12 bg-[#1E3A5F] rounded-full items-center justify-center"
          >
            <User size={22} color="#FFFFFF" strokeWidth={2} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: scrollBottomPadding,
          paddingHorizontal: horizontalPad,
        }}
      >
        {(profileData?.verified || homeJobs.some((job) => job.type === 'project')) && bankAccounts.length === 0 && !showsBankCard(homeJobs) ? (
          <TouchableOpacity
            onPress={() => router.push('/contractor/gc-profile')}
            className="mb-4 bg-white rounded-2xl p-4 border border-black"
          >
            <Text className="text-black text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
              Add your bank details so we can pay you
            </Text>
            <Text className="text-gray-700 text-base mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
              This is only needed after BuildMyHouse has approved you.
            </Text>
          </TouchableOpacity>
        ) : null}
        {pendingRequests.length > 0 ? (
          <TouchableOpacity
            onPress={() => router.push('/contractor/gc-requests')}
            accessibilityRole="button"
            accessibilityLabel={`${pendingRequests.length} new jobs waiting`}
            className="bg-amber-500 rounded-2xl px-5 mb-6 flex-row items-center"
            style={{ minHeight: 72 }}
          >
            <Text className="text-black text-3xl mr-3" style={{ fontFamily: 'Poppins_800ExtraBold' }}>
              {pendingRequests.length}
            </Text>
            <Text className="text-black text-base flex-1" style={{ fontFamily: 'Poppins_700Bold' }}>
              {pendingRequests.length === 1 ? 'New job waiting for you' : 'New jobs waiting for you'}
            </Text>
            <ChevronRight size={28} color="#000000" strokeWidth={2.5} />
          </TouchableOpacity>
        ) : null}

        <View className="flex-row items-end justify-between mb-3">
          <View>
            <Text className="text-white text-xl" style={{ fontFamily: 'Poppins_700Bold' }}>
              Do this next
            </Text>
            <View style={{ width: 42, height: 3, backgroundColor: '#C6F432', borderRadius: 99, marginTop: 6 }} />
          </View>
          <View className="flex-row items-center">
            <HouseMark />
            <Text className="text-slate-300 text-sm ml-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>BuildMyHouse</Text>
          </View>
        </View>
        {loadState === 'loading' ? (
          <View className="py-10 items-center mb-6">
            <ActivityIndicator size="large" color="#C6F432" />
          </View>
        ) : loadState === 'error' ? (
          <View className="bg-[#1E3A5F] rounded-2xl p-5 mb-6">
            <Text className="text-white text-base" style={{ fontFamily: 'Poppins_600SemiBold' }}>
              Could not load your jobs.
            </Text>
            <TouchableOpacity
              onPress={() => void refetchHome()}
              accessibilityRole="button"
              className="mt-4 bg-[#C6F432] rounded-2xl items-center justify-center"
              style={{ minHeight: 52 }}
            >
              <Text className="text-[#0A1628] text-base" style={{ fontFamily: 'Poppins_700Bold' }}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : loadState === 'empty' ? (
          <View className="bg-[#1E3A5F] rounded-2xl p-5 mb-6 items-center">
            <EmptyHouse />
            <Text className="text-white text-xl text-center" style={{ fontFamily: 'Poppins_700Bold' }}>
              No jobs need you right now.
            </Text>
            <Text className="text-slate-300 text-base mt-2 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
              {finishedJobs.length
                ? 'You can open your finished jobs below.'
                : 'New jobs and job chats will show up here when you need to do something.'}
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/job-chats' as any)}
              accessibilityRole="button"
              className="mt-4 bg-[#C6F432] rounded-2xl px-4 flex-row items-center justify-center self-stretch"
              style={{ minHeight: 52 }}
            >
              <MessageCircle size={18} color="#0A1628" strokeWidth={2.2} />
              <Text className="text-[#0A1628] text-base ml-2" style={{ fontFamily: 'Poppins_700Bold' }}>See job chats</Text>
            </TouchableOpacity>
          </View>
        ) : (
          homeJobs.map((job) => {
            const lime = hasLimeAction(job);
            const link = quietLink(job);
            const money = moneyLine(job.money);
            const segments = stageSegments(job);
            const chip = job.type === 'job_chat' ? jobChatChip(job) : stageLabel(job.stage);
            return (
              <View key={job.id} className="bg-[#1E3A5F] rounded-2xl p-4 mb-4">
                <TouchableOpacity onPress={() => openHomeJob(job)} accessibilityRole="button">
                  <Text className="text-white" style={{ fontFamily: 'Poppins_700Bold', fontSize: 23 }}>
                    {job.title}
                  </Text>
                  <Text className="text-slate-300 text-base mb-3" style={{ fontFamily: 'Poppins_500Medium' }}>
                    For {job.homeownerName || 'the homeowner'}
                  </Text>
                  {chip ? (
                    <View className="self-start bg-[#0A1628] rounded-full px-3 py-1.5 mb-3 flex-row items-center">
                      {job.type === 'job_chat' ? <MessageCircle size={13} color="#C6F432" strokeWidth={2.2} /> : <HouseMark size={13} />}
                      <Text className="text-slate-200 text-sm ml-1.5" style={{ fontFamily: 'Poppins_500Medium' }}>{chip}</Text>
                    </View>
                  ) : null}
                  {segments.length ? (
                    <View className="flex-row mb-3" style={{ gap: 6 }}>
                      {segments.map((segment, index) => (
                        <View key={`${job.id}-seg-${index}`} className="flex-1 rounded-full" style={{ height: 6, backgroundColor: SEGMENT_COLOR[segment] }} />
                      ))}
                    </View>
                  ) : null}
                  <Text className="text-white mb-3" style={{ fontFamily: 'Poppins_500Medium', fontSize: 16, lineHeight: 24 }}>
                    {stepText(job)}
                  </Text>
                </TouchableOpacity>
                {lime ? (
                  <TouchableOpacity
                    onPress={() => openHomeJob(job, true)}
                    accessibilityRole="button"
                    className="bg-[#C6F432] rounded-2xl px-4 flex-row items-center justify-center"
                    style={{ minHeight: 52 }}
                  >
                    <ActionIcon job={job} />
                    <Text className="text-[#0A1628] text-base ml-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                      {actionLabel(job)}
                    </Text>
                  </TouchableOpacity>
                ) : link ? (
                  <TouchableOpacity
                    onPress={() => openHomeJob(job, true)}
                    accessibilityRole="button"
                    className="self-end"
                    style={{ minHeight: 32, justifyContent: 'center' }}
                  >
                    <Text className="text-slate-200 text-base" style={{ fontFamily: 'Poppins_600SemiBold' }}>{link} ›</Text>
                  </TouchableOpacity>
                ) : null}
                {money ? (
                  <Text className="text-slate-300 mt-3" style={{ fontFamily: 'Poppins_500Medium', fontSize: 14 }}>
                    {money}
                  </Text>
                ) : null}
              </View>
            );
          })
        )}

        {finishedJobs.length ? (
          <View className="mb-6">
            <TouchableOpacity
              onPress={() => setFinishedOpen((open) => !open)}
              accessibilityRole="button"
              className="bg-[#1E3A5F] rounded-2xl px-4 flex-row items-center justify-between"
              style={{ minHeight: 52 }}
            >
              <View className="flex-row items-center">
                <Check size={16} color="#C6F432" strokeWidth={2.5} />
                <Text className="text-white text-base ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  {finishedLabel(finishedJobs.length)}
                </Text>
              </View>
              {finishedOpen ? <ChevronUp size={20} color="#E2E8F0" /> : <ChevronDown size={20} color="#E2E8F0" />}
            </TouchableOpacity>
            {finishedOpen ? finishedJobs.map((job) => (
              <TouchableOpacity
                key={job.id}
                onPress={() => openJobChatOrProject(job)}
                accessibilityRole="button"
                className="bg-[#1E3A5F] rounded-2xl px-4 py-3 mt-2 flex-row items-center"
              >
                <View className="flex-1">
                  <Text className="text-white text-base" style={{ fontFamily: 'Poppins_600SemiBold' }}>{job.title}</Text>
                  <Text className="text-slate-300 text-sm mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>For {job.homeownerName || 'the homeowner'}</Text>
                  {moneyLine(job.money) ? (
                    <Text className="text-slate-300 mt-1" style={{ fontFamily: 'Poppins_500Medium', fontSize: 14 }}>{moneyLine(job.money)}</Text>
                  ) : null}
                </View>
                <ChevronRight size={18} color="#E2E8F0" />
              </TouchableOpacity>
            )) : null}
          </View>
        ) : null}

        <Text className="text-white text-xl mb-3" style={{ fontFamily: 'Poppins_700Bold' }}>
          Your money
        </Text>
        <View className="flex-row mb-6">
          <TouchableOpacity
            onPress={() => router.push('/contractor/gc-earnings')}
            accessibilityRole="button"
            accessibilityLabel="Paid to you"
            className="flex-1 bg-[#1E3A5F] rounded-2xl p-4 mr-2"
            style={{ minHeight: 112 }}
          >
            <View className="flex-row items-center mb-3">
              <Check size={18} color="#4ADE80" strokeWidth={2.5} />
              <Text className="text-slate-300 text-base ml-2 flex-1" style={{ fontFamily: 'Poppins_500Medium' }}>
                Paid to you
              </Text>
            </View>
            {loadingEarnings ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text className="text-white text-xl" numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: 'Poppins_700Bold' }}>
                ₦{paidToYou.toLocaleString()}
              </Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/contractor/gc-earnings')}
            accessibilityRole="button"
            accessibilityLabel="Left on this job"
            className="flex-1 bg-[#1E3A5F] rounded-2xl p-4 ml-2"
            style={{ minHeight: 112 }}
          >
            <View className="flex-row items-center mb-3">
              <Clock size={18} color="#FBBF24" strokeWidth={2.5} />
              <Text className="text-slate-300 text-base ml-2 flex-1" style={{ fontFamily: 'Poppins_500Medium' }}>
                Left on this job
              </Text>
            </View>
            {loadingEarnings ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text className="text-white text-xl" numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: 'Poppins_700Bold' }}>
                ₦{leftOnThisJob.toLocaleString()}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={openWhatsAppHelp}
          accessibilityRole="button"
          accessibilityLabel="Help on WhatsApp"
          className="bg-green-500 rounded-full px-6 flex-row items-center justify-center self-center"
          style={{ minHeight: 64 }}
        >
          <MessageCircle size={20} color="#FFFFFF" strokeWidth={2.2} />
          <Text className="text-white text-base ml-2" style={{ fontFamily: 'Poppins_700Bold' }}>
            Help on WhatsApp
          </Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal
        visible={showUnpaidModal}
        transparent={true}
        animationType="fade"
        onRequestClose={handleCloseModal}
      >
        <View className="flex-1 bg-black/50 items-center justify-center" style={{ paddingHorizontal: horizontalPad }}>
          <View className="bg-[#1E3A5F] rounded-3xl p-6 w-full max-w-md border border-orange-600/50">
            <View className="items-center mb-4">
              <View className="w-16 h-16 bg-orange-600/20 rounded-full items-center justify-center mb-3">
                <AlertCircle size={32} color="#F59E0B" strokeWidth={2} />
              </View>
              <Text className="text-white text-xl text-center mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                Project Dashboard Unavailable
              </Text>
              <Text className="text-gray-300 text-sm text-center leading-5" style={{ fontFamily: 'Poppins_400Regular' }}>
                The project dashboard for &quot;{selectedUnpaidProject?.name || 'this project'}&quot; cannot be accessed at this time.
              </Text>
            </View>

            <View className="bg-orange-900/30 border border-orange-700/50 rounded-xl p-4 mb-6">
              <View className="flex-row items-start">
                <View className="mr-2 mt-0.5">
                  <Text className="text-orange-400 text-sm" style={{ fontFamily: 'Poppins_700Bold' }}>₦</Text>
                </View>
                <View className="flex-1">
                  <Text className="text-orange-300 text-sm leading-5" style={{ fontFamily: 'Poppins_500Medium' }}>
                    {selectedUnpaidProject?.status === 'inspection'
                      ? 'Inspect the property with the homeowner and agree the price. Submit that quote before they are asked to fund the project.'
                      : 'The invoice is in the homeowner’s email. Once they reply with a receipt and BuildMyHouse confirms that payment, you can open the project dashboard.'}
                  </Text>
                </View>
              </View>
            </View>

            {selectedUnpaidProject && (
              <View className="bg-[#0A1628] rounded-xl p-4 mb-6 border border-blue-900">
                <Text className="text-gray-400 text-xs mb-2" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Project Details
                </Text>
                <Text className="text-white text-base mb-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  {selectedUnpaidProject.name}
                </Text>
                <Text className="text-gray-400 text-sm mb-2" style={{ fontFamily: 'Poppins_400Regular' }}>
                  {selectedUnpaidProject.homeowner?.fullName || 'Unknown Client'}
                </Text>
                <View className="flex-row items-center justify-between pt-2 border-t border-blue-900">
                  <Text className="text-gray-500 text-xs" style={{ fontFamily: 'Poppins_400Regular' }}>
                    Budget
                  </Text>
                  <Text className="text-white text-sm" style={{ fontFamily: 'JetBrainsMono_500Medium' }}>
                    ₦{(selectedUnpaidProject.budget || 0).toLocaleString()}
                  </Text>
                </View>
              </View>
            )}

            {selectedUnpaidProject?.status === 'inspection' ? (
              <TouchableOpacity
                onPress={() => {
                  const quoteRequest = (selectedUnpaidProject.projectRequests || []).find((item: any) => item.status === 'accepted' && !item.stageId);
                  if (!quoteRequest?.id) {
                    showAlert('Quote', 'Open the original request to submit the agreed quote.');
                    return;
                  }
                  setShowUnpaidModal(false);
                  router.push(`/contractor/gc-request-detail?id=${quoteRequest.id}&step=quote&projectId=${selectedUnpaidProject.id}` as any);
                }}
                className="bg-white rounded-xl py-4 items-center mb-3"
              >
                <Text className="text-black text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Submit agreed quote
                </Text>
              </TouchableOpacity>
            ) : null}
            <View className="flex-row" style={{ gap: 12 }}>
              <TouchableOpacity
                onPress={handleCloseModal}
                disabled={deleteProjectMutation.isPending}
                className="flex-1 bg-blue-600 rounded-xl py-4 items-center"
                style={{ opacity: deleteProjectMutation.isPending ? 0.6 : 1 }}
              >
                <Text className="text-white text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Close
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleDeleteSelectedUnpaidProject}
                disabled={deleteProjectMutation.isPending}
                className="flex-1 bg-red-600/20 border border-red-600/50 rounded-xl py-4 items-center flex-row justify-center"
                style={{ opacity: deleteProjectMutation.isPending ? 0.6 : 1 }}
              >
                {deleteProjectMutation.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Trash2 size={18} color="#EF4444" strokeWidth={2.5} />
                    <Text className="text-red-400 text-base ml-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                      Delete
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showPausedModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowPausedModal(false)}
      >
        <View className="flex-1 bg-black/50 items-center justify-center" style={{ paddingHorizontal: horizontalPad }}>
          <View className="bg-[#1E3A5F] rounded-3xl p-6 w-full max-w-md border border-orange-600/50">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-white text-xl" style={{ fontFamily: 'Poppins_700Bold' }}>
                Project paused
              </Text>
              <TouchableOpacity
                onPress={() => setShowPausedModal(false)}
                className="w-10 h-10 bg-black/30 rounded-full items-center justify-center"
              >
                <X size={18} color="#FFFFFF" strokeWidth={2.5} />
              </TouchableOpacity>
            </View>

            <Text className="text-gray-300 text-sm mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>
              Admin has temporarily paused{selectedPausedProject?.name ? ` “${selectedPausedProject.name}”` : ' this project'} while an issue is reviewed.
            </Text>

            <View className="bg-orange-900/30 border border-orange-700/50 rounded-2xl p-4 mb-4">
              <Text className="text-orange-200 text-sm mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                Common real‑life reasons projects get paused
              </Text>
              {[
                'A complaint from the homeowner or contractor that needs investigation',
                'A payment dispute or suspected fraudulent transaction',
                'Missing/invalid documents (permits, invoices, proof of delivery)',
                'Quality or safety concerns reported on-site',
                'Major change-order disagreement (scope or cost)',
                'Suspicious activity on the account or unusual behavior',
              ].map((reason) => (
                <View key={reason} className="flex-row items-start mb-2">
                  <View className="w-2 h-2 bg-orange-400 rounded-full mt-2 mr-2" />
                  <Text className="text-orange-100 text-xs flex-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                    {reason}
                  </Text>
                </View>
              ))}
            </View>

            <View className="bg-[#0A1628] border border-blue-900 rounded-2xl p-4">
              <Text className="text-white text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                What you should do now
              </Text>
              <Text className="text-gray-400 text-xs mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                Please wait while admin resolves the issue. You’ll be able to continue once the project is activated again.
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => setShowPausedModal(false)}
              className="bg-blue-600 rounded-2xl py-4 items-center mt-5"
            >
              <Text className="text-white text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
                Okay, I’ll wait for admin
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showAuthPromptModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowAuthPromptModal(false)}
      >
        <View className="flex-1 bg-black/50 items-center justify-center" style={{ paddingHorizontal: horizontalPad }}>
          <View className="bg-[#1E3A5F] rounded-3xl p-6 w-full max-w-md border border-blue-700">
            <Text className="text-white text-xl mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
              Account required
            </Text>
            <Text className="text-gray-300 text-sm mb-5" style={{ fontFamily: 'Poppins_400Regular' }}>
              Sign up or sign in to open your profile and start handling projects.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setShowAuthPromptModal(false);
                router.push('/login');
              }}
              className="bg-blue-600 rounded-xl py-3 px-4 mb-3"
            >
              <Text className="text-white text-center" style={{ fontFamily: 'Poppins_700Bold' }}>
                Sign up / Sign in
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShowAuthPromptModal(false)}
              className="border border-blue-800 rounded-xl py-3 px-4"
            >
              <Text className="text-gray-300 text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <View
        className="flex-row bg-[#0A1628] border-t border-blue-900 py-4"
        style={{ paddingHorizontal: Math.max(horizontalPad - 4, 12) }}
      >
        <TouchableOpacity 
          onPress={() => router.push('/contractor/gc-dashboard')}
          className="flex-1 items-center active:opacity-70"
        >
          <View className="p-3 rounded-2xl mb-1" style={{ backgroundColor: '#C6F432' }}>
            <Briefcase size={30} color="#0A1628" strokeWidth={3} />
          </View>
          <Text className="text-[#C6F432] text-base mt-1" style={{ fontFamily: 'Poppins_700Bold' }}>Projects</Text>
        </TouchableOpacity>
        <TouchableOpacity  
          onPress={() => router.push('/contractor/chat')}
          className="flex-1 items-center active:opacity-70"
        >
          <View className="p-3 rounded-2xl bg-[#1E3A5F] mb-1">
            <Users size={30} color="#94A3B8" strokeWidth={2.5} />
          </View>
        
          <Text className="text-slate-300 text-base mt-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>Clients</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          onPress={() => {
            router.push('/contractor/gc-requests');
          }}
          className="flex-1 items-center active:opacity-70"
        >
          <View className="p-3 rounded-2xl bg-[#1E3A5F] mb-1 relative">
            <Bell size={30} color="#94A3B8" strokeWidth={2.5} />
            {pendingRequests.length > 0 && (
              <View className="absolute -top-1 -right-1 bg-red-500 rounded-full w-4 h-4 items-center justify-center border-2 border-[#0A1628]">
              </View>
            )}
          </View>
          <Text className="text-slate-300 text-base mt-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>
            Requests
          </Text>
        </TouchableOpacity>
        <TouchableOpacity 
          onPress={() => router.push('/contractor/gc-plans')}
          className="flex-1 items-center active:opacity-70"
        >
          <View className="p-3 rounded-2xl bg-[#1E3A5F] mb-1">
            <FileText size={30} color="#94A3B8" strokeWidth={2.5} />
          </View>
          <Text className="text-slate-300 text-base mt-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>Plans</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          onPress={() => router.push('/contractor/gc-earnings')}
          className="flex-1 items-center active:opacity-70"
        >
          <View className="p-3 rounded-2xl bg-[#1E3A5F] mb-1">
            <DollarSign size={30} color="#94A3B8" strokeWidth={2.5} />
          </View>
          <Text className="text-slate-300 text-base mt-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>Earnings</Text>
        </TouchableOpacity>
      </View>
      <InviteClientSheet visible={showInviteClient} onClose={() => setShowInviteClient(false)} />
      <Modal visible={showListingIntro} transparent animationType="fade" onRequestClose={() => dismissListingIntro(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 24, padding: 24 }}>
            <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 28, color: '#171717' }}>Manage your listings</Text>
            <Text style={{ fontFamily: 'Poppins_400Regular', fontSize: 15, lineHeight: 22, color: '#525252', marginTop: 12 }}>
              Your artisan listing is now connected to this account. You can update your business information, add photos, manage repair services and improve your Trust Score here.
            </Text>
            <TouchableOpacity onPress={() => dismissListingIntro(true)} style={{ marginTop: 20, backgroundColor: '#171717', borderRadius: 999, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontFamily: 'Poppins_600SemiBold' }}>{listingCount > 1 ? 'Manage my listings' : 'Manage my listing'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => dismissListingIntro(false)} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 }}>
              <Text style={{ fontFamily: 'Poppins_600SemiBold', color: '#171717' }}>Not now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
