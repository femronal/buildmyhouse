import { View, Text, ScrollView, TouchableOpacity, Image, Modal, useWindowDimensions, ActivityIndicator, KeyboardAvoidingView, Platform } from "react-native";
import { User, MapPin, Lock, X, ArrowUpRight } from "phosphor-react-native";
import AnimatedCtaButton from '@/components/AnimatedCtaButton';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Rect, Stop } from "react-native-svg";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import HomeJobStart from '@/components/home/HomeJobStart';
import HomeBrowseCards from '@/components/home/HomeBrowseCards';
import { jobChatStatusLabel, withChatFrom } from '@/lib/home-chips';
import ListingWelcomeModal from '@/components/listings/ListingWelcomeModal';
import { listingWelcomeHandled, markListingWelcomeHandled, type ListingWelcomeKind } from '@/lib/listing-welcome';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useActiveProjects, useAllProjects, usePendingProjects, usePausedProjects, useActivateProject } from '@/hooks';
import { contractorName, FUND_INVOICE_LINE, jobStep } from '@/lib/job-step';
import PaymentModal from '@/components/PaymentModal';
import NotificationBell from '@/components/NotificationBell';
import LogoText from '@/components/LogoText';
import { getBackendAssetUrl } from '@/lib/image';
import { paidPayoutsFromStages } from '@/lib/job-payouts';
import MoneyBreakdownCard from '@/components/money/MoneyBreakdownCard';
import { projectChatHref } from '@/lib/project-open';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  getFloatingTabBarMetrics,
  getScreenHorizontalPadding,
  getTabContentBottomPadding,
} from "@/lib/responsive-layout";

const CARD_BG = '#151515';

const FUND_TRACKER = ['Inspection done', 'Quote agreed', 'Fund project', 'Work starts'] as const;

