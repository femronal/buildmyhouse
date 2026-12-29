import { View, Text, ScrollView, TouchableOpacity, Image, Modal, ActivityIndicator, Linking, Alert, TextInput, useWindowDimensions, Platform } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { ArrowLeft, Package, Users, FileText, CheckCircle, File, VideoCamera, Image as ImageIcon, MusicNote, House, Phone, DownloadSimple, Lock, CreditCard, Clock, Warning, Check, CaretDown } from "phosphor-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useProject } from '@/hooks/useProject';
import { projectService } from '@/services/projectService';
import { getBackendAssetUrl } from '@/lib/image';
import { formatContractorPayoutLine } from '@/lib/contractor-payout-line';

const getFileIcon = (type: string) => {
  switch (type) {
    case "pdf":
    case "doc":
      return <FileText size={20} color="#FFFFFF" weight="regular" />;
    case "video":
      return <VideoCamera size={20} color="#FFFFFF" weight="regular" />;
    case "image":
      return <ImageIcon size={20} color="#FFFFFF" weight="regular" />;
    case "audio":
      return <MusicNote size={20} color="#FFFFFF" weight="regular" />;
    default:
      return <File size={20} color="#FFFFFF" weight="regular" />;
  }
};

const formatChangeStatus = (status: string) => {
  if (status === 'approved') return 'Approved';
  if (status === 'rejected') return 'Rejected';
  return 'Pending Review';
};

const getChangeStatusClasses = (status: string) => {
  if (status === 'approved') return { bg: 'bg-green-100', text: 'text-green-700' };
  if (status === 'rejected') return { bg: 'bg-red-100', text: 'text-red-700' };
  return { bg: 'bg-amber-100', text: 'text-amber-700' };
};

