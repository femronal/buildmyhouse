import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Modal, useWindowDimensions } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { ChatCircle, Calendar, CaretRight, ArrowLeft, House, CheckCircle, Clock, Lock, MapPin, HardHat, Bed, Bathtub, ArrowsOut, Confetti, ArrowSquareOut, CreditCard, X } from "phosphor-react-native";
import { useProject } from "@/hooks/useProject";
import { projectService } from "@/services/projectService";
import { useProjectAnalysis } from "@/hooks/usePlan";
import { chatService } from "@/services/chatService";
import { useConversationUnreadCount } from "@/hooks/useChat";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from "react";
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getScreenHorizontalPadding } from "@/lib/responsive-layout";
import { cardShadowStyle } from "@/lib/card-styles";
import { paidPayoutsFromStages } from "@/lib/job-payouts";
import MoneyBreakdownCard from "@/components/money/MoneyBreakdownCard";
import { projectChatHref } from "@/lib/project-open";
import { leaveScreen } from "@/lib/leave-screen";
import { projectChatService } from "@/services/projectChatService";

export default function DashboardScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const horizontalPadding = useMemo(() => getScreenHorizontalPadding(width), [width]);
  const contentBottomPadding = Math.max(24, insets.bottom + 16);
  const headerChrome = useMemo(() => {
    const compact = width <= 768;
    return {
      compact,
      paddingTop: compact ? Math.max(8, insets.top + 4) : Math.max(16, insets.top + 8),
      paddingBottom: compact ? 12 : 16,
      titleFontSize: compact ? 20 : 30,
      titleLineHeight: compact ? 24 : 38,
      titleMaxLines: compact ? 2 : 4,
    };
  }, [width, insets.top]);
  const projectId = params.projectId as string;
  const contractorId = params.contractorId as string | undefined;

  const queryClient = useQueryClient();
  const [fundingMessage, setFundingMessage] = useState<string | null>(null);
  const { data: project, isLoading: projectLoading, error: projectError } = useProject(projectId || '');
  const fundStage = useMutation({
    mutationFn: (stageId: string) => projectService.requestStageStart(projectId, stageId),
    onSuccess: async (result) => {
      setFundingMessage(result?.message || null);
      await queryClient.invalidateQueries({ queryKey: ['projects', projectId] });
    },
    onError: (error: Error) => {
      setFundingMessage(error?.message || 'This step could not be opened.');
    },
  });
  const { data: analysisData } = useProjectAnalysis(projectId || null);
  const { data: currentUser } = useCurrentUser();
  const { data: listedChats } = useQuery({
    queryKey: ['contractor-chats', projectId],
    queryFn: () => projectChatService.list(projectId),
    enabled: !!projectId,
  });
  const dashboardScopeId = contractorId || (listedChats?.chats || []).find((chat: any) => chat.isPrimary)?.id;
  const { data: scopeDash } = useQuery({
    queryKey: ['scope-dashboard', projectId, dashboardScopeId],
    queryFn: () => projectChatService.dashboard(projectId, dashboardScopeId as string),
    enabled: !!projectId && !!dashboardScopeId,
  });
  // Get GC info for chat
  const gcId = (project as any)?.generalContractorId || (project as any)?.generalContractor?.id;
  
  
  // Get or create conversation with GC
  const { data: conversation } = useQuery({
    queryKey: ['conversation', projectId, gcId, currentUser?.id],
    queryFn: async () => {
      if (!gcId || !currentUser?.id) return null;
      return chatService.getOrCreateConversation(
        [gcId, currentUser.id],
        projectId || undefined,
      );
    },
    enabled: !!gcId && !!currentUser?.id && !!projectId,
  });
  
  // Get unread count for this conversation
  const { data: unreadCount = 0 } = useConversationUnreadCount(conversation?.id);

  if (!projectId) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-6">
        <Text className="text-gray-500 text-center mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>
          No project selected
        </Text>
        <TouchableOpacity
          onPress={() => router.replace('/(tabs)/home')}
          className="bg-black rounded-full py-4 px-8"
        >
          <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>
            Go to Home
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (projectLoading) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="large" color="#000" />
        <Text className="text-gray-500 mt-4" style={{ fontFamily: 'Poppins_400Regular' }}>
          Loading project...
        </Text>
      </View>
    );
  }

  const projectErrorMessage = (projectError as any)?.message || '';
  const isPausedError =
    typeof projectErrorMessage === 'string' &&
    projectErrorMessage.toLowerCase().includes('paused');

  if ((projectError || !project) && isPausedError) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-6">
        <Modal visible={true} transparent={true} animationType="fade">
          <View className="flex-1 bg-black/50 items-center justify-center px-6">
            <View className="bg-white rounded-3xl p-6 w-full max-w-md">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-xl text-black" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Project paused
                </Text>
                <TouchableOpacity
                  onPress={() => router.replace('/(tabs)/home')}
                  className="w-10 h-10 bg-gray-100 rounded-full items-center justify-center"
                >
                  <X size={18} color="#000000" weight="bold" />
                </TouchableOpacity>
              </View>

              <Text className="text-gray-700 text-sm mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>
                Admin has temporarily paused this project to protect both parties while an issue is reviewed.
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

              <View style={cardShadowStyle} className="bg-gray-50 border border-gray-200 rounded-2xl p-4">
                <Text className="text-gray-900 text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  What you should do now
                </Text>
                <Text className="text-gray-600 text-xs mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Please wait while admin resolves the issue. You’ll be able to continue once the project is activated again.
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => router.replace('/(tabs)/home')}
                className="bg-black rounded-2xl py-4 items-center mt-5"
              >
                <Text className="text-white text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Okay, I’ll wait for admin
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  if (projectError || !project) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-6">
        <Text className="text-gray-500 text-center mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>
          Failed to load project
        </Text>
        <TouchableOpacity
          onPress={() => router.replace('/(tabs)/home')}
          className="bg-black rounded-full py-4 px-8"
        >
          <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>
            Go to Home
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  const aiAnalysis = analysisData?.aiAnalysis || (project as any).aiAnalysis;
  const phases = aiAnalysis?.phases || [];
  const allStages = (project as any).stages || [];
  const primaryScopeId = (listedChats?.chats || []).find((chat: any) => chat.isPrimary)?.id;
  const scopeId = contractorId || primaryScopeId;
  const stages = scopeId
    ? allStages.filter((stage: any) => stage.projectContractorId === scopeId || (!stage.projectContractorId && scopeId === primaryScopeId))
    : allStages;
  const gcName = (project as any).generalContractor?.fullName || 'Not Assigned';
  const currentStage = stages.find((s: any) => s.status === 'in_progress') || stages.find((s: any) => s.status === 'completed');
  const completedStages = stages.filter((s: any) => s.status === 'completed').length;
  const totalStages = stages.length || phases.length;
  const progress = totalStages > 0 ? Math.round((completedStages / totalStages) * 100) : project.progress || 0;
  const isProjectComplete = totalStages > 0 && completedStages === totalStages;
  const extraScope = Boolean(scopeId && primaryScopeId && scopeId !== primaryScopeId);
  const extraPayments = Array.isArray((project as any)?.payments) ? (project as any).payments : [];
  const extraNext = extraScope
    ? stages.find((stage: any) => stage.status !== 'completed' && stage.status !== 'in_progress') || stages[0]
    : null;
  const extraFunded = extraNext
    ? extraPayments.some((payment: any) => payment?.stageId === extraNext.id && payment?.status === 'completed')
    : false;
  const extraStageStart = extraNext
    ? {
        stageId: extraNext.id,
        stageName: extraNext.name,
        amountDue: Number(extraNext.depositDue ?? extraNext.estimatedCost) || 0,
        funded: extraFunded,
        requestedAt: null,
        homeownerReadyAt: null,
      }
    : null;
  const stageStart = extraScope
    ? extraStageStart
    : (project as {
        stageStart?: {
          stageId: string;
          stageName: string;
          amountDue: number;
          funded: boolean;
          requestedAt: string | null;
          homeownerReadyAt: string | null;
        } | null;
        paymentModel?: string | null;
      }).stageStart;
  const showStageFunding = extraScope
    ? Boolean(stageStart && !stageStart.funded)
    : Boolean(
        stageStart && !stageStart.funded && (project as { paymentModel?: string | null }).paymentModel === 'pay_by_stage',
      );
  const stageAmountLabel = `₦${Math.round(Number(stageStart?.amountDue || 0)).toLocaleString('en-US')}`;
  const contractorProfileId = (project as any)?.generalContractor?.contractorProfile?.id as string | undefined;
  const reviewDeepLink = contractorProfileId
    ? `/review-contractor?contractorId=${encodeURIComponent(contractorProfileId)}&projectId=${encodeURIComponent(projectId)}`
    : null;
  
  const moneySummary = (project as any).moneySummary as
    | {
        hasHomeownerReceipts?: boolean;
        youSentIn?: number;
        stillWithBuildMyHouse?: number;
        sentToContractor?: number;
        paidToShopsForMaterials?: number;
        paidToTeamMembers?: number;
      }
    | undefined;
  const extraPaid = extraScope
    ? extraPayments
        .filter((payment: any) => payment?.status === 'completed' && stages.some((stage: any) => stage.id === payment.stageId))
        .reduce((sum: number, payment: any) => sum + (Number(payment.amount) || 0), 0)
    : 0;
  const linePayouts = paidPayoutsFromStages(stages);
  const sentToContractor = extraScope ? 0 : Number(moneySummary?.sentToContractor || 0);
  const paidToShopsForMaterials = extraScope ? linePayouts.shop : Number(moneySummary?.paidToShopsForMaterials || 0) || linePayouts.shop;
  const paidToTeamMembers = extraScope ? linePayouts.team + linePayouts.artisan : Number(moneySummary?.paidToTeamMembers || 0) || (linePayouts.team + linePayouts.artisan);

  // Derive an effective project type to handle legacy rows where projectType may be missing/mismatched.
  const projectType =
    ((project as any)?.projectType as string | undefined) ||
    ((aiAnalysis as any)?.projectType as string | undefined);
  const paymentConfirmationStatus =
    ((project as any)?.paymentConfirmationStatus as string | undefined) || 'not_declared';
  const externalPaymentLink = (project as any)?.externalPaymentLink as string | undefined;
  const paymentDeclaredAt = (project as any)?.paymentDeclaredAt as string | undefined;
  const declaredAt = paymentDeclaredAt ? new Date(paymentDeclaredAt) : null;
  const isHomebuilding = projectType === 'homebuilding';
  const hasCompletedPayment = Array.isArray((project as any)?.payments)
    ? (project as any).payments.some((p: any) => p?.status === 'completed')
    : false;
  const isPaymentSettled =
    paymentConfirmationStatus === 'confirmed' ||
    (project as any)?.status === 'active' ||
    hasCompletedPayment;
  const isTrackingUnlocked = !isHomebuilding || isPaymentSettled;

  const openExternalPaymentLink = async () => {
    if (!externalPaymentLink) return;
    try {
      await WebBrowser.openBrowserAsync(externalPaymentLink);
    } catch {
      Alert.alert('Could not open link', 'Please try again.');
    }
  };

  const getStageStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle size={20} color="#10b981" weight="fill" />;
      case 'in_progress':
        return <Clock size={20} color="#3b82f6" weight="regular" />;
      case 'blocked':
        return <Lock size={20} color="#ef4444" weight="regular" />;
      default:
        return <Lock size={20} color="#9ca3af" weight="regular" />;
    }
  };

  const getStageStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'bg-green-100 border-green-300';
      case 'in_progress':
        return 'bg-blue-100 border-blue-300';
      case 'blocked':
        return 'bg-red-100 border-red-300';
      default:
        return 'bg-gray-100 border-gray-300';
    }
  };

  return (
    <View className="flex-1 bg-white">
      <View
        className="pb-4"
        style={{
          paddingTop: headerChrome.paddingTop,
          paddingBottom: headerChrome.paddingBottom,
          paddingHorizontal: horizontalPadding,
        }}
      >
        {headerChrome.compact ? (
          <View className="flex-row items-start gap-3">
            <View className="flex-row items-center pt-0.5">
              <TouchableOpacity
                onPress={() => leaveScreen(router, projectChatHref(projectId, contractorId))}
                className="w-10 h-10 bg-gray-100 rounded-full items-center justify-center mr-2"
              >
                <ArrowLeft size={20} color="#000000" weight="bold" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.replace('/(tabs)/home')}
                className="w-10 h-10 bg-black rounded-full items-center justify-center"
              >
                <House size={18} color="#FFFFFF" weight="bold" />
              </TouchableOpacity>
            </View>
            <View className="flex-1 min-w-0">
              <Text
                numberOfLines={headerChrome.titleMaxLines}
                ellipsizeMode="tail"
                className="text-black"
                style={{
                  fontFamily: 'Poppins_700Bold',
                  fontSize: headerChrome.titleFontSize,
                  lineHeight: headerChrome.titleLineHeight,
                }}
              >
                {project.name}
              </Text>
              <TouchableOpacity onPress={() => leaveScreen(router, projectChatHref(projectId, contractorId))}>
                <Text className="text-xs text-gray-500 mt-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>Back to chat</Text>
              </TouchableOpacity>
              <View className="flex-row items-center mt-1">
                <MapPin size={13} color="#737373" weight="regular" />
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  className="text-xs text-gray-500 ml-1 flex-1"
                  style={{ fontFamily: 'Poppins_400Regular' }}
                >
                  {project.address}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <>
            <View className="flex-row items-center mb-4">
              <TouchableOpacity
                onPress={() => leaveScreen(router, projectChatHref(projectId, contractorId))}
                className="w-10 h-10 bg-gray-100 rounded-full items-center justify-center mr-3"
              >
                <ArrowLeft size={22} color="#000000" weight="bold" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.replace('/(tabs)/home')}
                className="w-10 h-10 bg-black rounded-full items-center justify-center"
              >
                <House size={20} color="#FFFFFF" weight="bold" />
              </TouchableOpacity>
            </View>
            <Text
              numberOfLines={headerChrome.titleMaxLines}
              ellipsizeMode="tail"
              className="text-black mb-1"
              style={{
                fontFamily: 'Poppins_800ExtraBold',
                fontSize: headerChrome.titleFontSize,
                lineHeight: headerChrome.titleLineHeight,
              }}
            >
              {project.name}
            </Text>
            <TouchableOpacity onPress={() => leaveScreen(router, projectChatHref(projectId, contractorId))} className="mb-2">
              <Text className="text-sm text-gray-500" style={{ fontFamily: 'Poppins_600SemiBold' }}>Back to chat</Text>
            </TouchableOpacity>
            {(scopeDash as any)?.agreedVersion ? (
              <Text className="text-sm text-gray-500 mb-2" style={{ fontFamily: 'Poppins_400Regular' }}>Agreed version</Text>
            ) : null}
            <View className="flex-row items-center">
              <MapPin size={14} color="#737373" weight="regular" />
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                className="text-sm text-gray-500 ml-1 flex-1"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                {project.address}
              </Text>
            </View>
          </>
        )}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: horizontalPadding, paddingBottom: contentBottomPadding }}
        showsVerticalScrollIndicator={false}
      >
        {/* Current Stage Card */}
        <View className="bg-black rounded-3xl p-6 mb-6">
          <View className="flex-row justify-between items-start mb-4">
            <View className="flex-1">
              <Text 
                className="text-sm text-white/50 mb-1"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                Current Stage
              </Text>
              <Text 
                className="text-2xl text-white mb-2"
                style={{ fontFamily: 'Poppins_700Bold' }}
              >
                {currentStage?.name || project.currentStage || 'Not Started'}
              </Text>
              <View className="bg-white/20 rounded-full px-3 py-1 self-start mt-2">
                <Text 
                  className="text-white text-xs"
                  style={{ fontFamily: 'Poppins_500Medium' }}
                >
                  {currentStage?.status === 'in_progress' ? 'In Progress' : 
                   currentStage?.status === 'completed' ? 'Completed' : 'Not Started'}
                </Text>
              </View>
            </View>
            
            {/* Radial Progress */}
            <View className="items-center">
              <View className="w-24 h-24 rounded-full border-8 border-white/20 items-center justify-center">
                  <Text 
                    className="text-2xl text-white"
                  style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                  >
                  {progress}%
                  </Text>
              </View>
            </View>
          </View>

          <View className="bg-white/10 rounded-2xl p-4 mb-4">
            <View className="flex-row items-center mb-2">
              <HardHat size={18} color="#FFFFFF" weight="regular" />
              <Text 
                className="text-white/80 text-sm ml-2"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                General Contractor
              </Text>
            </View>
            <Text 
              className="text-white text-base"
              style={{ fontFamily: 'Poppins_600SemiBold' }}
            >
              {gcName}
            </Text>
          </View>

          <TouchableOpacity 
            onPress={() => {
              if (isTrackingUnlocked) {
                router.push(`/timeline?projectId=${projectId}`);
                return;
              }

              Alert.alert(
                'Tracking locked',
                paymentConfirmationStatus === 'declared'
                  ? 'Your payment is under review (up to 72 hours). Tracking will unlock once confirmed.'
                  : 'Complete your payment first to unlock tracking.',
                [
                  { text: 'OK', style: 'cancel' },
                  { text: 'Billing & Payments', onPress: () => router.push('/billing-payments') },
                ],
              );
            }}
            className={`rounded-full py-4 px-6 flex-row items-center justify-center ${
              isTrackingUnlocked ? 'bg-white' : 'bg-white/70'
            }`}
          >
            <Text 
              className="text-black text-base mr-2"
              style={{ fontFamily: 'Poppins_700Bold' }}
            >
              {isTrackingUnlocked ? 'View Full Timeline' : 'Tracking Locked'}
            </Text>
            {isTrackingUnlocked ? (
              <CaretRight size={20} color="#000000" weight="bold" />
            ) : (
              <Lock size={18} color="#000000" weight="regular" />
            )}
          </TouchableOpacity>
        </View>

        {/* Homebuilding payment / tracking unlock card */}
        {isHomebuilding && !isTrackingUnlocked && (
          <View style={cardShadowStyle} className="bg-gray-50 rounded-2xl p-6 mb-6 border border-gray-200">
            <View className="flex-row items-center mb-3">
              {paymentConfirmationStatus === 'declared' ? (
                <Clock size={22} color="#F59E0B" weight="bold" />
              ) : (
                <CreditCard size={22} color="#111827" weight="bold" />
              )}
              <Text className="text-xl text-black ml-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                {paymentConfirmationStatus === 'declared' ? 'Payment under review' : 'Payment required'}
              </Text>
            </View>

            <Text className="text-gray-600 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
              {paymentConfirmationStatus === 'declared'
                ? `Declared on ${declaredAt ? declaredAt.toLocaleDateString() : '—'}. Admin review in progress (up to 72 hours).`
                : externalPaymentLink
                  ? 'Use the payment instructions (Stripe invoice, Wise, Paystack, or Zelle). Then tap “I paid” in Billing & Payments.'
                  : 'Waiting for BuildMyHouse/GC to email payment instructions.'}
            </Text>

            {!!externalPaymentLink && (
              <TouchableOpacity
                onPress={openExternalPaymentLink}
                className="mt-4 bg-black rounded-xl py-3 flex-row items-center justify-center"
              >
                <ArrowSquareOut size={18} color="#FFFFFF" weight="bold" />
                <Text className="text-white text-sm ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Open payment link
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => router.push('/billing-payments')}
              className="mt-3 bg-white border border-gray-300 rounded-xl py-3 flex-row items-center justify-center"
            >
              <Text className="text-gray-900 text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Go to Billing & Payments
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Project Overview - GC Summary */}
        {aiAnalysis && (
          <View style={cardShadowStyle} className="bg-gray-50 rounded-2xl p-6 mb-6 border border-gray-200">
            <View className="flex-row items-center mb-4">
              <HardHat size={24} color="#000000" weight="regular" />
              <Text 
                className="text-xl text-black ml-2"
                style={{ fontFamily: 'Poppins_700Bold' }}
              >
                Project Summary
              </Text>
            </View>

            {/* Specs */}
            <View className="flex-row flex-wrap mb-4">
              {aiAnalysis.bedrooms && (
                <View className="bg-white rounded-full px-4 py-2 mr-2 mb-2 flex-row items-center border border-gray-200">
                  <Bed size={16} color="#000000" weight="regular" />
                  <Text className="text-black ml-2 text-sm" style={{ fontFamily: 'Poppins_500Medium' }}>
                    {aiAnalysis.bedrooms} Bed
                  </Text>
                </View>
              )}
              {aiAnalysis.bathrooms && (
                <View className="bg-white rounded-full px-4 py-2 mr-2 mb-2 flex-row items-center border border-gray-200">
                  <Bathtub size={16} color="#000000" weight="regular" />
                  <Text className="text-black ml-2 text-sm" style={{ fontFamily: 'Poppins_500Medium' }}>
                    {aiAnalysis.bathrooms} Bath
                  </Text>
                </View>
              )}
              {aiAnalysis.squareFootage && (
                <View className="bg-white rounded-full px-4 py-2 mr-2 mb-2 flex-row items-center border border-gray-200">
                  <ArrowsOut size={16} color="#000000" weight="regular" />
                  <Text className="text-black ml-2 text-sm" style={{ fontFamily: 'Poppins_500Medium' }}>
                    {aiAnalysis.squareFootage} sqft
                  </Text>
                </View>
              )}
            </View>

            {aiAnalysis.description && (
              <Text 
                className="text-gray-600 text-sm leading-5"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                {aiAnalysis.description}
              </Text>
            )}

            {!!(aiAnalysis.summary || aiAnalysis.notes) && (
              <View className="bg-black rounded-2xl p-4 mt-4">
                <Text className="text-white text-sm mb-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  GC Project Summary
                </Text>
                <Text className="text-gray-200 text-sm leading-6" style={{ fontFamily: 'Poppins_400Regular' }}>
                  {aiAnalysis.summary || aiAnalysis.notes}
                </Text>
              </View>
            )}
          </View>
        )}

        <View className="mb-6">
          <MoneyBreakdownCard
            summary={{
              hasHomeownerReceipts: extraScope ? extraPaid > 0 : moneySummary?.hasHomeownerReceipts,
              youSentIn: extraScope ? extraPaid : moneySummary?.youSentIn,
              stillWithBuildMyHouse: extraScope ? extraPaid : moneySummary?.stillWithBuildMyHouse,
              sentToContractor,
              paidToShopsForMaterials,
              paidToTeamMembers,
            }}
          />
        </View>

        {showStageFunding && stageStart ? (
          <View style={cardShadowStyle} className="bg-white rounded-2xl p-5 mb-6 border border-gray-200">
            <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 18, color: '#111111' }}>
              {stageStart.stageName}
            </Text>
            <Text className="mt-2" style={{ fontFamily: 'Poppins_400Regular', fontSize: 15, lineHeight: 22, color: '#374151' }}>
              {stageStart.requestedAt
                ? 'Your contractor wants to start this stage. '
                : 'This is the next step. '}
              Send {stageAmountLabel} for this stage to the payment account, then email the receipt. BuildMyHouse opens the stage after the payment is confirmed.
            </Text>
            {stageStart.homeownerReadyAt ? (
              <Text className="mt-3" style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 15, lineHeight: 22, color: '#111111' }}>
                Waiting for BuildMyHouse to confirm the payment.
              </Text>
            ) : (
              <TouchableOpacity
                onPress={() => fundStage.mutate(stageStart.stageId)}
                disabled={fundStage.isPending}
                accessibilityRole="button"
                className="bg-black rounded-full py-4 mt-4 items-center"
              >
                {fundStage.isPending ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-white" style={{ fontFamily: 'Poppins_700Bold' }}>
                    Start this step
                  </Text>
                )}
              </TouchableOpacity>
            )}
            {fundingMessage ? (
              <Text className="mt-3" style={{ fontFamily: 'Poppins_400Regular', fontSize: 14, lineHeight: 20, color: '#374151' }}>
                {fundingMessage}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Progress Timeline - Stages/Phases */}
        <View className="mb-6">
          <View className="flex-row items-center justify-between mb-4">
            <View className="flex-row items-center">
            <Calendar size={24} color="#000000" weight="regular" />
            <Text 
              className="text-xl text-black ml-2"
              style={{ fontFamily: 'Poppins_700Bold' }}
            >
                Progress Timeline
              </Text>
            </View>
            <Text 
              className="text-gray-500 text-sm"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              {completedStages}/{totalStages} Complete
            </Text>
          </View>
          
          {/* Display Stages if available, otherwise use phases from GC analysis */}
          {(stages.length > 0 ? stages : phases).map((item: any, index: number) => {
            const stageName = item.name || item;
            const stageStatus = item.status || 
              (index < completedStages ? 'completed' : 
               index === completedStages ? 'in_progress' : 'not_started');
            const estimatedDuration = item.estimatedDuration || item.duration || '';
            const estimatedCost = item.estimatedCost || item.cost || 0;

            return (
              <View 
                key={item.id || index}
                className={`${getStageStatusColor(stageStatus)} rounded-2xl p-4 mb-3 border`}
              >
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 mr-3">
                    <View className="flex-row items-center mb-2">
                      {getStageStatusIcon(stageStatus)}
                      <Text 
                        className="text-black text-base ml-2"
                        style={{ fontFamily: 'Poppins_600SemiBold' }}
                      >
                        {index + 1}. {stageName}
                      </Text>
                    </View>
                    {item.description && (
          <Text 
                        className="text-gray-600 text-sm mb-2"
                        style={{ fontFamily: 'Poppins_400Regular' }}
          >
                        {item.description}
          </Text>
                    )}
                    <View className="flex-row items-center mt-2">
                      {estimatedDuration && (
                        <View className="flex-row items-center mr-4">
                          <Clock size={14} color="#6b7280" weight="regular" />
          <Text 
                            className="text-gray-600 text-xs ml-1"
            style={{ fontFamily: 'Poppins_400Regular' }}
          >
                            {estimatedDuration}
                          </Text>
                        </View>
                      )}
                      {estimatedCost > 0 && (
                        <Text 
                          className="text-black text-sm"
                          style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                        >
                          ₦{estimatedCost.toLocaleString()}
          </Text>
                      )}
                    </View>
                  </View>
                </View>
              </View>
            );
          })}
        </View>

        {/* Ratings removed for MVP */}

        {/* Project Dates */}
        {(project.startDate || project.dueDate) && (
          <View style={cardShadowStyle} className="bg-gray-50 rounded-2xl p-6 mb-6 border border-gray-200">
            <View className="flex-row items-center mb-4">
              <Calendar size={24} color="#000000" weight="regular" />
              <Text 
                className="text-xl text-black ml-2"
                style={{ fontFamily: 'Poppins_700Bold' }}
              >
                Timeline
              </Text>
            </View>
            
            {project.startDate && (
              <View className="mb-3">
                <Text 
                  className="text-gray-500 text-sm mb-1"
                  style={{ fontFamily: 'Poppins_400Regular' }}
                >
                  Start Date
                </Text>
              <Text 
                className="text-black"
                style={{ fontFamily: 'Poppins_500Medium' }}
              >
                  {new Date(project.startDate).toLocaleDateString()}
              </Text>
              </View>
            )}
            
            {project.dueDate && (
              <View>
                <Text 
                  className="text-gray-500 text-sm mb-1"
                  style={{ fontFamily: 'Poppins_400Regular' }}
                >
                  Estimated Completion
                </Text>
                <Text 
                  className="text-black"
                  style={{ fontFamily: 'Poppins_500Medium' }}
                >
                  {new Date(project.dueDate).toLocaleDateString()}
                </Text>
              </View>
            )}
        </View>
        )}

        {/* Project Completion Congratulations & Rating */}
        {isProjectComplete && (
          <View style={cardShadowStyle} className="bg-green-50 rounded-3xl p-6 mb-6 border border-green-200">
            <View className="items-center mb-4">
              <View className="w-16 h-16 bg-green-600 rounded-full items-center justify-center mb-3">
                <Confetti size={32} color="#FFFFFF" weight="regular" />
              </View>
              <Text 
                className="text-2xl text-black mb-2 text-center"
                style={{ fontFamily: 'Poppins_800ExtraBold' }}
              >
                🎉 Congratulations!
              </Text>
              <Text 
                className="text-gray-700 text-center mb-1"
                style={{ fontFamily: 'Poppins_600SemiBold' }}
              >
                Your project is complete!
              </Text>
              <Text 
                className="text-gray-600 text-sm text-center"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                All stages have been successfully completed. Thank you for building with us!
              </Text>
            </View>

            {/* Important Notes */}
            <View style={cardShadowStyle} className="bg-white rounded-2xl p-4 mb-4 border border-green-200">
              <Text 
                className="text-black text-sm mb-2"
                style={{ fontFamily: 'Poppins_600SemiBold' }}
              >
                Important Notes:
              </Text>
              <Text 
                className="text-gray-600 text-xs mb-2"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                • Even though your project is marked as complete, you can always contact your GC to rework any stage that needs attention.
              </Text>
              <Text 
                className="text-gray-600 text-xs"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                • Your GC can still upload files, materials, and team members to any stage, as this project remains active forever.
              </Text>
            </View>

            {reviewDeepLink && (
              <View style={cardShadowStyle} className="bg-white rounded-2xl p-4 border border-green-200">
                <Text className="text-black text-sm mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Review your GC
                </Text>
                <Text className="text-gray-600 text-xs mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Rate the completed experience and select reasons that match your feedback.
                </Text>
                <TouchableOpacity
                  onPress={() => router.push(reviewDeepLink as any)}
                  className="bg-black rounded-xl py-3 items-center"
                >
                  <Text className="text-white text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Open review form
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Floating Chat Button */}
      <TouchableOpacity 
        onPress={() => router.push(projectChatHref(projectId, contractorId) as any)}
        className="absolute bottom-8 right-6 bg-black rounded-full p-5 shadow-lg"
      >
        <ChatCircle size={28} color="#FFFFFF" weight="regular" />
        {unreadCount > 0 && (
          <View className="absolute top-1 right-1 w-6 h-6 bg-red-600 rounded-full items-center justify-center border-2 border-white">
            <Text className="text-white text-xs" style={{ fontFamily: 'Poppins_700Bold' }}>
              {unreadCount > 9 ? '9+' : unreadCount}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}