function FundProjectTracker() {
  return (
    <View>
      {FUND_TRACKER.map((label, index) => {
        const done = index < 2;
        const current = index === 2;
        const last = index === FUND_TRACKER.length - 1;
        return (
          <View key={label} className="flex-row">
            <View className="items-center mr-3" style={{ width: 18 }}>
              <View
                className="items-center justify-center rounded-full"
                style={{
                  width: 18,
                  height: 18,
                  backgroundColor: done ? '#ffffff' : current ? '#22c55e' : 'transparent',
                  borderWidth: done ? 0 : 1.5,
                  borderColor: current ? '#22c55e' : 'rgba(255,255,255,0.35)',
                }}
              >
                {done ? <Text style={{ color: '#000', fontSize: 10, fontFamily: 'Poppins_700Bold' }}>✓</Text> : null}
              </View>
              {last ? null : (
                <View style={{ width: 1.5, flex: 1, minHeight: 14, backgroundColor: 'rgba(255,255,255,0.25)' }} />
              )}
            </View>
            <Text
              className="text-sm pb-3 flex-1"
              style={{
                fontFamily: current ? 'Poppins_700Bold' : 'Poppins_500Medium',
                color: done || current ? '#ffffff' : 'rgba(255,255,255,0.45)',
              }}
            >
              {label}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export default function HomeScreen() {
  const DASHBOARD_COMPLETED_VISIBILITY_HOURS = 48;
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tabBarMetrics = useMemo(
    () => getFloatingTabBarMetrics(screenWidth, insets.bottom),
    [screenWidth, insets.bottom],
  );
  const horizontalPadding = useMemo(
    () => getScreenHorizontalPadding(screenWidth),
    [screenWidth],
  );
  const tabContentBottomPadding = useMemo(
    () => getTabContentBottomPadding(tabBarMetrics),
    [tabBarMetrics],
  );
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const welcomeParams = useLocalSearchParams<{ listingWelcome?: string | string[] }>();
  const [listingWelcomeOpen, setListingWelcomeOpen] = useState(false);
  const [listingWelcomeKind, setListingWelcomeKind] = useState<ListingWelcomeKind | null>(null);
  const { data: activeProjects = [], isLoading: loadingActive } = useActiveProjects();
  const { data: pendingProjects = [], isLoading: loadingPending } = usePendingProjects();
  const { data: pausedProjects = [], isLoading: loadingPaused } = usePausedProjects();
  const { data: everyProject = [] } = useAllProjects();
  const activateProjectMutation = useActivateProject();
  const queryClient = useQueryClient();

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedProjectForPayment, setSelectedProjectForPayment] = useState<any>(null);
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [projectBudget, setProjectBudget] = useState<number>(0);
  const [paymentClientSecret, setPaymentClientSecret] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [, setIsProcessingPayment] = useState(false);
  const [showPausedModal, setShowPausedModal] = useState(false);
  const [selectedPausedProject, setSelectedPausedProject] = useState<any>(null);
  const [headerImageFailed, setHeaderImageFailed] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const inbox = useQuery({
    queryKey: ['inbox'],
    queryFn: () => api.get('/inbox') as Promise<{ items: Array<{ id: string; type: string; title: string; status: string | null; preview: string; href: string }>; unread: number }>,
    enabled: Boolean(currentUser),
    refetchOnWindowFocus: true,
  });
  useFocusEffect(
    useCallback(() => {
      if (currentUser) void inbox.refetch();
    }, [currentUser, inbox.refetch]),
  );
  const requests = (inbox.data?.items || []).filter((item) => item.type === 'job' && item.status !== 'closed' && item.status !== 'project_active');
  const requestsFailed = Boolean(currentUser) && inbox.isError;
  const hasRequests = requests.length > 0;

  const userPicture = currentUser?.pictureUrl;

  useEffect(() => {
    setHeaderImageFailed(false);
  }, [userPicture]);

  const welcomeKind = useMemo(() => {
    const raw = Array.isArray(welcomeParams.listingWelcome)
      ? welcomeParams.listingWelcome[0]
      : welcomeParams.listingWelcome;
    return raw === 'professional' || raw === 'vendor' ? raw : null;
  }, [welcomeParams.listingWelcome]);

  useEffect(() => {
    if (!welcomeKind || userLoading || !currentUser?.id || listingWelcomeHandled(welcomeKind)) return;
    const timer = setTimeout(() => {
      setListingWelcomeKind(welcomeKind);
      setListingWelcomeOpen(true);
    }, 5000);
    return () => clearTimeout(timer);
  }, [welcomeKind, userLoading, currentUser?.id]);

  const dismissListingWelcome = () => {
    if (listingWelcomeKind) markListingWelcomeHandled(listingWelcomeKind);
    setListingWelcomeOpen(false);
    router.setParams({ listingWelcome: '' });
  };

  const continueToListing = (path: string) => {
    dismissListingWelcome();
    router.push(path as any);
  };

  // Combine active and pending projects for display, ensuring no duplicates
  // IMPORTANT: Use actual project.status to determine if paid, not just which array it came from
  const activeProjectsWithStatus = activeProjects.map((p: any, idx: number) => ({
    ...p,
    // Completed projects should remain openable like active projects.
    isPaid: p.status === 'active' || p.status === 'completed' || Number(p.progress || 0) >= 100,
    uniqueKey: `active-${p.id || p.projectId || `idx-${idx}`}`
  }));
  const pendingProjectsWithStatus = pendingProjects.map((p: any, idx: number) => ({
    ...p,
    // A project can be effectively complete even if status lagged.
    isPaid: p.status === 'active' || p.status === 'completed' || Number(p.progress || 0) >= 100,
    uniqueKey: `pending-${p.id || p.projectId || `idx-${idx}`}`
  }));

  const pausedProjectsWithStatus = pausedProjects.map((p: any, idx: number) => ({
    ...p,
    // Paused projects should never be treated as "paid/openable"
    isPaid: false,
    uniqueKey: `paused-${p.id || p.projectId || `idx-${idx}`}`,
  }));

  // Filter out duplicates by project ID (in case a project appears in both arrays)
  // Prefer the one with status='active' if there's a conflict
  const projectIds = new Set<string>();
  const allProjects = [
    ...activeProjectsWithStatus,
    ...pendingProjectsWithStatus,
    ...pausedProjectsWithStatus,
    ...everyProject
      .filter((project: any) => {
        if (project?.status === 'inspection') return true;
        if (project?.status !== 'draft') return false;
        const requests = Array.isArray(project?.projectRequests) ? project.projectRequests : [];
        return requests.some((request: any) => !request?.stageId);
      })
      .map((project: any, idx: number) => ({
        ...project,
        isPaid: false,
        uniqueKey: `step-${project.id || idx}`,
      })),
  ].filter((project: any) => {
    const projectId = project.id || project.projectId;
    if (!projectId) return false; // Skip projects without IDs
    if (projectIds.has(projectId)) {
      // If duplicate, prefer the one with status='active'
      return false;
    }
    projectIds.add(projectId);
    return true;
  }).map((project: any) => {
    // Ensure isPaid is based on status/progress, not array source
    return {
      ...project,
      isPaid: project.status === 'active' || project.status === 'completed' || Number(project.progress || 0) >= 100,
    };
  });

  const isCompletedProject = (project: any) =>
    project?.status === 'completed' || Number(project?.progress || 0) >= 100;

  const isWithinCompletedDashboardWindow = (project: any) => {
    if (!isCompletedProject(project)) return true;
    const referenceDate = project?.completionDate || project?.updatedAt || project?.respondedAt;
    if (!referenceDate) return false;
    const completedAt = new Date(referenceDate).getTime();
    if (!Number.isFinite(completedAt) || completedAt <= 0) return false;
    const elapsedMs = Date.now() - completedAt;
    return elapsedMs <= DASHBOARD_COMPLETED_VISIBILITY_HOURS * 60 * 60 * 1000;
  };

  const dashboardProjects = allProjects.filter((project: any) =>
    isWithinCompletedDashboardWindow(project),
  );

  const handleProjectPress = async (project: any) => {
    if (project.status === 'paused') {
      setSelectedPausedProject(project);
      setShowPausedModal(true);
      return;
    }
    if (project.designId && !project.isPaid) {
      router.push(`/request-status?projectId=${project.id || project.projectId}` as any);
      return;
    }
    if (project.isPaid) {
      // Active project - go to dashboard
      router.push(projectChatHref(project.id || project.projectId) as any);
    } else if (project.status !== 'pending_payment') {
      router.push(`/house-summary?projectId=${project.id || project.projectId}` as any);
    } else {
      const budget = getProjectBudget(project);
      let amount = budget * 1.0;

      // Always set selected project and values first so the modal has context
      // even when amount exceeds Stripe limits.
      setSelectedProjectForPayment(project);
      setPaymentAmount(amount);
      setProjectBudget(budget);
      setPaymentClientSecret(null);
      setPaymentError(null);

      // Stripe maximum amount is ₦999,999.99
      const STRIPE_MAX_AMOUNT = 999999.99;
      if (amount > STRIPE_MAX_AMOUNT) {
        setPaymentError(`Payment amount (₦${amount.toLocaleString()}) exceeds the maximum allowed amount of ₦${STRIPE_MAX_AMOUNT.toLocaleString()}. Please contact support.`);
        setShowPaymentModal(true);
        setIsProcessingPayment(false);
        return;
      }

      if (amount <= 0) {
        setPaymentError('Budget information is missing or invalid for this project.');
        setShowPaymentModal(true);
        setIsProcessingPayment(false);
        return;
      }

      setIsProcessingPayment(false);
      setShowPaymentModal(true);
    }
  };

  const handlePaymentSuccess = async () => {
    if (!selectedProjectForPayment) return;

    try {
      await activateProjectMutation.mutateAsync(selectedProjectForPayment.id || selectedProjectForPayment.projectId);

      // Invalidate all project queries to ensure UI updates
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['projects', 'active'] });
      queryClient.invalidateQueries({ queryKey: ['projects', 'pending'] });

      setShowPaymentModal(false);
      setSelectedProjectForPayment(null);
      router.push(projectChatHref(selectedProjectForPayment.id || selectedProjectForPayment.projectId) as any);
    } catch (error: any) {
      setPaymentError(error?.message || 'Failed to activate project');
    }
  };

  const handlePaymentError = (error: string) => {
    setPaymentError(error);
    setIsProcessingPayment(false);
  };

  const getProjectCoverImage = (project: any) => {
    let aiAnalysis = project?.aiAnalysis;
    if (typeof aiAnalysis === 'string') {
      try {
        aiAnalysis = JSON.parse(aiAnalysis);
      } catch {
        aiAnalysis = null;
      }
    }

    const acceptedReq = (project?.projectRequests || []).find((r: any) => r?.status === 'accepted');
    const parsedFromAcceptedNotes = (() => {
      const notes = acceptedReq?.gcNotes;
      if (!notes || typeof notes !== 'string') return null;
      const match = notes.match(/\{[\s\S]*\}$/);
      if (!match) return null;
      try {
        const parsed = JSON.parse(match[0]);
        return parsed?.projectImageUrl || parsed?.planImageUrl || null;
      } catch {
        return null;
      }
    })();

    const coverUrl =
      aiAnalysis?.projectImageUrl ||
      aiAnalysis?.planImageUrl ||
      project?.projectImageUrl ||
      project?.planImageUrl ||
      parsedFromAcceptedNotes;

    return coverUrl
      ? getBackendAssetUrl(coverUrl)
      : 'https://images.unsplash.com/photo-1564013799919-ab600027ffc6?w=1200&q=80';
  };

  const getAcceptedRequest = (project: any) => {
    if (project?.acceptedRequest && project.acceptedRequest.status === 'accepted') {
      return project.acceptedRequest;
    }
    if (!Array.isArray(project?.projectRequests)) {
      return null;
    }
    return project.projectRequests.find((req: any) => req?.status === 'accepted') || null;
  };

  const getProjectBudget = (project: any) => {
    const aiBudget =
      project?.gcEditedAnalysis?.budget ||
      project?.gcEditedAnalysis?.estimatedBudget ||
      project?.aiAnalysis?.budget ||
      project?.aiAnalysis?.estimatedBudget;
    const acceptedRequest = getAcceptedRequest(project);
    const acceptedBudget = Number(acceptedRequest?.estimatedBudget || 0);
    const acceptedTotalQuote =
      Number(acceptedRequest?.totalQuoteAmount || 0) ||
      acceptedBudget +
        Number(acceptedRequest?.monitoringFeeAmount || 0) +
        Number(acceptedRequest?.coordinationFeeAmount || 0) +
        Number(acceptedRequest?.contingencyFeeAmount || 0);
    const baseBudget = project?.budget;
    return Number(acceptedTotalQuote || baseBudget || acceptedBudget || aiBudget || 0);
  };

  const isLoadingProjects = loadingActive || loadingPending || loadingPaused;
  const hasProjects = dashboardProjects.length > 0;
  const isLoggedOut = !currentUser && !userLoading;
  const returningHomeowner = hasProjects || hasRequests || requestsFailed;

  const launchButton = (
    <AnimatedCtaButton
      label="Sign up / Log in"
      compact={hasProjects}
      onPress={() => router.push('/login')}
    />
  );
  const firstName = (currentUser?.fullName || '').trim().split(/\s+/)[0];

  return (
    <KeyboardAvoidingView className="flex-1 bmh-dark-page" style={{ backgroundColor: '#050505' }} behavior={Platform.OS === 'ios' || Platform.OS === 'web' ? 'padding' : undefined}>
      {/* Header */}
      <View
        className="pb-2 flex-row items-center gap-2"
        style={{ paddingTop: Math.max(12, insets.top + 8), paddingHorizontal: horizontalPadding }}
      >
        <TouchableOpacity
          onPress={() => router.push('/profile')}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          activeOpacity={0.7}
          className="w-10 h-10 bg-white/10 border border-white/15 rounded-full items-center justify-center overflow-hidden flex-shrink-0 z-10"
        >
          {userPicture && !headerImageFailed ? (
            <View pointerEvents="none" className="w-full h-full">
              <Image
                source={{ uri: getBackendAssetUrl(userPicture) }}
                className="w-full h-full"
                resizeMode="cover"
                onError={() => setHeaderImageFailed(true)}
              />
            </View>
          ) : (
            <User size={22} color="#FFFFFF" weight="bold" />
          )}
        </TouchableOpacity>

        <View className="flex-1 items-center justify-center min-w-0 px-0.5">
          <LogoText variant="white" size="lg" />
        </View>

        <View className="flex-shrink-0">
          <NotificationBell dark />
        </View>
      </View>

      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: tabContentBottomPadding,
          paddingHorizontal: horizontalPadding,
        }}
      >
        {isLoggedOut ? (
          <View className="flex-1 items-center justify-center py-24">
            {launchButton}
          </View>
        ) : (isLoadingProjects || userLoading || (currentUser && inbox.isLoading && !inbox.data)) && !hasProjects && !hasRequests ? (
          <View className="flex-1 items-center justify-center py-24">
            <ActivityIndicator size="small" color="#fff" />
            <Text className="text-white/50 mt-3" style={{ fontFamily: 'Poppins_400Regular' }}>
              Loading...
            </Text>
          </View>
        ) : !returningHomeowner ? (
          <View className="pt-4">
            <HomeJobStart
              firstName={firstName}
              returning={false}
              expanded
              onExpanded={() => undefined}
              onStarted={(jobId) => router.push(withChatFrom(`/job-chats/${jobId}`, 'home') as never)}
            />
            <HomeBrowseCards />
          </View>
        ) : (
          <>
            <View className="mt-4">
              <HomeJobStart
                firstName={firstName}
                returning
                expanded={composerOpen}
                onExpanded={setComposerOpen}
                onStarted={(jobId) => {
                  setComposerOpen(false);
                  router.push(withChatFrom(`/job-chats/${jobId}`, 'home') as never);
                }}
              />
            </View>

            {requestsFailed ? (
              <View className="mb-6 w-full max-w-2xl self-center">
                <Text className="text-white/60 mb-2" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Your requests could not load.
                </Text>
                <Text onPress={() => { void inbox.refetch(); }} className="text-[#C6F432]" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Try again
                </Text>
              </View>
            ) : null}

            {hasRequests ? (
              <View className="mb-8 w-full max-w-2xl self-center">
                <Text className="text-2xl text-white mb-4" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Your requests
                </Text>
                {requests.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    onPress={() => router.push(withChatFrom(item.href, 'home') as never)}
                    className="mb-3 rounded-3xl p-4"
                    style={{ backgroundColor: CARD_BG, borderWidth: 1, borderColor: 'rgba(198,244,50,0.45)' }}
                  >
                    <Text className="text-[#C6F432] text-xs mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                      {jobChatStatusLabel(item.status).toUpperCase()}
                    </Text>
                    <Text className="text-white text-lg mb-1" style={{ fontFamily: 'Poppins_700Bold' }}>{item.title}</Text>
                    <Text className="text-white/60 mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>{item.preview}</Text>
                    <View className="items-end">
                      <View className="bg-white rounded-full px-4 py-2">
                        <Text className="text-black" style={{ fontFamily: 'Poppins_700Bold' }}>Open chat</Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            {hasProjects ? (
            <View className="mb-8 w-full max-w-2xl self-center">
              <Text
                className="text-2xl text-white mb-4"
                style={{ fontFamily: 'Poppins_600SemiBold' }}
              >
                Your Projects
              </Text>

              {dashboardProjects.map((project: any, index: number) => {
                const projectId = project.id || project.projectId || `project-${index}`;
                const uniqueKey = project.uniqueKey || `${project.isPaid ? 'active' : 'pending'}-${projectId}`;
                const isPaid = project.isPaid;
                const isPaused = project.status === 'paused';
                const isCompleted = project.status === 'completed' || Number(project.progress || 0) >= 100;
                const step = jobStep(project);
                const namedContractor = contractorName(project);
                const statusLabel = isPaused
                  ? 'Paused'
                  : isCompleted
                    ? 'Completed'
                    : isPaid
                      ? 'Active'
                      : step.key === 'fund' && project.designId
                        ? 'Payment'
                        : step.label;
                const budget = getProjectBudget(project);
                const amountDue = budget * 1.0;
                const gradientId = `bmh-project-fade-${projectId}`;

                return (
                  <TouchableOpacity
                    key={uniqueKey}
                    onPress={() => {
                      if (project.designId && !isPaid) {
                        router.push(`/request-status?projectId=${project.id || project.projectId}` as any);
                        return;
                      }
                      if (!isPaid && !isPaused && step.key !== 'fund') {
                        router.push(`/house-summary?projectId=${project.id || project.projectId}` as any);
                        return;
                      }
                      if (!isPaid && !isPaused) return;
                      handleProjectPress(project);
                    }}
                    activeOpacity={0.9}
                    className="bmh-product-card rounded-[28px] overflow-hidden mb-4"
                    style={{ backgroundColor: CARD_BG, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}
                    accessibilityRole="button"
                    accessibilityLabel={`${project.name || 'Untitled Project'}, ${statusLabel}`}
                  >
                    {/* Cover image fading into the dark canvas */}
                    <View className="relative overflow-hidden" style={{ backgroundColor: CARD_BG }}>
                      <Image
                        source={{ uri: getProjectCoverImage(project) }}
                        className="bmh-product-card-img w-full"
                        style={{ height: 168, opacity: 0.85, marginBottom: -2 }}
                        resizeMode="cover"
                      />
                      <Svg
                        pointerEvents="none"
                        width="100%"
                        height="100%"
                        style={{ position: 'absolute', bottom: 0, left: 0, right: 0, top: 0 }}
                      >
                        <Defs>
                          <SvgLinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor={CARD_BG} stopOpacity="0" />
                            <Stop offset="0.45" stopColor={CARD_BG} stopOpacity="0" />
                            <Stop offset="0.72" stopColor={CARD_BG} stopOpacity="0.82" />
                            <Stop offset="1" stopColor={CARD_BG} stopOpacity="1" />
                          </SvgLinearGradient>
                        </Defs>
                        <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
                      </Svg>

                      {/* Open / locked indicator */}
                      <View
                        pointerEvents="none"
                        className="bmh-product-card-arrow absolute top-4 right-4 w-10 h-10 rounded-full border border-white/20 bg-black/30 items-center justify-center"
                      >
                        {isPaused ? (
                          <Lock size={17} color="#ffffff" weight="regular" />
                        ) : (
                          <ArrowUpRight size={18} color="#ffffff" weight="regular" />
                        )}
                      </View>
                    </View>

                    <View className="px-5 pb-5" style={{ marginTop: -24, backgroundColor: CARD_BG }}>
                      <Text
                        className="text-[10px] text-white/50 uppercase mb-1.5"
                        style={{ fontFamily: 'Poppins_500Medium', letterSpacing: 2 }}
                      >
                        {statusLabel}
                      </Text>

                      <Text
                        className="text-white text-[22px] leading-7 tracking-tight mb-1.5"
                        style={{ fontFamily: 'Poppins_500Medium' }}
                        numberOfLines={1}
                      >
                        {project.name || 'Untitled Project'}
                      </Text>

                      <View className="flex-row items-center gap-1 mb-3">
                        <MapPin size={11} color="#ffffff" weight="fill" />
                        <Text
                          className="text-xs text-white/60 flex-1"
                          style={{ fontFamily: 'Poppins_400Regular' }}
                          numberOfLines={2}
                        >
                          {project.address || 'Address not available'}
                        </Text>
                      </View>

                      {isPaused ? (
                        <View className="bg-white/10 border border-white/15 rounded-2xl p-4">
                          <Text className="text-white text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                            This project has been paused by admin
                          </Text>
                          <Text className="text-white/60 text-xs mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                            Tap to learn why and what to do next.
                          </Text>
                        </View>
                      ) : isPaid ? (
                        <>
                          {/* Progress Bar for Active Projects */}
                          <View className="mb-1">
                            <View className="flex-row justify-between mb-2">
                              <Text
                                className="text-white text-sm"
                                style={{ fontFamily: 'Poppins_600SemiBold' }}
                              >
                                {project.currentStage || 'In Progress'}
                              </Text>
                              <Text
                                className="text-white"
                                style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                              >
                                {project.progress || 0}%
                              </Text>
                            </View>
                            <View className="h-2 bg-white/15 rounded-full overflow-hidden">
                              <View
                                className="h-full bg-white rounded-full"
                                style={{ width: `${project.progress || 0}%` }}
                              />
                            </View>
                          </View>

                          <View className="border-t border-white/10 mt-3 pt-3.5">
                            <Text
                              className="text-white/50 text-xs mb-1"
                              style={{ fontFamily: 'Poppins_400Regular' }}
                            >
                              Budget
                            </Text>
                            <Text
                              className="text-white mb-3"
                              style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                            >
                              ₦{budget.toLocaleString()}
                            </Text>
                            <MoneyBreakdownCard
                              summary={{
                                hasHomeownerReceipts: project.moneySummary?.hasHomeownerReceipts,
                                youSentIn: project.moneySummary?.youSentIn,
                                stillWithBuildMyHouse: project.moneySummary?.stillWithBuildMyHouse,
                                sentToContractor: Number(project.moneySummary?.sentToContractor || 0),
                                paidToShopsForMaterials:
                                  Number(project.moneySummary?.paidToShopsForMaterials || 0) ||
                                  paidPayoutsFromStages(project.stages).shop,
                                paidToTeamMembers:
                                  Number(project.moneySummary?.paidToTeamMembers || 0) ||
                                  (paidPayoutsFromStages(project.stages).team + paidPayoutsFromStages(project.stages).artisan),
                              }}
                            />
                          </View>
                        </>
                      ) : step.key === 'fund' && project.designId ? (
                        <View>
                          <Text className="text-white text-base mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                            {FUND_INVOICE_LINE}
                          </Text>
                          <Text className="text-white/70 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                            Work starts after BuildMyHouse confirms that payment.
                          </Text>
                        </View>
                      ) : step.key === 'fund' ? (
                        <View>
                          <Text className="text-white text-base mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                            Your quote is agreed. Fund your project to start.
                          </Text>
                          {namedContractor ? (
                            <Text className="text-white/80 text-sm mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                              {namedContractor}
                            </Text>
                          ) : null}
                          <Text className="text-white/70 text-sm mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>
                            Your money is held by BuildMyHouse and paid to your contractor one stage at a time, only after you approve each stage.
                          </Text>
                          <Text className="text-white text-2xl mb-3" style={{ fontFamily: 'JetBrainsMono_500Medium' }}>
                            ₦{amountDue.toLocaleString()}
                          </Text>
                          <TouchableOpacity
                            onPress={() => handleProjectPress(project)}
                            className="rounded-full py-3.5 items-center mb-4"
                            style={{ backgroundColor: '#22c55e' }}
                          >
                            <Text className="text-black text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
                              Fund your project
                            </Text>
                          </TouchableOpacity>
                          <FundProjectTracker />
                        </View>
                      ) : (
                        <View>
                          <Text className="text-white text-base mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                            {step.detail}
                          </Text>
                          {namedContractor ? (
                            <Text className="text-white/80 text-sm" style={{ fontFamily: 'Poppins_500Medium' }}>
                              {namedContractor}
                            </Text>
                          ) : null}
                        </View>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
            ) : null}
            <HomeBrowseCards compact />
          </>
        )}

        {/* Paused Project Modal */}
        <Modal
          visible={showPausedModal}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setShowPausedModal(false)}
        >
          <View className="flex-1 bg-black/50 items-center justify-center px-6">
            <View className="bg-white rounded-3xl p-6 w-full max-w-md">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-xl text-black" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Project paused
                </Text>
                <TouchableOpacity onPress={() => setShowPausedModal(false)} className="w-10 h-10 bg-gray-100 rounded-full items-center justify-center">
                  <X size={18} color="#000000" weight="bold" />
                </TouchableOpacity>
              </View>

              <Text className="text-gray-700 text-sm mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>
                Admin has temporarily paused{selectedPausedProject?.name ? ` “${selectedPausedProject.name}”` : ' this project'} to protect both parties while an issue is reviewed.
              </Text>

              <View className="bg-orange-50 border border-orange-200 rounded-2xl p-4 mb-4">
                <Text className="text-orange-900 text-sm mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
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
                    <View className="w-2 h-2 bg-orange-500 rounded-full mt-2 mr-2" />
                    <Text className="text-orange-800 text-xs flex-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                      {reason}
                    </Text>
                  </View>
                ))}
              </View>

              <View className="bg-gray-50 border border-gray-200 rounded-2xl p-4">
                <Text className="text-gray-900 text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  What you should do now
                </Text>
                <Text className="text-gray-600 text-xs mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Please wait while admin resolves the issue. You’ll be able to continue once the project is activated again.
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => setShowPausedModal(false)}
                className="bg-black rounded-2xl py-4 items-center mt-5"
              >
                <Text className="text-white text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Okay, I’ll wait for admin
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </ScrollView>

      {/* Payment Modal */}
      <ListingWelcomeModal
        visible={listingWelcomeOpen}
        kind={listingWelcomeKind}
        onContinue={continueToListing}
        onStay={dismissListingWelcome}
      />

      <PaymentModal
        visible={showPaymentModal}
        onClose={() => {
          setShowPaymentModal(false);
          setIsProcessingPayment(false);
          setPaymentClientSecret(null);
          setPaymentError(null);
          setSelectedProjectForPayment(null);
        }}
        amount={paymentAmount}
        projectBudget={projectBudget}
        projectId={selectedProjectForPayment?.id || selectedProjectForPayment?.projectId}
        projectName={selectedProjectForPayment?.name || 'Project'}
        baseQuoteAmount={Number(getAcceptedRequest(selectedProjectForPayment)?.estimatedBudget || 0)}
        monitoringFeeAmount={Number(getAcceptedRequest(selectedProjectForPayment)?.monitoringFeeAmount || 0)}
        coordinationFeeAmount={Number(getAcceptedRequest(selectedProjectForPayment)?.coordinationFeeAmount || 0)}
        contingencyFeeAmount={Number(getAcceptedRequest(selectedProjectForPayment)?.contingencyFeeAmount || 0)}
        totalQuoteAmount={Number(getAcceptedRequest(selectedProjectForPayment)?.totalQuoteAmount || 0)}
        externalPaymentLink={selectedProjectForPayment?.externalPaymentLink || undefined}
        onPaymentSuccess={handlePaymentSuccess}
        onPaymentError={handlePaymentError}
        clientSecret={paymentClientSecret || undefined}
        externalError={paymentError || undefined}
      />
    </KeyboardAvoidingView>
  );
}