const countLabel = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`;

const provenanceToneColor = (tone?: string) => {
  if (tone === 'ok') return '#000000';
  if (tone === 'warn') return '#B45309';
  return '#6B7280';
};

const reviewForStage = (stage: any) => {
  const name = String(stage?.name || '').trim() || 'this stage';
  const objective = String(stage?.doneWhen || '').replace(/\s+/g, ' ').trim()
    || `This stage is done when ${name} matches the signed quote.`;
  const stored = Array.isArray(stage?.evidenceToReview)
    ? stage.evidenceToReview.map((item: unknown) => String(item || '').replace(/\s+/g, ' ').trim()).filter((item: string) => item.length > 8).slice(0, 6)
    : [];
  const checks = stored.length >= 2 ? stored : [
    `Confirm this is true on site: ${objective.replace(/\.$/, '')}.`,
    `Compare the work with the signed quote for “${name}”, including the materials, quantities, and locations named there.`,
    `Look for unfinished work, damage, or a substitution the quote did not include.`,
    `The photos and videos should show that finished work, not a different part of the project.`,
  ];
  return { objective, checks };
};

export default function StageDetailScreen() {
  const router = useRouter();
  const { id, stageId, name, status, projectId, tab, itemId } = useLocalSearchParams();
  const actualStageId = stageId || id; // Handle both 'id' and 'stageId' params
  const highlightId = String(itemId || '');
  const scrollRef = useRef<ScrollView>(null);
  const itemY = useRef<Record<string, number>>({});
  const [activeTab, setActiveTab] = useState<'materials' | 'team' | 'files'>('materials');
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentApproved, setPaymentApproved] = useState(false);
  const [showDisputeModal, setShowDisputeModal] = useState(false);
  const [selectedDisputeReasonIds, setSelectedDisputeReasonIds] = useState<string[]>([]);
  const [otherDisputeReason, setOtherDisputeReason] = useState('');
  
  const queryClient = useQueryClient();
  
  // Approve payment mutation
  const approvePaymentMutation = useMutation({
    mutationFn: async () => {
      const projId = typeof projectId === 'string' ? projectId : projectId?.[0] || '';
      const stageIdValue = typeof actualStageId === 'string' ? actualStageId : actualStageId?.[0] || '';
      if (!projId || !stageIdValue) {
        throw new Error('Missing project ID or stage ID');
      }
      return projectService.approveStagePayment(projId, stageIdValue);
    },
    onSuccess: (_, variables) => {
      const projId = typeof projectId === 'string' ? projectId : projectId?.[0] || '';
      queryClient.invalidateQueries({ queryKey: ['project', projId] });
      setPaymentApproved(true);
      Alert.alert('Success', 'Payment approved! Work has begun on this stage.');
    },
    onError: (error: any) => {
      Alert.alert('Error', error?.message || 'Failed to approve payment');
    },
  });

  const approveStageMutation = useMutation({
    mutationFn: async () => {
      const projId = typeof projectId === 'string' ? projectId : projectId?.[0] || '';
      const stageIdValue = typeof actualStageId === 'string' ? actualStageId : actualStageId?.[0] || '';
      return projectService.approveStage(projId, stageIdValue);
    },
    onSuccess: () => {
      const projId = typeof projectId === 'string' ? projectId : projectId?.[0] || '';
      queryClient.invalidateQueries({ queryKey: ['project', projId] });
      setShowApproveSheet(false);
    },
    onError: (error: any) => {
      Alert.alert('Could not approve', error?.message || 'Please try again.');
    },
  });

  const submitDisputeMutation = useMutation({
    mutationFn: async (payload: { reasons: string[]; otherReason?: string }) => {
      const resolvedProjectId = typeof projectId === 'string' ? projectId : projectId?.[0] || '';
      const resolvedStageId = typeof actualStageId === 'string' ? actualStageId : actualStageId?.[0] || '';
      if (!resolvedProjectId || !resolvedStageId) {
        throw new Error('Missing project or stage information');
      }
      return projectService.createStageDispute(resolvedProjectId, resolvedStageId, payload);
    },
  });

  // Fetch project to get stage data
  const { data: project, isLoading: loadingProject } = useProject(projectId as string || '');

  const stage = project?.stages?.find((s: any) => s.id === actualStageId) as any;
  
  // Use actual stage status from project data, fallback to URL param
  const actualStatus = stage?.status || status;
  const isWaiting = actualStatus === 'pending_homeowner_approval';
  const isComplete = actualStatus === 'complete' || actualStatus === 'completed';
  const isInProgress = actualStatus === 'in-progress' || actualStatus === 'in_progress';
  const [showApproveSheet, setShowApproveSheet] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const { width } = useWindowDimensions();
  const isCompactMobile = useMemo(() => width <= 768, [width]);
  const materials = stage?.materials || [];
  const teamMembers = stage?.teamMembers || [];
  const contactsOpen = stage?.contactsOpen === true || materials.some((item: any) => item.supplierContact) || teamMembers.some((item: any) => item.phone || item.email);

  useEffect(() => {
    const nextTab = String(tab || '');
    if (nextTab === 'materials' || nextTab === 'team' || nextTab === 'files') setActiveTab(nextTab);
  }, [tab]);

  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.getElementById(`stage-item-${highlightId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const y = itemY.current[highlightId];
      if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [highlightId, activeTab, materials.length, teamMembers.length]);
  const media = stage?.media || [];
  const documents = stage?.documents || [];
  const stageChangeRequests = (stage?.changeRequests || []) as any[];
  const stageReview = reviewForStage(stage);

  const openReceipt = (url?: string) => {
    if (!url) return;
    const resolvedUrl = getBackendAssetUrl(url);
    if (!resolvedUrl) return;
    Linking.openURL(resolvedUrl).catch(() => {});
  };

  const callSupplier = (phone?: string) => {
    if (!phone) return;
    Linking.openURL(`tel:${phone}`).catch(() => {});
  };

  const callTeamMember = (phone?: string) => {
    if (!phone) return;
    Linking.openURL(`tel:${phone}`).catch(() => {});
  };

  const openInvoice = (url?: string) => {
    if (!url) return;
    const resolvedUrl = getBackendAssetUrl(url);
    if (!resolvedUrl) return;
    Linking.openURL(resolvedUrl).catch(() => {});
  };

  const downloadFile = (url?: string, fileName?: string) => {
    if (!url) return;
    const resolvedUrl = getBackendAssetUrl(url);
    if (!resolvedUrl) return;
    Linking.openURL(resolvedUrl).catch(() => {});
  };
  const allFiles = [
    ...media.map((m: any) => ({ 
      ...m, 
      fileType: m.type === 'photo' ? 'image' : m.type === 'video' ? 'video' : 'file',
      isMedia: true, 
      name: m.caption || m.url?.split('/').pop() || 'Media',
      date: m.createdAt ? new Date(m.createdAt).toLocaleDateString() : 'Recent'
    })),
    ...documents.map((d: any) => ({ 
      ...d, 
      fileType: d.type === 'receipt' || d.type === 'invoice' ? 'pdf' : d.type === 'contract' ? 'doc' : 'file',
      isMedia: false, 
      name: d.name || d.url?.split('/').pop() || 'Document',
      date: d.createdAt ? new Date(d.createdAt).toLocaleDateString() : 'Recent'
    })),
  ];
  const checkedPhotos = media.filter((item: any) => (
    item?.type === 'photo'
    && item?.provenance
    && item.provenance.label !== 'Uploaded before photo checks'
  ));
  const photosOnSite = checkedPhotos.filter((item: any) => item.provenance.tone === 'ok').length;
  const photosToReview = checkedPhotos.filter((item: any) => item.provenance.tone === 'warn').length;
  const photoCheckSummary = checkedPhotos.length > 0
    ? `Photo checks: ${photosOnSite} taken on site, ${photosToReview} ${photosToReview === 1 ? 'needs' : 'need'} a look.`
    : '';

  const disputeReasonOptions = [
    ...(materials.length > 0
      ? [{
          id: 'materials-mismatch',
          label: 'Material uploads look incorrect (wrong item, quantity, quality, or price).',
        }]
      : []),
    ...(teamMembers.length > 0
      ? [{
          id: 'team-mismatch',
          label: 'Assigned team members uploaded for this stage do not match work on site.',
        }]
      : []),
    ...(allFiles.length > 0
      ? [
          {
            id: 'file-proof-mismatch',
            label: 'Uploaded receipts/invoices/files do not match this stage progress.',
          },
          {
            id: 'media-mismatch',
            label: 'Photos/videos uploaded do not reflect the actual site condition.',
          },
        ]
      : []),
    {
      id: 'delay-or-scope',
      label: 'Work delivered does not match the agreed scope for this stage.',
    },
    {
      id: 'safety-or-quality',
      label: 'There is a quality or safety concern with this stage.',
    },
    {
      id: 'other',
      label: 'Other',
    },
  ];

  const handleReportDispute = () => {
    setShowDisputeModal(true);
  };

  const toggleDisputeReason = (reasonId: string) => {
    setSelectedDisputeReasonIds((prev) => {
      if (prev.includes(reasonId)) {
        const next = prev.filter((id) => id !== reasonId);
        if (reasonId === 'other') {
          setOtherDisputeReason('');
        }
        return next;
      }
      return [...prev, reasonId];
    });
  };

  const handleCancelDispute = () => {
    setShowDisputeModal(false);
    setSelectedDisputeReasonIds([]);
    setOtherDisputeReason('');
  };

  const handleSubmitDispute = async () => {
    const requiresOtherText =
      selectedDisputeReasonIds.includes('other') && otherDisputeReason.trim().length === 0;

    if (selectedDisputeReasonIds.length === 0 || requiresOtherText) {
      Alert.alert(
        'Incomplete report',
        requiresOtherText
          ? 'Please describe your unique issue under "Other".'
          : 'Select at least one reason before submitting.',
      );
      return;
    }

    const selectedReasons = disputeReasonOptions
      .filter((reason) => selectedDisputeReasonIds.includes(reason.id))
      .map((reason) => reason.label);

    try {
      await submitDisputeMutation.mutateAsync({
        reasons: selectedReasons,
        otherReason: selectedDisputeReasonIds.includes('other') ? otherDisputeReason.trim() : undefined,
      });
      Alert.alert(
        'Dispute submitted',
        'Your dispute has been recorded. BuildMyHouse admin will review this stage and follow up shortly.',
      );
      handleCancelDispute();
    } catch (error: any) {
      Alert.alert('Could not submit dispute', error?.message || 'Please try again.');
    }
  };

  const handleApprovePayment = async () => {
    try {
      await approvePaymentMutation.mutateAsync();
      setTimeout(() => {
        setShowPaymentModal(false);
        if (router.canGoBack()) {
          router.back();
        } else {
          router.push('/(tabs)/home');
        }
      }, 1500);
    } catch {
      // Error is handled in mutation onError
    }
  };

  if (loadingProject) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="large" color="#000000" />
        <Text className="text-gray-500 mt-4" style={{ fontFamily: 'Poppins_400Regular' }}>
          Loading stage details...
        </Text>
      </View>
    );
  }

  // Derive an effective project type to handle legacy rows where projectType may be missing/mismatched.
  const projectType =
    ((project as any)?.projectType as string | undefined) ||
    (((project as any)?.aiAnalysis as any)?.projectType as string | undefined);
  const paymentConfirmationStatus =
    ((project as any)?.paymentConfirmationStatus as string | undefined) || 'not_declared';
  const hasCompletedPayment = Array.isArray((project as any)?.payments)
    ? (project as any).payments.some((p: any) => p?.status === 'completed')
    : false;
  const isPaymentSettled =
    paymentConfirmationStatus === 'confirmed' ||
    (project as any)?.status === 'active' ||
    hasCompletedPayment;
  const isTrackingLocked = projectType === 'homebuilding' && !isPaymentSettled;

  if (isTrackingLocked) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-6">
        <View className="w-16 h-16 bg-gray-100 rounded-full items-center justify-center mb-4">
          <Lock size={28} color="#000000" weight="regular" />
        </View>
        <Text className="text-black text-xl text-center" style={{ fontFamily: 'Poppins_700Bold' }}>
          Tracking locked
        </Text>
        <Text className="text-gray-600 text-sm text-center mt-2" style={{ fontFamily: 'Poppins_400Regular' }}>
          {paymentConfirmationStatus === 'declared'
            ? 'Your payment is under review (up to 72 hours). Tracking unlocks once confirmed.'
            : 'Complete your payment first to unlock stage tracking.'}
        </Text>

        <TouchableOpacity
          onPress={() => router.push('/billing-payments')}
          className="bg-black rounded-full py-4 px-8 mt-6"
        >
          <View className="flex-row items-center justify-center">
            {paymentConfirmationStatus === 'declared' ? (
              <Clock size={18} color="#FFFFFF" weight="regular" />
            ) : (
              <CreditCard size={18} color="#FFFFFF" weight="regular" />
            )}
            <Text className="text-white ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
              Billing & Payments
            </Text>
          </View>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-white">
      <View className="pt-16 px-6 pb-4">
        <View className="flex-row items-center justify-between mb-4">
          <View className="flex-row items-center">
            <TouchableOpacity 
              onPress={() => router.canGoBack() ? router.back() : router.push('/(tabs)/home')} 
              className="w-10 h-10 bg-gray-100 rounded-full items-center justify-center mr-3"
            >
              <ArrowLeft size={22} color="#000000" weight="bold" />
            </TouchableOpacity>
            <TouchableOpacity 
              onPress={() => router.push('/(tabs)/home')} 
              className="w-10 h-10 bg-black rounded-full items-center justify-center"
            >
              <House size={20} color="#FFFFFF" weight="bold" />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            onPress={handleReportDispute}
            className="w-9 h-9 rounded-full border border-red-200 bg-red-50 items-center justify-center"
            accessibilityLabel="Report dispute"
          >
            <Warning size={16} color="#DC2626" weight="bold" />
          </TouchableOpacity>
        </View>
        
        <Text 
          className="text-3xl text-black mb-2"
          style={{ fontFamily: 'Poppins_800ExtraBold' }}
        >
          {name}
        </Text>
        {stageReview.objective ? (
          <Text className="text-gray-600 text-sm mb-2" style={{ fontFamily: 'Poppins_400Regular', lineHeight: 20 }}>
            Done when: {stageReview.objective}
          </Text>
        ) : null}
        <View className={`rounded-full px-3 py-1 self-start ${isComplete ? 'bg-black' : isInProgress ? 'bg-green-100 border border-green-600' : 'bg-gray-100 border border-black'}`}>
          <Text 
            className={`text-xs ${isComplete ? 'text-white' : isInProgress ? 'text-green-700' : 'text-black'}`}
            style={{ fontFamily: 'Poppins_500Medium' }}
          >
            {isComplete ? 'Complete' : isInProgress ? 'Work in Progress' : 'Pending Payment'}
          </Text>
        </View>
      </View>

      {/* Tab Navigation */}
      <View className="flex-row px-6 mb-4">
        <TouchableOpacity
          onPress={() => setActiveTab('materials')}
          className={`flex-1 py-3 border-b-2 ${
            activeTab === 'materials' ? 'border-black' : 'border-gray-200'
          }`}
        >
          <View className="flex-row items-center justify-center">
            <Package size={20} color={activeTab === 'materials' ? '#000000' : '#A3A3A3'} weight="regular" />
            <Text 
              className={`ml-2 ${activeTab === 'materials' ? 'text-black' : 'text-gray-400'}`}
              style={{ fontFamily: 'Poppins_500Medium' }}
            >
              Materials
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('team')}
          className={`flex-1 py-3 border-b-2 ${
            activeTab === 'team' ? 'border-black' : 'border-gray-200'
          }`}
        >
          <View className="flex-row items-center justify-center">
            <Users size={20} color={activeTab === 'team' ? '#000000' : '#A3A3A3'} weight="regular" />
            <Text 
              className={`ml-2 ${activeTab === 'team' ? 'text-black' : 'text-gray-400'}`}
              style={{ fontFamily: 'Poppins_500Medium' }}
            >
              Team
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('files')}
          className={`flex-1 py-3 border-b-2 ${
            activeTab === 'files' ? 'border-black' : 'border-gray-200'
          }`}
        >
          <View className="flex-row items-center justify-center">
            <FileText size={20} color={activeTab === 'files' ? '#000000' : '#A3A3A3'} weight="regular" />
            <Text 
              className={`ml-2 ${activeTab === 'files' ? 'text-black' : 'text-gray-400'}`}
              style={{ fontFamily: 'Poppins_500Medium' }}
            >
              Files
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: isCompactMobile ? (isInProgress ? 88 : 120) : 140 }}
      >
        {stage ? (
          <View className="mb-5 rounded-2xl border border-gray-200 bg-white p-4">
            <TouchableOpacity
              onPress={() => setEvidenceOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityLabel={evidenceOpen ? 'Hide evidence to review' : 'Expand evidence to review'}
              accessibilityState={{ expanded: evidenceOpen }}
              className="flex-row items-center justify-between"
            >
              <View className="flex-1 pr-3">
                <Text className="text-black text-base" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Evidence to review
                </Text>
                {!evidenceOpen ? (
                  <Text className="text-gray-500 text-xs mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                    {stageReview.checks.length} checks for this stage
                  </Text>
                ) : null}
              </View>
              <View className="flex-row items-center">
                <Text className="text-black text-xs mr-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  {evidenceOpen ? 'Hide' : 'Expand'}
                </Text>
                <View style={{ transform: [{ rotate: evidenceOpen ? '180deg' : '0deg' }] }}>
                  <CaretDown size={14} color="#000000" weight="bold" />
                </View>
              </View>
            </TouchableOpacity>
            {evidenceOpen ? (
              <View className="mt-3">
                <Text className="text-gray-500 text-xs mb-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Done when
                </Text>
                <Text className="text-black text-sm mb-3" style={{ fontFamily: 'Poppins_400Regular', lineHeight: 20 }}>
                  {stageReview.objective}
                </Text>
                <Text className="text-gray-500 text-xs mb-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Check these before you approve
                </Text>
                {stageReview.checks.map((item, index) => (
                  <Text
                    key={`${index}-${item}`}
                    className="text-gray-800 text-sm mb-2"
                    style={{ fontFamily: 'Poppins_400Regular', lineHeight: 20 }}
                  >
                    {index + 1}. {item}
                  </Text>
                ))}
                <Text className="text-gray-800 text-sm mt-1" style={{ fontFamily: 'Poppins_500Medium', lineHeight: 20 }}>
                  Before you approve, have an independent inspector look at the site.
                </Text>
                <Text className="text-gray-500 text-xs mt-2" style={{ fontFamily: 'Poppins_400Regular', lineHeight: 18 }}>
                  If you are not happy with the work, tap the dispute icon at the top right.
                </Text>
                <Text className="text-gray-400 text-xs mt-2" style={{ fontFamily: 'Poppins_400Regular' }}>
                  {countLabel(media.filter((item: any) => item.type === 'photo').length, 'photo', 'photos')}, {countLabel(media.filter((item: any) => item.type === 'video').length, 'video', 'videos')}, {countLabel(teamMembers.length, 'team member', 'team members')}, {countLabel(materials.length, 'material', 'materials')}, {countLabel(documents.length, 'file', 'files')}.
                </Text>
                {photoCheckSummary ? (
                  <Text className="text-gray-500 text-xs mt-2" style={{ fontFamily: 'Poppins_400Regular', lineHeight: 18 }}>
                    {photoCheckSummary}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}
        {stageChangeRequests.length > 0 && (
          <View className="mb-5 rounded-2xl border border-gray-200 bg-gray-50 p-4">
            <Text className="text-black text-base mb-1" style={{ fontFamily: 'Poppins_700Bold' }}>
              Stage Change Log
            </Text>
            <Text className="text-gray-600 text-xs mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>
              Admin-verified scope changes for this stage.
            </Text>

            <View className="gap-3">
              {stageChangeRequests.slice(0, 3).map((request: any, index: number) => {
                const statusStyles = getChangeStatusClasses(request.status);
                return (
                  <View
                    key={request.id || index}
                    className="bg-white rounded-xl border border-gray-200 p-3"
                  >
                    <View className="flex-row items-center justify-between mb-2">
                      <View className={`rounded-full px-2.5 py-1 ${statusStyles.bg}`}>
                        <Text className={`text-[11px] ${statusStyles.text}`} style={{ fontFamily: 'Poppins_600SemiBold' }}>
                          {formatChangeStatus(request.status)}
                        </Text>
                      </View>
                      <Text className="text-gray-500 text-[11px]" style={{ fontFamily: 'Poppins_400Regular' }}>
                        {request.createdAt ? new Date(request.createdAt).toLocaleDateString() : 'Recent'}
                      </Text>
                    </View>

                    <View className="flex-row flex-wrap mb-2">
                      {(request.requestTypes || []).map((type: string) => (
                        <View key={`${request.id}-${type}`} className="bg-gray-100 rounded-full px-2 py-1 mr-1 mb-1">
                          <Text className="text-gray-700 text-[10px]" style={{ fontFamily: 'Poppins_500Medium' }}>
                            {type.replace(/_/g, ' ')}
                          </Text>
                        </View>
                      ))}
                    </View>

                    {!!request.additionalAmount && (
                      <Text className="text-gray-700 text-xs mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>
                        +₦{Number(request.additionalAmount).toLocaleString()} approved
                      </Text>
                    )}
                    {!!request.additionalDurationDays && (
                      <Text className="text-gray-700 text-xs mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>
                        +{request.additionalDurationDays} day(s) added
                      </Text>
                    )}
                    {!!request.siteChangeDetails && (
                      <Text className="text-gray-700 text-xs mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>
                        Site note: {request.siteChangeDetails}
                      </Text>
                    )}
                    {!!request.adminReviewNote && (
                      <Text className="text-gray-600 text-xs mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                        Admin note: {request.adminReviewNote}
                      </Text>
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Materials Tab */}
        {activeTab === 'materials' && (
          <View className="pb-32">
            {!contactsOpen && materials.length > 0 ? (
              <Text className="text-gray-500 text-sm mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>
                Supplier contact shows once the first stage of this scope is funded.
              </Text>
            ) : null}
            {materials.length === 0 ? (
              <View className="bg-gray-50 rounded-2xl p-6 items-center border border-gray-200">
                <Package size={48} color="#D4D4D4" weight="light" />
                <Text className="text-gray-400 text-lg mt-4" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  No Materials Yet
                </Text>
                <Text className="text-gray-500 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Materials will appear here once the GC adds them
                </Text>
              </View>
            ) : (
              materials.map((material: any, index: number) => (
                <View
                  key={material.id || index}
                  nativeID={material.id ? `stage-item-${material.id}` : undefined}
                  onLayout={(event) => { if (material.id) itemY.current[material.id] = event.nativeEvent.layout.y; }}
                  className={`bg-white rounded-2xl mb-4 overflow-hidden border relative ${highlightId && material.id === highlightId ? 'border-[#C6F432] border-2' : 'border-gray-200'}`}
                >
                  <View className="flex-row items-center">
                    {material.photoUrl ? (
                      <View className="w-24 h-24 ml-3 rounded-xl overflow-hidden bg-gray-100">
                        <Image
                          source={{ uri: getBackendAssetUrl(material.photoUrl) || material.photoUrl }}
                          className="w-full h-full"
                          resizeMode="cover"
                        />
                      </View>
                    ) : (
                      <View className="w-24 h-24 ml-3 rounded-xl bg-gray-100 items-center justify-center">
                        <Package size={32} color="#A3A3A3" weight="regular" />
                      </View>
                    )}
                    <View className="flex-1 p-4 justify-center">
                      <Text 
                        className="text-base text-black mb-1"
                        style={{ fontFamily: 'Poppins_700Bold' }}
                      >
                        {material.name}
                      </Text>
                      <Text 
                        className="text-gray-500 text-sm mb-2"
                        style={{ fontFamily: 'Poppins_400Regular' }}
                      >
                        {material.supplier || 'No supplier'} • {material.quantity} {material.unit}
                      </Text>
                      {material.brand && (
                        <Text 
                          className="text-gray-500 text-xs mb-2"
                          style={{ fontFamily: 'Poppins_400Regular' }}
                        >
                          Brand: {material.brand}
                        </Text>
                      )}
                      <Text 
                        className="text-black text-sm"
                        style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                      >
                        ₦{(material.totalPrice || 0).toLocaleString()}
                      </Text>
                    </View>
                  </View>
                  {/* Quick actions - bottom right */}
                  <View className="absolute bottom-3 right-3 flex-row">
                    <TouchableOpacity
                      onPress={() => openReceipt(material.receiptUrl)}
                      className="w-8 h-8 rounded-full bg-black/80 items-center justify-center mr-2"
                      accessibilityLabel="Download receipt"
                    >
                      <DownloadSimple size={16} color="#FFFFFF" weight="bold" />
                    </TouchableOpacity>
                    {(material.supplierContact || material.supplierPhone) ? (
                    <TouchableOpacity
                      onPress={() => callSupplier(material.supplierContact || material.supplierPhone)}
                      className="w-8 h-8 rounded-full bg-emerald-600 items-center justify-center"
                      accessibilityLabel="Call supplier"
                    >
                      <Phone size={16} color="#FFFFFF" weight="regular" />
                    </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Team Tab */}
        {activeTab === 'team' && (
          <View className="pb-32">
            {!contactsOpen && teamMembers.length > 0 ? (
              <Text className="text-gray-500 text-sm mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>
                Phone and email show once the first stage of this scope is funded.
              </Text>
            ) : null}
            {teamMembers.length === 0 ? (
              <View className="bg-gray-50 rounded-2xl p-6 items-center border border-gray-200">
                <Users size={48} color="#D4D4D4" weight="light" />
                <Text className="text-gray-400 text-lg mt-4" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  No Team Members Yet
                </Text>
                <Text className="text-gray-500 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Team members will appear here once the GC adds them
                </Text>
              </View>
            ) : (
              teamMembers.map((member: any, index: number) => (
                <View
                  key={member.id || index}
                  nativeID={member.id ? `stage-item-${member.id}` : undefined}
                  onLayout={(event) => { if (member.id) itemY.current[member.id] = event.nativeEvent.layout.y; }}
                  className={`bg-white rounded-2xl mb-4 overflow-hidden border relative ${highlightId && member.id === highlightId ? 'border-[#C6F432] border-2' : 'border-gray-200'}`}
                >
                  <View className="flex-row p-4">
                    {member.photoUrl ? (
                      <Image
                        source={{ uri: member.photoUrl }}
                        className="w-20 h-20 rounded-2xl bg-white"
                        resizeMode="cover"
                      />
                    ) : (
                      <View className="w-20 h-20 bg-gray-100 rounded-2xl items-center justify-center">
                        <Users size={32} color="#A3A3A3" weight="regular" />
                      </View>
                    )}
                    <View className="flex-1 ml-4 justify-center">
                      <Text 
                        className="text-lg text-black mb-1"
                        style={{ fontFamily: 'Poppins_700Bold' }}
                      >
                        {member.name}
                      </Text>
                      <Text 
                        className="text-black mb-1"
                        style={{ fontFamily: 'Poppins_500Medium' }}
                      >
                        {member.role}
                      </Text>
                      {member.email && (
                        <Text 
                          className="text-gray-500 text-sm mb-1"
                          style={{ fontFamily: 'Poppins_400Regular' }}
                        >
                          ✉️ {member.email}
                        </Text>
                      )}
                      {member.dailyRate && (
                        <Text 
                          className="text-gray-500 text-xs mt-1"
                          style={{ fontFamily: 'Poppins_400Regular' }}
                        >
                          ₦{member.dailyRate.toLocaleString()}/{member.rateType || 'day'}
                        </Text>
                      )}
                    </View>
                  </View>
                  {/* Quick actions - bottom right */}
                  <View className="absolute bottom-3 right-3 flex-row">
                    <TouchableOpacity
                      onPress={() => openInvoice(member.invoiceUrl)}
                      className="w-8 h-8 rounded-full bg-black/80 items-center justify-center mr-2"
                      accessibilityLabel="Download invoice"
                    >
                      <DownloadSimple size={16} color="#FFFFFF" weight="bold" />
                    </TouchableOpacity>
                    {member.phone ? (
                    <TouchableOpacity
                      onPress={() => callTeamMember(member.phone)}
                      className="w-8 h-8 rounded-full bg-emerald-600 items-center justify-center"
                      accessibilityLabel="Call sub-contractor"
                    >
                      <Phone size={16} color="#FFFFFF" weight="regular" />
                    </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Files Tab */}
        {activeTab === 'files' && (
          <View className="pb-32">
            {allFiles.length === 0 ? (
              <View className="bg-gray-50 rounded-2xl p-6 items-center border border-gray-200">
                <FileText size={48} color="#D4D4D4" weight="light" />
                <Text className="text-gray-400 text-lg mt-4" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  No Files Yet
                </Text>
                <Text className="text-gray-500 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Files, photos, and videos will appear here once the GC uploads them
                </Text>
              </View>
            ) : (
              allFiles.map((file: any, index: number) => (
                <View 
                  key={file.id || index}
                  nativeID={file.id ? `stage-item-${file.id}` : undefined}
                  onLayout={(event) => { if (file.id) itemY.current[file.id] = event.nativeEvent.layout.y; }}
                  className={`bg-gray-50 rounded-2xl p-4 mb-3 flex-row items-center border ${highlightId && file.id === highlightId ? 'border-[#C6F432] border-2' : 'border-gray-200'}`}
                >
                  <View className="w-12 h-12 bg-black rounded-xl items-center justify-center">
                    {getFileIcon(file.fileType || 'file')}
                  </View>
                  <View className="flex-1 ml-4">
                    <Text 
                      className="text-black text-base"
                      style={{ fontFamily: 'Poppins_500Medium' }}
                      numberOfLines={1}
                    >
                      {file.name}
                    </Text>
                    <Text 
                      className="text-gray-500 text-sm"
                      style={{ fontFamily: 'Poppins_400Regular' }}
                    >
                      {file.date}
                    </Text>
                    {file.isMedia && file.provenance?.label ? (
                      <Text style={{ color: provenanceToneColor(file.provenance.tone), fontFamily: 'Poppins_400Regular', fontSize: 12 }}>
                        {file.provenance.label}
                      </Text>
                    ) : null}
                    {file.isMedia && file.provenance?.duplicateLabel ? (
                      <Text style={{ color: '#B45309', fontFamily: 'Poppins_400Regular', fontSize: 12 }}>
                        {file.provenance.duplicateLabel}
                      </Text>
                    ) : null}
                  </View>
                  {/* Download button */}
                  <TouchableOpacity
                    onPress={() => downloadFile(file.url, file.name)}
                    className="w-9 h-9 rounded-full bg-black items-center justify-center"
                    accessibilityLabel="Download file"
                  >
                    <DownloadSimple size={16} color="#FFFFFF" weight="bold" />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* Fixed Bottom Section */}
      <View
        className="absolute bottom-0 left-0 right-0 bg-white border-t border-gray-200"
        style={{
          paddingHorizontal: isCompactMobile && isInProgress ? 16 : 24,
          paddingVertical: isCompactMobile && isInProgress ? 10 : 24,
        }}
      >
        {isWaiting ? (
          <TouchableOpacity
            onPress={() => setShowApproveSheet(true)}
            className="bg-black rounded-full py-5 px-8"
            disabled={approveStageMutation.isPending}
          >
            <Text className="text-white text-lg text-center" style={{ fontFamily: 'Poppins_700Bold' }}>
              Approve
            </Text>
          </TouchableOpacity>
        ) : isComplete ? (
          <View className="bg-black rounded-2xl p-5">
            <View className="flex-row items-center justify-center mb-2">
              <CheckCircle size={24} color="#FFFFFF" weight="fill" />
              <Text 
                className="text-white text-lg ml-2"
                style={{ fontFamily: 'Poppins_700Bold' }}
              >
                Stage Completed!
              </Text>
            </View>
            <Text 
              className="text-white/70 text-center text-sm"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Congratulations! This stage has been successfully completed.
            </Text>
            {stage?.approvedAt && stage?.approvalMethod !== 'admin_on_behalf' ? (
              <Text className="text-white/80 text-center text-sm mt-2" style={{ fontFamily: 'Poppins_400Regular' }}>
                Approved by you on {new Date(stage.approvedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
              </Text>
            ) : null}
          </View>
        ) : isInProgress ? (
          <View
            className={`bg-green-100 border border-green-600 ${
              isCompactMobile ? 'rounded-xl px-3 py-2.5' : 'rounded-2xl p-4'
            }`}
          >
            <View className={`flex-row items-center ${isCompactMobile ? '' : 'justify-center mb-2'}`}>
              <CheckCircle size={isCompactMobile ? 16 : 18} color="#16A34A" weight="fill" />
              <Text
                className={`text-green-700 ml-2 ${isCompactMobile ? 'text-sm flex-1' : 'text-base'}`}
                style={{ fontFamily: 'Poppins_700Bold', lineHeight: isCompactMobile ? 18 : 22 }}
              >
                Payment approved. Work in progress
              </Text>
            </View>
            {!isCompactMobile ? (
              <Text
                className="text-green-600 text-center text-xs"
                style={{ fontFamily: 'Poppins_400Regular' }}
              >
                The GC is now working on this stage. It will be marked complete when finished.
              </Text>
            ) : (
              <Text
                className="text-green-600 text-xs mt-1 ml-6"
                style={{ fontFamily: 'Poppins_400Regular', lineHeight: 16 }}
              >
                GC is working on this stage.
              </Text>
            )}
          </View>
        ) : (
          <>
            <TouchableOpacity
              onPress={() => setShowPaymentModal(true)}
              className="bg-black rounded-full py-5 px-8"
              disabled={approvePaymentMutation.isPending}
            >
              {approvePaymentMutation.isPending ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text 
                  className="text-white text-lg text-center"
                  style={{ fontFamily: 'Poppins_700Bold' }}
                >
                  Approve Payment
                </Text>
              )}
            </TouchableOpacity>
            <Text 
              className="text-gray-500 text-xs text-center mt-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Approve payment to allow your GC to commence work on this stage
            </Text>
          </>
        )}
        {(stage?.contractorPayouts || []).length ? (
          <View className="bg-black rounded-2xl p-4 mt-3">
            <Text className="text-white/80 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
              Money sent to your contractor
            </Text>
            {[...(stage?.contractorPayouts || [])]
              .sort((left, right) => new Date(left.sentAt).getTime() - new Date(right.sentAt).getTime())
              .map((payout) => (
                <Text key={payout.id} className="text-white/80 text-sm mt-2" style={{ fontFamily: 'Poppins_400Regular' }}>
                  {formatContractorPayoutLine(payout)}
                </Text>
              ))}
          </View>
        ) : null}
      </View>

      <Modal visible={showApproveSheet} transparent animationType="slide" onRequestClose={() => setShowApproveSheet(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setShowApproveSheet(false)} className="flex-1 bg-black/50 justify-end">
          <TouchableOpacity activeOpacity={1} className="bg-white rounded-t-3xl px-6 pt-6 pb-8">
            <Text className="text-black text-xl" style={{ fontFamily: 'Poppins_700Bold' }}>
              Approve this stage as complete?
            </Text>
            <Text className="text-black text-base mt-3" style={{ fontFamily: 'Poppins_400Regular' }}>
              You are confirming that the work and evidence for {stage?.name || name} are acceptable.
            </Text>
            {stageReview.objective ? (
              <Text className="text-black text-base mt-3" style={{ fontFamily: 'Poppins_400Regular' }}>
                Done when: {stageReview.objective}
              </Text>
            ) : null}
            <TouchableOpacity
              onPress={() => approveStageMutation.mutate()}
              className="bg-black rounded-full py-4 mt-6"
            >
              <Text className="text-white text-center" style={{ fontFamily: 'Poppins_700Bold' }}>
                {approveStageMutation.isPending ? 'Approving' : 'Approve'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowApproveSheet(false)} className="py-4">
              <Text className="text-gray-600 text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>Not yet</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Payment Modal */}
      <Modal
        visible={showDisputeModal}
        animationType="fade"
        transparent={true}
        onRequestClose={handleCancelDispute}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-white rounded-3xl p-6 w-full max-w-md max-h-[80vh]">
            <Text
              className="text-2xl text-black mb-2"
              style={{ fontFamily: 'Poppins_700Bold' }}
            >
              Report Stage Dispute
            </Text>
            <Text
              className="text-gray-600 text-sm mb-4"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Select one or more reasons for disputing this stage.
            </Text>

            <ScrollView className="max-h-[44vh]" showsVerticalScrollIndicator={false}>
              {disputeReasonOptions.map((reason) => {
                const isSelected = selectedDisputeReasonIds.includes(reason.id);
                return (
                  <View key={reason.id} className="mb-3">
                    <TouchableOpacity
                      onPress={() => toggleDisputeReason(reason.id)}
                      className={`rounded-2xl border p-3 flex-row items-start ${
                        isSelected ? 'bg-black border-black' : 'bg-gray-50 border-gray-200'
                      }`}
                    >
                      <View
                        className={`w-5 h-5 rounded border mt-0.5 mr-3 items-center justify-center ${
                          isSelected ? 'border-white bg-white' : 'border-gray-400 bg-white'
                        }`}
                      >
                        {isSelected ? <Check size={13} color="#000000" weight="bold" /> : null}
                      </View>
                      <Text
                        className={`flex-1 text-sm ${isSelected ? 'text-white' : 'text-gray-800'}`}
                        style={{ fontFamily: 'Poppins_400Regular' }}
                      >
                        {reason.label}
                      </Text>
                    </TouchableOpacity>

                    {reason.id === 'other' && isSelected ? (
                      <View className="mt-2">
                        <TextInput
                          value={otherDisputeReason}
                          onChangeText={setOtherDisputeReason}
                          placeholder="Describe your unique issue"
                          placeholderTextColor="#9CA3AF"
                          multiline
                          numberOfLines={3}
                          className="border border-gray-300 rounded-xl px-3 py-2 text-black"
                          style={{ fontFamily: 'Poppins_400Regular', textAlignVertical: 'top' }}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </ScrollView>

            <View className="flex-row gap-2 mt-4">
              <TouchableOpacity
                onPress={handleCancelDispute}
                className="flex-1 py-3 rounded-xl border border-gray-300"
              >
                <Text
                  className="text-center text-gray-700"
                  style={{ fontFamily: 'Poppins_600SemiBold' }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSubmitDispute}
                disabled={submitDisputeMutation.isPending}
                className="flex-1 py-3 rounded-xl bg-black disabled:opacity-60"
              >
                <Text
                  className="text-center text-white"
                  style={{ fontFamily: 'Poppins_600SemiBold' }}
                >
                  {submitDisputeMutation.isPending ? 'Submitting...' : 'Submit Dispute'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Payment Modal */}
      <Modal
        visible={showPaymentModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowPaymentModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-white rounded-3xl p-8 w-full max-w-md">
            {!paymentApproved ? (
              <>
                <Text 
                  className="text-3xl text-black mb-4 text-center"
                  style={{ fontFamily: 'Poppins_800ExtraBold' }}
                >
                  Approve Payment
                </Text>
                
                <View className="bg-gray-50 rounded-2xl p-6 mb-6 border border-gray-200">
                  <View className="flex-row justify-between mb-3">
                    <Text 
                      className="text-gray-500"
                      style={{ fontFamily: 'Poppins_400Regular' }}
                    >
                      Stage
                    </Text>
                    <Text 
                      className="text-black"
                      style={{ fontFamily: 'Poppins_500Medium' }}
                    >
                      {name}
                    </Text>
                  </View>
                  
                  <View className="flex-row justify-between">
                    <Text 
                      className="text-gray-500"
                      style={{ fontFamily: 'Poppins_400Regular' }}
                    >
                      Amount
                    </Text>
                    <Text 
                      className="text-2xl text-black"
                      style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                    >
                      ₦{(stage?.estimatedCost || 0).toLocaleString()}
                    </Text>
                  </View>
                </View>

                <View className="bg-gray-50 rounded-xl p-4 mb-6 border border-gray-200">
                  <Text 
                    className="text-gray-600 text-sm text-center"
                    style={{ fontFamily: 'Poppins_400Regular' }}
                  >
                    Once payment is approved, all materials and team members will be deployed to the site ASAP.
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={handleApprovePayment}
                  className="bg-black rounded-full py-5 px-8 mb-3"
                >
                  <Text 
                    className="text-white text-lg text-center"
                    style={{ fontFamily: 'Poppins_700Bold' }}
                  >
                    Confirm Payment
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowPaymentModal(false)}
                  className="py-3"
                >
                  <Text 
                    className="text-gray-500 text-center"
                    style={{ fontFamily: 'Poppins_500Medium' }}
                  >
                    Cancel
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <View className="items-center py-8">
                <CheckCircle size={80} color="#000000" weight="fill" />
                <Text 
                  className="text-2xl text-black mt-6 text-center"
                  style={{ fontFamily: 'Poppins_800ExtraBold' }}
                >
                  Payment Approved!
                </Text>
                <Text 
                  className="text-gray-500 mt-2 text-center"
                  style={{ fontFamily: 'Poppins_400Regular' }}
                >
                  Materials and team will be deployed shortly.
                </Text>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
