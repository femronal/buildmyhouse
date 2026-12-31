import { View, Text, ScrollView, TouchableOpacity, Image, TextInput, Switch, Alert, Modal, ActivityIndicator, Platform, Share, Linking, BackHandler, Pressable } from "react-native";
import { useRouter, useNavigation, useLocalSearchParams } from "expo-router";
import { ArrowLeft, User, Settings, Shield, FileText, HelpCircle, LogOut, ChevronRight, Building2, Award, Mail, Phone, MapPin, Calendar, Banknote, CheckCircle, Edit2, Plus, Trash2, Smartphone, Wrench, Star, UserPlus, Briefcase, Tag, MessageCircle, Camera, Hourglass } from "lucide-react-native";
import { GC_WHATSAPP_URL } from "@/lib/whatsapp-support";
import { InviteClientSheet } from "@/components/InviteClientSheet";
import { useState, useEffect, useRef, useCallback } from "react";
import { clearAuthToken } from "@/lib/auth";
import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {
  useGCProfile,
  useUpdateGCProfile,
  useCreateCertification,
  useUpsertVerificationDocument,
} from "@/hooks/useGCProfile";
import { useUpdateCurrentUser } from "@/hooks/useUpdateCurrentUser";
import { useChangePassword } from "@/hooks/useChangePassword";
import { useUploadProfilePicture } from "@/hooks/useUploadProfilePicture";
import { useMyProjects } from "@/hooks/useProjects";
import { useBankAccounts, useBankAccount, useCreateBankAccount, useUpdateBankAccount, useDeleteBankAccount } from "@/hooks/useBankAccounts";
import { getBackendAssetUrl } from "@/lib/image";
import { uploadFile } from "@/utils/fileUpload";
import { friendlyUploadError } from "@/lib/upload-rules";
import { useAppAlert } from "../../components/AppAlertProvider";
import { useResponsivePadding } from "@/lib/responsive-layout";
import { StateLgaPicker } from "@/components/location/StateLgaPicker";
import { composeLocationLabel, parseLocationToStateLga } from "@/lib/nigeria-lgas";

function profileInitials(name?: string | null) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
  return letters || 'GC';
}

function existingProjectPhoto(project: any): string {
  const homeownerPhotos = project?.homeownerFiles?.photoUrls || project?.homeownerFiles?.photos;
  const direct = [
    project?.projectImageUrl,
    project?.coverImageUrl,
    project?.imageUrl,
    project?.thumbnailUrl,
    project?.photoUrl,
    Array.isArray(homeownerPhotos) ? homeownerPhotos[0] : '',
  ]
    .map((value) => String(value || '').trim())
    .find(Boolean);
  if (direct) return direct;
  let analysis = project?.aiAnalysis;
  if (typeof analysis === 'string') {
    try {
      analysis = JSON.parse(analysis);
    } catch {
      analysis = null;
    }
  }
  const listed = Array.isArray(analysis?.projectImageUrls) ? String(analysis.projectImageUrls[0] || '').trim() : '';
  return String(analysis?.projectImageUrl || listed || '').trim();
}

function jobArea(project: any) {
  const city = String(project?.city || '').trim();
  if (city) return city;
  return String(project?.address || project?.location || '').split(',')[0].trim();
}

function getExtensionFromName(name?: string | null) {
  if (!name) return '';
  const clean = name.split('?')[0];
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return '';
  return clean.slice(dot + 1).toLowerCase();
}

function normalizeImageAssetMeta(asset: any, fallbackBase: string) {
  const ext = getExtensionFromName(asset?.fileName || asset?.name || asset?.uri);
  const mime = String(asset?.mimeType || '').toLowerCase();
  const safeExt = ext || (mime.startsWith('image/') ? mime.replace('image/', '') : '');
  const fileName =
    asset?.fileName ||
    asset?.name ||
    `${fallbackBase}-${Date.now()}${safeExt ? `.${safeExt}` : ''}`;
  const mimeType = mime || (safeExt ? `image/${safeExt === 'jpg' ? 'jpeg' : safeExt}` : 'application/octet-stream');
  return { fileName, mimeType };
}

export default function GCProfileScreen() {
  const { showAlert } = useAppAlert();
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ openLogoUpload?: string }>();
  const hasTriggeredLogoUpload = useRef(false);
  const queryClient = useQueryClient();
  const { data: profileData, isLoading, error } = useGCProfile();
  const { data: allProjects = [], isLoading: loadingProjects } = useMyProjects();
  const updateUser = useUpdateCurrentUser();
  const changePassword = useChangePassword();
  const uploadProfilePicture = useUploadProfilePicture();

  const [activeSection, setActiveSection] = useState<'menu' | 'overview' | 'billing' | 'settings' | 'professional'>('menu');
  const scrollRef = useRef<ScrollView>(null);
  const [showInvite, setShowInvite] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [pushNotifications, setPushNotifications] = useState(true);
  const [paymentNotifications, setPaymentNotifications] = useState(true);
  const [projectNotifications, setProjectNotifications] = useState(true);
  const [editModal, setEditModal] = useState<'company' | 'email' | 'phone' | 'location' | 'experience' | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editStateLabel, setEditStateLabel] = useState('');
  const [editLgaLabel, setEditLgaLabel] = useState('');
  const [certModalVisible, setCertModalVisible] = useState(false);
  const [certForm, setCertForm] = useState({ name: '', expiryYear: '' });
  const [pendingCertFile, setPendingCertFile] = useState<{ uri: string; name: string } | null>(null);
  const [bankModalVisible, setBankModalVisible] = useState(false);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [deleteConfirmBankId, setDeleteConfirmBankId] = useState<string | null>(null);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);
  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [profileImageFailed, setProfileImageFailed] = useState(false);
  const [reviewLinkCopied, setReviewLinkCopied] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [bankForm, setBankForm] = useState({ bankName: '', accountNumber: '', accountOwnerName: '' });

  const { data: bankAccounts = [] } = useBankAccounts();
  const { data: editingBankData } = useBankAccount(editingBankId);
  const createBankAccount = useCreateBankAccount();
  const updateBankAccount = useUpdateBankAccount();
  const deleteBankAccount = useDeleteBankAccount();
  const updateGCProfile = useUpdateGCProfile();
  const createCertification = useCreateCertification();
  const upsertVerificationDocument = useUpsertVerificationDocument();
  const { horizontalPad, headerPaddingTop, scrollBottomPadding } =
    useResponsivePadding("stack");

  const certifications = (profileData?.certifications ?? []).filter(
    (cert) => profileData?.verified || !cert.documentType,
  );
  const requiredVerificationDocs = profileData?.verificationRequiredDocuments ?? [];

  const normalizeUploadedAssetUrl = (rawUrl: string): string => {
    const url = String(rawUrl || '').trim();
    if (!url) return '';
    if (/^\/+https?:\/\//i.test(url)) return url.replace(/^\/+/, '');
    return url;
  };

  const handlePickProfilePicture = useCallback(async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission required', 'Please allow photo library access to upload a profile picture.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      const { fileName, mimeType } = normalizeImageAssetMeta(asset, 'profile');
      await uploadProfilePicture.mutateAsync({ uri: asset.uri, name: fileName, type: mimeType });
      Alert.alert('Updated', 'Your profile picture has been updated.');
    } catch (e: any) {
      showAlert('Upload failed', friendlyUploadError(e));
    }
  }, [uploadProfilePicture]);

  const handleCopyReviewLink = useCallback(async () => {
    const reviewLink = String(profileData?.reviewLink || '').trim();
    if (!reviewLink) {
      Alert.alert('Unavailable', 'Review link is not available yet.');
      return;
    }
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(reviewLink);
        setReviewLinkCopied(true);
        setTimeout(() => setReviewLinkCopied(false), 1800);
        Alert.alert('Copied', 'Your review link is copied. Share it with homeowners.');
        return;
      } catch {
        // Fallback to native share sheet below.
      }
    }
    await Share.share({
      message: reviewLink,
      url: reviewLink,
      title: 'Share your BuildMyHouse review link',
    });
  }, [profileData?.reviewLink]);

  const openEditModal = (field: 'company' | 'email' | 'phone' | 'location' | 'experience') => {
    setEditModal(field);
    if (field === 'company') setEditValue(profileData?.fullName ?? '');
    else if (field === 'email') setEditValue(profileData?.email ?? '');
    else if (field === 'phone') setEditValue(profileData?.phone ?? '');
    else if (field === 'location') {
      const state = String(profileData?.stateLabel || '').trim();
      const lga = String(profileData?.lgaLabel || '').trim();
      if (state && lga) {
        setEditStateLabel(state);
        setEditLgaLabel(lga);
      } else {
        const parsed = parseLocationToStateLga(profileData?.location);
        setEditStateLabel(parsed.stateLabel || '');
        setEditLgaLabel(parsed.lgaLabel || '');
      }
      setEditValue(profileData?.location ?? '');
    } else setEditValue(String(profileData?.experienceYears ?? ''));
  };

  const saveEdit = async () => {
    if (!editModal) return;
    try {
      if (editModal === 'company') {
        await updateUser.mutateAsync({ fullName: editValue.trim() });
      } else if (editModal === 'email') {
        await updateUser.mutateAsync({ email: editValue.trim() });
      } else if (editModal === 'phone') {
        await updateUser.mutateAsync({ phone: editValue.trim() || undefined });
      } else if (editModal === 'location') {
        if (!editStateLabel.trim() || !editLgaLabel.trim()) {
          Alert.alert('Missing location', 'Choose both a state and an area (LGA).');
          return;
        }
        await updateGCProfile.mutateAsync({
          stateLabel: editStateLabel.trim(),
          lgaLabel: editLgaLabel.trim(),
          location: composeLocationLabel(editLgaLabel.trim(), editStateLabel.trim()),
        });
      } else if (editModal === 'experience') {
        const years = parseInt(editValue.trim(), 10);
        if (isNaN(years) || years < 0 || years > 100) {
          Alert.alert('Invalid input', 'Please enter a number between 0 and 100.');
          return;
        }
        await updateGCProfile.mutateAsync({ experienceYears: years });
      }
      setEditModal(null);
      Alert.alert('Saved', 'Your information has been updated.');
    } catch (e: any) {
      Alert.alert('Could not save', e?.message || 'Please try again.');
    }
  };

  const handleAddCertification = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      const baseName = file.name?.replace(/\.[^/.]+$/, '') || 'Certification';
      setPendingCertFile({ uri: file.uri, name: file.name ?? '' });
      setCertForm({ name: baseName, expiryYear: '' });
      setCertModalVisible(true);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not pick file.');
    }
  };

  const handleSaveCertification = async () => {
    if (!pendingCertFile || !certForm.name.trim()) {
      Alert.alert('Missing name', 'Please enter a name for the certification.');
      return;
    }
    try {
      const fileUrl = await uploadFile(pendingCertFile.uri, 'document', {
        fileName: pendingCertFile.name,
      });
      await createCertification.mutateAsync({
        name: certForm.name.trim(),
        fileUrl: normalizeUploadedAssetUrl(fileUrl),
        expiryYear: certForm.expiryYear.trim() || undefined,
      });
      setCertModalVisible(false);
      setPendingCertFile(null);
      setCertForm({ name: '', expiryYear: '' });
      Alert.alert('Added', 'Your certification has been added.');
    } catch (e: any) {
      showAlert('Upload failed', friendlyUploadError(e));
    }
  };

  const handleUploadVerificationDocument = async (documentType: string, documentTitle: string) => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/*', 'image/heic', 'image/heif'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const file = result.assets[0];
      if (!file?.uri) return;

      const fileUrl = await uploadFile(file.uri, 'document', {
        fileName: file.name,
        mimeType: file.mimeType,
      });
      await upsertVerificationDocument.mutateAsync({
        documentType,
        fileUrl: normalizeUploadedAssetUrl(fileUrl),
      });
      Alert.alert('Uploaded', `${documentTitle} uploaded successfully.`);
    } catch (e: any) {
      showAlert('Upload failed', friendlyUploadError(e));
    }
  };

  const handleAddBankAccount = () => {
    if (bankAccounts.length >= 2) {
      Alert.alert('Limit reached', 'You can add up to 2 bank accounts. Remove one first to add another.');
      return;
    }
    setEditingBankId(null);
    setBankForm({ bankName: '', accountNumber: '', accountOwnerName: '' });
    setBankModalVisible(true);
  };

  const handleEditBankAccount = (id: string) => {
    setEditingBankId(id);
    setBankForm({ bankName: '', accountNumber: '', accountOwnerName: '' });
    setBankModalVisible(true);
  };

  useEffect(() => {
    if (editingBankData && editingBankId) {
      setBankForm({
        bankName: editingBankData.bankName ?? '',
        accountNumber: editingBankData.accountNumber ?? '',
        accountOwnerName: editingBankData.accountOwnerName ?? '',
      });
    }
  }, [editingBankData, editingBankId]);

  useEffect(() => {
    setProfileImageFailed(false);
  }, [profileData?.pictureUrl]);

  useEffect(() => {
    if (params.openLogoUpload !== '1') return;
    if (hasTriggeredLogoUpload.current) return;
    hasTriggeredLogoUpload.current = true;
    void handlePickProfilePicture();
  }, [handlePickProfilePicture, params.openLogoUpload]);

  useEffect(() => {
    if (activeSection === 'menu') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setActiveSection('menu');
      return true;
    });
    return () => subscription.remove();
  }, [activeSection]);

  const leaveProfile = () => {
    if (activeSection !== 'menu') {
      setActiveSection('menu');
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    if (router.canGoBack()) router.back();
    else router.push('/contractor/gc-dashboard');
  };

  const openSection = (section: 'overview' | 'billing' | 'settings' | 'professional') => {
    setActiveSection(section);
    setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), 40);
  };

  const handleSaveBankAccount = async () => {
    const { bankName, accountNumber, accountOwnerName } = bankForm;
    if (!bankName.trim() || !accountNumber.trim() || !accountOwnerName.trim()) {
      Alert.alert('Missing fields', 'Please fill in Bank Name, Account Number, and Account Owner\'s Name.');
      return;
    }
    try {
      if (editingBankId) {
        await updateBankAccount.mutateAsync({
          id: editingBankId,
          data: { bankName: bankName.trim(), accountNumber: accountNumber.trim(), accountOwnerName: accountOwnerName.trim() },
        });
        setBankModalVisible(false);
        setEditingBankId(null);
        Alert.alert('Saved', 'Your bank account has been updated.');
      } else {
        await createBankAccount.mutateAsync({ bankName: bankName.trim(), accountNumber: accountNumber.trim(), accountOwnerName: accountOwnerName.trim() });
        setBankModalVisible(false);
        Alert.alert('Saved', 'Your bank account has been added.');
      }
    } catch (e: any) {
      Alert.alert('Could not save', e?.message || 'Please try again.');
    }
  };

  const handleDeletePress = (id: string) => {
    setDeleteConfirmBankId(id);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteConfirmBankId) return;
    try {
      await deleteBankAccount.mutateAsync(deleteConfirmBankId);
      setDeleteConfirmBankId(null);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not remove bank account.');
    }
  };

  const performLogout = async () => {
    try {
      await clearAuthToken();
      queryClient.clear();
      if (Platform.OS === 'web') {
        // Full page reload ensures clean state on web
        window.location.replace('/login');
      } else {
        // Reset root stack to login - required when navigating from nested contractor stack
        try {
          const rootNav = navigation.getParent?.() ?? navigation;
          const reset = (rootNav as any).reset;
          if (typeof reset === 'function') {
            reset({ index: 0, routes: [{ name: 'login' }] });
          } else {
            router.replace('/login');
          }
        } catch {
          router.replace('/login');
        }
      }
    } catch (error) {
      console.error('Error during logout:', error);
      Alert.alert('Error', 'Failed to logout. Please try again.');
    }
  };

  const handleLogout = () => {
    setLogoutModalVisible(true);
  };

  const strongPasswordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

  const handleChangePassword = async () => {
    if (!passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
      Alert.alert('Missing fields', 'Please fill in all password fields.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      Alert.alert('Password mismatch', 'New password and confirm password do not match.');
      return;
    }
    if (!strongPasswordRegex.test(passwordForm.newPassword)) {
      Alert.alert(
        'Weak password',
        'Use at least 8 characters including uppercase, lowercase, number, and special character.',
      );
      return;
    }
    try {
      await changePassword.mutateAsync({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      setPasswordModalVisible(false);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      Alert.alert('Success', 'Password changed successfully.');
    } catch (e: any) {
      Alert.alert('Could not change password', e?.message || 'Please try again.');
    }
  };

  if (isLoading && !profileData) {
    return (
      <View className="flex-1 bg-[#0A1628] items-center justify-center">
        <ActivityIndicator size="large" color="#3B82F6" />
        <Text className="text-slate-300 text-base mt-4" style={{ fontFamily: 'Poppins_400Regular' }}>Loading profile...</Text>
      </View>
    );
  }

  if (error || !profileData) {
    return (
      <View className="flex-1 bg-[#0A1628] items-center justify-center p-6">
        <Text className="text-red-400 text-base text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
          Failed to load profile. Please try again.
        </Text>
        <TouchableOpacity onPress={() => router.back()} className="mt-4 px-6 bg-blue-600 rounded-lg items-center justify-center" style={{ minHeight: 56 }}>
          <Text className="text-white text-base" style={{ fontFamily: 'Poppins_600SemiBold' }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const profileImageUrl =
    !profileImageFailed && profileData.pictureUrl
      ? getBackendAssetUrl(profileData.pictureUrl)
      : null;

  const isCompletedProject = (project: any) =>
    project?.status === 'completed' || Number(project?.progress || 0) >= 100;

  const isActiveProject = (project: any) =>
    (project?.status === 'active' || project?.status === 'paused') &&
    !isCompletedProject(project);

  const completedProjectsAllTime = allProjects.filter((project: any) =>
    isCompletedProject(project),
  );
  const activeProjectsAllTime = allProjects.filter((project: any) =>
    isActiveProject(project),
  );

  const activeProjectsCount = loadingProjects
    ? profileData.activeProjects
    : activeProjectsAllTime.length;
  const completedProjectsCount = loadingProjects
    ? profileData.completedProjects
    : completedProjectsAllTime.length;
  const detailsReady = Boolean(
    String(profileData.email || '').trim() &&
    String(profileData.phone || '').trim() &&
    String(profileData.location || profileData.stateLabel || '').trim(),
  );
  const uploadedDocuments = requiredVerificationDocs.filter((doc) => doc.uploaded).length;
  const tradeLine = [profileData.specialty, profileData.experience].filter(Boolean).join(' · ');

  return (
    <View className="flex-1 bg-[#0A1628]">
      <View
        className="pb-4 flex-row items-center"
        style={{ paddingTop: headerPaddingTop, paddingHorizontal: horizontalPad }}
      >
        <TouchableOpacity
          onPress={leaveProfile}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="bg-[#1E3A5F] rounded-full items-center justify-center mr-3 flex-shrink-0"
          style={{ width: 56, height: 56 }}
        >
          <ArrowLeft size={22} color="#FFFFFF" strokeWidth={2} />
        </TouchableOpacity>
        <Text className="text-white flex-1 min-w-0" style={{ fontFamily: 'Poppins_800ExtraBold', fontSize: 24 }} numberOfLines={1}>
          My profile
        </Text>
      </View>

      <ScrollView
        ref={scrollRef}
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: scrollBottomPadding + 48,
          paddingHorizontal: horizontalPad,
        }}
      >
        {activeSection !== 'menu' ? (
          <TouchableOpacity
            onPress={leaveProfile}
            accessibilityRole="button"
            accessibilityLabel="Back to my profile"
            className="bg-[#1E3A5F] rounded-2xl px-4 mb-4 border border-blue-900 flex-row items-center"
            style={{ minHeight: 56 }}
          >
            <ArrowLeft size={22} color="#FFFFFF" strokeWidth={2.4} />
            <Text className="text-white text-lg ml-3" style={{ fontFamily: 'Poppins_700Bold' }}>
              Back to my profile
            </Text>
          </TouchableOpacity>
        ) : (
          <View className="mb-6">
            <View className="bg-[#1E3A5F] rounded-3xl p-5 border border-blue-900">
              <TouchableOpacity
                onPress={handlePickProfilePicture}
                disabled={uploadProfilePicture.isPending}
                className="w-[72px] h-[72px] rounded-full bg-blue-600 items-center justify-center mb-3 overflow-hidden"
              >
                {profileImageUrl && !profileImageFailed ? (
                  <Image
                    source={{ uri: profileImageUrl }}
                    style={{ width: 72, height: 72 }}
                    resizeMode="cover"
                    onError={() => setProfileImageFailed(true)}
                  />
                ) : (
                  <Text className="text-white text-2xl" style={{ fontFamily: 'Poppins_700Bold' }}>
                    {profileInitials(profileData.fullName)}
                  </Text>
                )}
                {uploadProfilePicture.isPending ? (
                  <View className="absolute inset-0 bg-black/50 items-center justify-center">
                    <ActivityIndicator color="#FFFFFF" />
                  </View>
                ) : (
                  <View className="absolute bottom-0 right-0 bg-blue-600 rounded-full p-1 border-2 border-[#1E3A5F]">
                    <Edit2 size={12} color="#FFFFFF" strokeWidth={2} />
                  </View>
                )}
              </TouchableOpacity>
              <Text className="text-white mb-1" style={{ fontFamily: 'Poppins_700Bold', fontSize: 21 }} numberOfLines={2}>
                {profileData.fullName}
              </Text>
              <View className="flex-row items-center mb-3">
                <Wrench size={18} color="#CBD5E1" strokeWidth={2.2} />
                <Text className="text-base ml-2 flex-1" style={{ fontFamily: 'Poppins_500Medium', color: '#CBD5E1' }} numberOfLines={2}>
                  {tradeLine || 'Not set yet'}
                </Text>
              </View>
              <View className="flex-row flex-wrap items-center mb-4">
                <View className="bg-[#0A1628] rounded-full px-3 py-2 mr-2 mb-2 flex-row items-center">
                  <Text className="text-base" style={{ fontFamily: 'Poppins_600SemiBold', color: '#FBBF24' }}>
                    {Number(profileData.reviews || 0) === 0
                      ? 'New on BuildMyHouse, no reviews yet'
                      : `⭐ ${Number(profileData.rating || 0).toFixed(1)} from homeowners`}
                  </Text>
                </View>
                {profileData.verified ? (
                  <View className="bg-green-600/20 rounded-full px-3 py-2 mb-2 flex-row items-center">
                    <CheckCircle size={16} color="#4ADE80" strokeWidth={2.4} />
                    <Text className="text-base ml-1" style={{ fontFamily: 'Poppins_600SemiBold', color: '#4ADE80' }}>
                      Verified by BMH
                    </Text>
                  </View>
                ) : null}
              </View>
              <View className="flex-row" style={{ gap: 8 }}>
                {[
                  { value: String(activeProjectsCount), label: 'Job now' },
                  { value: String(completedProjectsCount), label: 'Jobs done' },
                  { value: `₦${Number(profileData.totalEarnings || 0).toLocaleString()}`, label: 'Paid to you' },
                ].map((box) => (
                  <View key={box.label} className="flex-1 bg-[#0A1628] rounded-2xl px-2 py-3 items-center" style={{ minHeight: 88 }}>
                    <Text
                      className="text-white text-center"
                      style={{ fontFamily: 'Poppins_700Bold', fontSize: 18 }}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.6}
                    >
                      {box.value}
                    </Text>
                    <Text className="text-center mt-1" style={{ fontFamily: 'Poppins_500Medium', fontSize: 14, color: '#CBD5E1' }}>
                      {box.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {!profileData.verified ? (
              <View className="rounded-3xl p-5 mt-4 border-2" style={{ backgroundColor: '#3B2A10', borderColor: '#F59E0B' }}>
                <Text style={{ fontFamily: 'Poppins_700Bold', fontSize: 14, color: '#FCD34D' }}>
                  YOU ARE NOT VERIFIED YET
                </Text>
                <Text className="text-white text-xl mt-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Get verified to win more jobs
                </Text>
                <Text className="text-base mt-2 mb-4" style={{ fontFamily: 'Poppins_400Regular', color: '#FDE68A' }}>
                  Homeowners trust verified contractors more.
                </Text>
                <View className="flex-row items-start mb-3">
                  {detailsReady ? <CheckCircle size={20} color="#4ADE80" strokeWidth={2.4} /> : <View className="w-5 h-5 rounded border border-amber-200" />}
                  <Text className="text-base ml-2 flex-1" style={{ fontFamily: 'Poppins_500Medium', color: '#FFFFFF' }}>
                    1. Add your details
                  </Text>
                </View>
                <View className="flex-row items-start mb-3">
                  {uploadedDocuments > 0 && uploadedDocuments === requiredVerificationDocs.length ? (
                    <CheckCircle size={20} color="#4ADE80" strokeWidth={2.4} />
                  ) : (
                    <View className="w-5 h-5 rounded border border-amber-200" />
                  )}
                  <Text className="text-base ml-2 flex-1" style={{ fontFamily: 'Poppins_500Medium', color: '#FFFFFF' }}>
                    2. Upload your ID and papers ({uploadedDocuments} of {requiredVerificationDocs.length} done)
                  </Text>
                </View>
                <View className="flex-row items-start mb-4">
                  <Hourglass size={20} color="#FDE68A" strokeWidth={2.2} />
                  <Text className="text-base ml-2 flex-1" style={{ fontFamily: 'Poppins_500Medium', color: '#FFFFFF' }}>
                    3. BMH checks them
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => openSection('professional')}
                  accessibilityRole="button"
                  accessibilityLabel="Get verified"
                  className="rounded-2xl flex-row items-center justify-center"
                  style={{ backgroundColor: '#F59E0B', minHeight: 64 }}
                >
                  <Shield size={22} color="#111827" strokeWidth={2.4} />
                  <Text className="text-lg ml-2" style={{ fontFamily: 'Poppins_700Bold', color: '#111827' }}>
                    Get verified
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View className="flex-row mt-4" style={{ gap: 12 }}>
              <TouchableOpacity
                onPress={handleCopyReviewLink}
                accessibilityRole="button"
                accessibilityLabel="Share my review link"
                className="flex-1 bg-[#1E3A5F] rounded-2xl border border-blue-900 items-center justify-center px-3"
                style={{ minHeight: 112 }}
              >
                <Star size={26} color="#FBBF24" strokeWidth={2.2} />
                <Text className="text-white text-center mt-2" style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 16 }} numberOfLines={2}>
                  {reviewLinkCopied ? 'Copied' : 'Share my review link'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowInvite(true)}
                accessibilityRole="button"
                accessibilityLabel="Invite a client"
                className="flex-1 bg-[#1E3A5F] rounded-2xl border border-blue-900 items-center justify-center px-3"
                style={{ minHeight: 112 }}
              >
                <UserPlus size={26} color="#FFFFFF" strokeWidth={2.2} />
                <Text className="text-white text-center mt-2" style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 16 }}>
                  Invite a client
                </Text>
              </TouchableOpacity>
            </View>

            <View className="bg-[#1E3A5F] rounded-3xl border border-blue-900 mt-4 overflow-hidden">
              {[
                { key: 'overview' as const, label: 'My details', icon: User, onPress: () => openSection('overview') },
                { key: 'billing' as const, label: 'Bank / Billing', icon: Banknote, onPress: () => openSection('billing') },
                { key: 'professional' as const, label: 'My work', icon: Briefcase, onPress: () => openSection('professional') },
                { key: 'listings' as const, label: 'My listings', icon: Tag, onPress: () => router.push('/contractor/listings' as any) },
                { key: 'settings' as const, label: 'Settings', icon: Settings, onPress: () => openSection('settings') },
                { key: 'contact' as const, label: 'How we contact you', icon: Phone, onPress: () => router.push('/contact-preference' as any) },
              ].map((row) => (
                <TouchableOpacity
                  key={row.key}
                  onPress={row.onPress}
                  accessibilityRole="button"
                  accessibilityLabel={row.label}
                  className="flex-row items-center px-4 border-b border-blue-900"
                  style={{ minHeight: 64 }}
                >
                  <View className="w-10 h-10 rounded-full bg-[#0A1628] items-center justify-center">
                    <row.icon size={20} color="#FFFFFF" strokeWidth={2.2} />
                  </View>
                  <Text className="text-white flex-1 ml-3" style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 18 }}>
                    {row.label}
                  </Text>
                  <ChevronRight size={20} color="#CBD5E1" strokeWidth={2.2} />
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                onPress={() => Linking.openURL(GC_WHATSAPP_URL)}
                accessibilityRole="button"
                accessibilityLabel="Help on WhatsApp"
                className="flex-row items-center px-4"
                style={{ minHeight: 64 }}
              >
                <View className="w-10 h-10 rounded-full bg-[#0A1628] items-center justify-center">
                  <MessageCircle size={20} color="#4ADE80" strokeWidth={2.2} />
                </View>
                <Text className="flex-1 ml-3" style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 18, color: '#4ADE80' }}>
                  Help on WhatsApp
                </Text>
                <ChevronRight size={20} color="#4ADE80" strokeWidth={2.2} />
              </TouchableOpacity>
            </View>

            <Text className="text-white mt-6 mb-3" style={{ fontFamily: 'Poppins_700Bold', fontSize: 20 }}>
              Jobs done ({completedProjectsCount})
            </Text>
            {loadingProjects ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : completedProjectsAllTime.length === 0 ? (
              <Text className="text-base" style={{ fontFamily: 'Poppins_400Regular', color: '#CBD5E1' }}>
                No finished jobs yet.
              </Text>
            ) : (
              completedProjectsAllTime.map((project: any) => {
                const photo = existingProjectPhoto(project);
                const area = jobArea(project);
                return (
                  <TouchableOpacity
                    key={project.id}
                    onPress={() => router.push(`/contractor/chat?projectId=${project.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={project?.name || 'Finished job'}
                    className="bg-[#1E3A5F] rounded-2xl p-3 mb-3 border border-blue-900 flex-row items-center"
                    style={{ minHeight: 72 }}
                  >
                    {photo ? (
                      <Image source={{ uri: getBackendAssetUrl(photo) }} style={{ width: 56, height: 56, borderRadius: 12 }} />
                    ) : (
                      <View className="rounded-xl items-center justify-center" style={{ width: 56, height: 56, backgroundColor: '#334E73' }}>
                        <Camera size={22} color="#FFFFFF" strokeWidth={2.2} />
                      </View>
                    )}
                    <View className="flex-1 ml-3">
                      <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 17 }} numberOfLines={1}>
                        {project?.name || 'Untitled project'}
                      </Text>
                      <View className="flex-row items-center mt-1">
                        <Text style={{ fontFamily: 'Poppins_400Regular', fontSize: 15, color: '#CBD5E1' }} numberOfLines={1}>
                          {area ? `${area} · Done` : 'Done'}
                        </Text>
                        <CheckCircle size={16} color="#4ADE80" strokeWidth={2.4} style={{ marginLeft: 6 }} />
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}
        <InviteClientSheet visible={showInvite} onClose={() => setShowInvite(false)} />

        {activeSection === 'overview' && (
          <View className="mb-6">
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 mb-4">
              <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>
                Personal Information
              </Text>
              <View className="space-y-3">
                <View className="flex-row items-center py-3 border-b border-blue-900">
                  <Mail size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-slate-300 text-sm ml-3 flex-1" style={{ fontFamily: 'Poppins_400Regular' }}>Email</Text>
                  <Text
                    className="text-white text-sm mr-2 flex-1"
                    style={{ fontFamily: 'Poppins_500Medium' }}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {profileData.email}
                  </Text>
                  <TouchableOpacity className="p-1 flex-shrink-0" onPress={() => openEditModal('email')}>
                    <Edit2 size={14} color="#3B82F6" strokeWidth={2} />
                  </TouchableOpacity>
                </View>
                <View className="flex-row items-center py-3 border-b border-blue-900">
                  <Phone size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-slate-300 text-sm ml-3 flex-1" style={{ fontFamily: 'Poppins_400Regular' }}>Phone</Text>
                  <Text className="text-white text-sm mr-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                    {profileData.phone || '—'}
                  </Text>
                  <TouchableOpacity className="p-1 flex-shrink-0" onPress={() => openEditModal('phone')}>
                    <Edit2 size={14} color="#3B82F6" strokeWidth={2} />
                  </TouchableOpacity>
                </View>
                <View className="flex-row items-center py-3">
                  <MapPin size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-slate-300 text-sm ml-3 w-20" style={{ fontFamily: 'Poppins_400Regular' }}>Location</Text>
                  <Text
                    className="text-white text-sm leading-4 ml-3 mr-2 flex-1 text-right"
                    style={{ fontFamily: 'Poppins_500Medium' }}
                    numberOfLines={2}
                    ellipsizeMode="tail"
                  >
                    {profileData.location || '—'}
                  </Text>
                  <TouchableOpacity className="p-1 flex-shrink-0" onPress={() => openEditModal('location')}>
                    <Edit2 size={14} color="#3B82F6" strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900">
              <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>Account Status</Text>
              <View className="flex-row items-center justify-between py-3">
                <View className="flex-row items-center">
                  <Shield size={18} color={profileData.verified ? "#10B981" : "#EF4444"} strokeWidth={2} />
                  <Text className="text-white text-sm ml-3" style={{ fontFamily: 'Poppins_500Medium' }}>Verification Status</Text>
                </View>
                <View className="flex-row items-center">
                  <CheckCircle size={18} color={profileData.verified ? "#10B981" : "#EF4444"} strokeWidth={2} />
                  <Text
                    className={`${profileData.verified ? 'text-green-400' : 'text-red-400'} text-sm ml-2`}
                    style={{ fontFamily: 'Poppins_600SemiBold' }}
                  >
                    {profileData.verified ? 'Verified' : 'Not Verified'}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        )}

        {activeSection === 'billing' && (
          <View className="mb-6">
            <View className="bg-blue-900/30 rounded-2xl p-4 mb-4 border border-blue-800">
              <Text className="text-blue-200 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                BuildMyHouse sends funds to your bank account after each stage completion. Please ensure your bank details are correct so you receive payments on time. You can add up to 2 bank accounts.
              </Text>
            </View>
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 mb-4">
              <View className="flex-row items-center justify-between mb-4">
                <Text className="text-white text-lg" style={{ fontFamily: 'Poppins_700Bold' }}>Bank Details</Text>
                <TouchableOpacity
                  onPress={handleAddBankAccount}
                  disabled={bankAccounts.length >= 2}
                  className={`flex-row items-center rounded-full px-4 py-2 ${
                    bankAccounts.length >= 2 ? 'bg-gray-600 opacity-60' : 'bg-blue-600'
                  }`}
                >
                  <Plus size={16} color="#FFFFFF" strokeWidth={2} />
                  <Text className="text-white text-sm ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>Add</Text>
                </TouchableOpacity>
              </View>
              {bankAccounts.length === 0 && (
                <Text className="text-slate-300 text-sm py-4" style={{ fontFamily: 'Poppins_400Regular' }}>
                  No bank accounts added yet. Tap Add to add your bank details for receiving stage payments.
                </Text>
              )}
              {bankAccounts.map((account) => (
                <View key={account.id} className="bg-[#0A1628] rounded-xl p-4 mb-3 border border-blue-900 flex-row items-center justify-between">
                  <TouchableOpacity
                    onPress={() => handleEditBankAccount(account.id)}
                    activeOpacity={0.8}
                    className="flex-row items-center flex-1"
                  >
                    <Banknote size={20} color="#3B82F6" strokeWidth={2} />
                    <View className="ml-3 flex-1">
                      <Text className="text-white text-base" style={{ fontFamily: 'Poppins_600SemiBold' }}>{account.bankName}</Text>
                      <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                        {account.maskedAccountNumber} • {account.accountOwnerName}
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <View className="flex-row items-center">
                    {account.isDefault && (
                      <View className="bg-green-600/20 rounded-full px-2 py-1 mr-2">
                        <Text className="text-green-400 text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>Default</Text>
                      </View>
                    )}
                    <TouchableOpacity onPress={() => handleDeletePress(account.id)} className="w-8 h-8 items-center justify-center">
                      <Trash2 size={18} color="#EF4444" strokeWidth={2} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
            <TouchableOpacity
              onPress={() => router.push('/contractor/gc-earnings')}
              className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 flex-row items-center justify-between"
            >
              <View>
                <Text className="text-white text-base mb-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>Payment History</Text>
                <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>View completed payments in Earnings</Text>
              </View>
              <ChevronRight size={20} color="#CBD5E1" strokeWidth={2} />
            </TouchableOpacity>
          </View>
        )}

        {activeSection === 'professional' && (
          <View className="mb-6">
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 mb-4">
              <View className="flex-row items-center justify-between mb-3">
                <Text className="text-white text-lg" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Verification Documents
                </Text>
                <View className="rounded-full px-3 py-1 bg-gray-700">
                  <Text
                    className="text-sm text-slate-300"
                    style={{ fontFamily: 'Poppins_600SemiBold' }}
                  >
                    Optional
                  </Text>
                </View>
              </View>
              <Text className="text-slate-300 text-sm mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>
                Add proof when you can. A file is received, not checked, until BuildMyHouse reviews it.
              </Text>
              {requiredVerificationDocs.map((doc) => (
                <View key={doc.type} className="bg-[#0A1628] rounded-xl p-3 mb-3 border border-blue-900">
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 pr-3">
                      <Text className="text-white text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                        {doc.title}
                      </Text>
                      <Text className="text-slate-300 text-sm mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                        {doc.description}
                      </Text>
                      {doc.uploaded && doc.uploaderKind === 'admin' ? (
                        <Text className="text-slate-400 text-sm mt-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                          Added by BuildMyHouse from a file you sent us.
                        </Text>
                      ) : null}
                    </View>
                    <View className={`rounded-full px-2 py-1 ${doc.status === 'checked' ? 'bg-green-600/20' : 'bg-gray-700'}`}>
                      <Text
                        className={`text-sm ${doc.status === 'checked' ? 'text-green-400' : 'text-slate-300'}`}
                        style={{ fontFamily: 'Poppins_600SemiBold' }}
                      >
                        {doc.status === 'checked'
                          ? 'Checked'
                          : doc.status === 'did_not_pass'
                            ? "Didn't pass"
                            : doc.uploaded
                              ? 'Received. Not checked yet.'
                              : doc.status === 'not_have'
                                ? "Don't have yet"
                                : doc.status === 'not_applicable'
                                  ? "Doesn't apply"
                                  : doc.status === 'says_has'
                                    ? 'Says you have it'
                                    : 'Not answered'}
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleUploadVerificationDocument(doc.type, doc.title)}
                    disabled={upsertVerificationDocument.isPending}
                    className="mt-3 bg-blue-600/20 border border-blue-600 rounded-xl py-2 items-center"
                  >
                    <Text className="text-blue-400 text-sm" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                      {doc.uploaded ? 'Replace File' : 'Upload File'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 mb-4">
              <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>Certifications & Licenses</Text>
              {!profileData.verified && (
                <Text className="text-amber-300 text-sm mb-3" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Verification document uploads are reviewed by admin and will appear here after your account is verified.
                </Text>
              )}
              {certifications.map((cert) => (
                <View key={cert.id} className="bg-[#0A1628] rounded-xl p-4 mb-3 border border-blue-900">
                  <View className="flex-row items-center mb-1">
                    <Award size={18} color="#3B82F6" strokeWidth={2} />
                    <Text className="text-white text-sm ml-2 flex-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>{cert.name}</Text>
                  </View>
                  <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                    {cert.expiryYear ? `Expires: ${cert.expiryYear}` : 'No expiry'}
                  </Text>
                </View>
              ))}
              <TouchableOpacity
                onPress={handleAddCertification}
                className="flex-row items-center justify-center py-3 border border-blue-600 rounded-xl mt-2"
              >
                <Plus size={18} color="#3B82F6" strokeWidth={2} />
                <Text className="text-blue-400 text-sm ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>Add Certification</Text>
              </TouchableOpacity>
            </View>
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900">
              <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>Business Information</Text>
              <View className="space-y-3">
                <View className="flex-row items-center py-3 border-b border-blue-900">
                  <Building2 size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-slate-300 text-sm ml-3 flex-1 mr-4" style={{ fontFamily: 'Poppins_400Regular' }}>Company Name</Text>
                  <Text className="text-white text-sm mr-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                    {profileData.fullName || '—'}
                  </Text>
                  <TouchableOpacity className="p-1 flex-shrink-0" onPress={() => openEditModal('company')}>
                    <Edit2 size={14} color="#3B82F6" strokeWidth={2} />
                  </TouchableOpacity>
                </View>
                <View className="flex-row items-center py-3 border-b border-blue-900">
                  <FileText size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-slate-300 text-sm ml-3 flex-1" style={{ fontFamily: 'Poppins_400Regular' }}>Business License</Text>
                  <Text
                    className={`${profileData.verified ? 'text-green-400' : 'text-red-400'} text-sm`}
                    style={{ fontFamily: 'Poppins_600SemiBold' }}
                  >
                    {profileData.verified ? 'Verified' : 'Not Verified'}
                  </Text>
                </View>
                <View className="flex-row items-center py-3">
                  <Calendar size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-slate-300 text-sm ml-3 flex-1" style={{ fontFamily: 'Poppins_400Regular' }}>Years of Experience</Text>
                  <Text className="text-white text-sm mr-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                    {profileData.experience || '—'}
                  </Text>
                  <TouchableOpacity className="p-1 flex-shrink-0" onPress={() => openEditModal('experience')}>
                    <Edit2 size={14} color="#3B82F6" strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        )}

        {activeSection === 'settings' && (
          <View className="mb-6">
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 mb-4">
              <Pressable onPress={() => router.push('/contact-preference' as any)} style={{ minHeight: 48, justifyContent: 'center', marginBottom: 12 }}>
                <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>How we contact you</Text>
              </Pressable>
              <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>Notifications</Text>
              <View className="space-y-3">
                <View className="flex-row items-center justify-between py-3 border-b border-blue-900">
                  <View className="flex-1">
                    <Text className="text-white text-sm mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>Enable Notifications</Text>
                    <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>Receive all notifications</Text>
                  </View>
                  <Switch value={notificationsEnabled} onValueChange={setNotificationsEnabled} trackColor={{ false: '#374151', true: '#3B82F6' }} thumbColor="#FFFFFF" />
                </View>
                <View className="flex-row items-center justify-between py-3 border-b border-blue-900">
                  <View className="flex-1">
                    <Text className="text-white text-sm mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>Email Notifications</Text>
                    <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>Receive updates via email</Text>
                  </View>
                  <Switch value={emailNotifications} onValueChange={setEmailNotifications} trackColor={{ false: '#374151', true: '#3B82F6' }} thumbColor="#FFFFFF" />
                </View>
                <View className="flex-row items-center justify-between py-3 border-b border-blue-900">
                  <View className="flex-1">
                    <Text className="text-white text-sm mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>Push Notifications</Text>
                    <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>Receive push notifications</Text>
                  </View>
                  <Switch value={pushNotifications} onValueChange={setPushNotifications} trackColor={{ false: '#374151', true: '#3B82F6' }} thumbColor="#FFFFFF" />
                </View>
                <View className="flex-row items-center justify-between py-3 border-b border-blue-900">
                  <View className="flex-1">
                    <Text className="text-white text-sm mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>Payment Notifications</Text>
                    <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>Get notified about payments</Text>
                  </View>
                  <Switch value={paymentNotifications} onValueChange={setPaymentNotifications} trackColor={{ false: '#374151', true: '#3B82F6' }} thumbColor="#FFFFFF" />
                </View>
                <View className="flex-row items-center justify-between py-3">
                  <View className="flex-1">
                    <Text className="text-white text-sm mb-1" style={{ fontFamily: 'Poppins_500Medium' }}>Project Updates</Text>
                    <Text className="text-slate-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>Get notified about project changes</Text>
                  </View>
                  <Switch value={projectNotifications} onValueChange={setProjectNotifications} trackColor={{ false: '#374151', true: '#3B82F6' }} thumbColor="#FFFFFF" />
                </View>
              </View>
            </View>
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 mb-4">
              <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>Privacy & Security</Text>
              <TouchableOpacity
                onPress={() => setPasswordModalVisible(true)}
                className="flex-row items-center justify-between py-3 border-b border-blue-900"
              >
                <Text className="text-white text-sm" style={{ fontFamily: 'Poppins_500Medium' }}>Change Password</Text>
                <ChevronRight size={20} color="#CBD5E1" strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/contractor/privacy-settings')}
                className="flex-row items-center justify-between py-3"
              >
                <Text className="text-white text-sm" style={{ fontFamily: 'Poppins_500Medium' }}>Privacy Settings</Text>
                <ChevronRight size={20} color="#CBD5E1" strokeWidth={2} />
              </TouchableOpacity>
            </View>
            <View className="bg-[#1E3A5F] rounded-2xl p-5 border border-blue-900 mb-4">
              <TouchableOpacity
                onPress={() => router.push('/contractor/terms-conditions')}
                className="flex-row items-center justify-between py-3 border-b border-blue-900"
              >
                <View className="flex-row items-center">
                  <FileText size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-white text-sm ml-3" style={{ fontFamily: 'Poppins_500Medium' }}>Terms & Conditions</Text>
                </View>
                <ChevronRight size={20} color="#CBD5E1" strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/contractor/help-support')}
                className="flex-row items-center justify-between py-3 border-b border-blue-900"
              >
                <View className="flex-row items-center">
                  <HelpCircle size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-white text-sm ml-3" style={{ fontFamily: 'Poppins_500Medium' }}>Help & Support</Text>
                </View>
                <ChevronRight size={20} color="#CBD5E1" strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/contractor/install-app')}
                className="flex-row items-center justify-between py-3 border-b border-blue-900"
              >
                <View className="flex-row items-center">
                  <Smartphone size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-white text-sm ml-3" style={{ fontFamily: 'Poppins_500Medium' }}>Install App</Text>
                </View>
                <ChevronRight size={20} color="#CBD5E1" strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/contractor/about')}
                className="flex-row items-center justify-between py-3"
              >
                <View className="flex-row items-center">
                  <Shield size={18} color="#CBD5E1" strokeWidth={2} />
                  <Text className="text-white text-sm ml-3" style={{ fontFamily: 'Poppins_500Medium' }}>About</Text>
                </View>
                <ChevronRight size={20} color="#CBD5E1" strokeWidth={2} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={handleLogout}
              className="bg-red-600/20 rounded-2xl p-5 border border-red-700/50 flex-row items-center justify-center"
            >
              <LogOut size={20} color="#EF4444" strokeWidth={2} />
              <Text className="text-red-400 text-base ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>Logout</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      <Modal visible={!!editModal} transparent animationType="fade">
        <View className="flex-1 bg-black/50 justify-center items-center p-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-sm border border-blue-900" style={{ maxHeight: '90%' }}>
            <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>
              Edit {editModal === 'company' ? 'Company Name' : editModal === 'email' ? 'Email' : editModal === 'phone' ? 'Phone' : editModal === 'location' ? 'Where you work' : 'Years of Experience'}
            </Text>
            {editModal === 'location' ? (
              <ScrollView style={{ maxHeight: 420 }} nestedScrollEnabled>
                <StateLgaPicker
                  stateValue={editStateLabel}
                  lgaValue={editLgaLabel}
                  onState={setEditStateLabel}
                  onLga={setEditLgaLabel}
                  dark
                />
              </ScrollView>
            ) : (
              <TextInput
                value={editValue}
                onChangeText={setEditValue}
                placeholder={editModal === 'company' ? 'Company name' : editModal === 'email' ? 'Email address' : editModal === 'phone' ? 'Phone number' : 'e.g. 10'}
                placeholderTextColor="#6B7280"
                keyboardType={
                  editModal === 'experience'
                    ? 'number-pad'
                    : editModal === 'email'
                      ? 'email-address'
                      : editModal === 'phone'
                        ? 'phone-pad'
                        : 'default'
                }
                autoCapitalize="none"
                className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-4"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />
            )}
            <View className="flex-row gap-3 mt-2">
              <TouchableOpacity
                onPress={() => setEditModal(null)}
                className="flex-1 py-3 rounded-xl border border-blue-900 items-center"
              >
                <Text className="text-slate-300" style={{ fontFamily: 'Poppins_600SemiBold' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={saveEdit}
                disabled={updateUser.isPending || updateGCProfile.isPending}
                className="flex-1 py-3 rounded-xl bg-blue-600 items-center"
              >
                {(updateUser.isPending || updateGCProfile.isPending) ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={certModalVisible} transparent animationType="fade">
        <View className="flex-1 bg-black/50 justify-center items-center p-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-sm border border-blue-900">
            <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>Name Your Certification</Text>
            <Text className="text-slate-300 text-sm mb-2" style={{ fontFamily: 'Poppins_400Regular' }}>
              Rename the file before uploading. This name will be displayed in your certifications.
            </Text>
            <TextInput
              value={certForm.name}
              onChangeText={(t) => setCertForm((p) => ({ ...p, name: t }))}
              placeholder="e.g. Professional License Certificate"
              placeholderTextColor="#6B7280"
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <TextInput
              value={certForm.expiryYear}
              onChangeText={(t) => setCertForm((p) => ({ ...p, expiryYear: t }))}
              placeholder="Expiry year (optional) e.g. 2026"
              placeholderTextColor="#6B7280"
              keyboardType="number-pad"
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-4"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => {
                  setCertModalVisible(false);
                  setPendingCertFile(null);
                  setCertForm({ name: '', expiryYear: '' });
                }}
                className="flex-1 py-3 rounded-xl border border-blue-900 items-center"
              >
                <Text className="text-slate-300" style={{ fontFamily: 'Poppins_600SemiBold' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveCertification}
                disabled={createCertification.isPending}
                className="flex-1 py-3 rounded-xl bg-blue-600 items-center"
              >
                {createCertification.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>Upload</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={bankModalVisible} transparent animationType="fade">
        <View className="flex-1 bg-black/50 justify-center items-center p-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-sm border border-blue-900">
            <Text className="text-white text-lg mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>
              {editingBankId ? 'Edit Bank Account' : 'Add Bank Account'}
            </Text>
            <TextInput
              value={bankForm.bankName}
              onChangeText={(t) => setBankForm((p) => ({ ...p, bankName: t }))}
              placeholder="Bank Name"
              placeholderTextColor="#6B7280"
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <TextInput
              value={bankForm.accountNumber}
              onChangeText={(t) => setBankForm((p) => ({ ...p, accountNumber: t }))}
              placeholder="Account Number"
              placeholderTextColor="#6B7280"
              keyboardType="number-pad"
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <TextInput
              value={bankForm.accountOwnerName}
              onChangeText={(t) => setBankForm((p) => ({ ...p, accountOwnerName: t }))}
              placeholder="Account Owner's Name"
              placeholderTextColor="#6B7280"
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-4"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setBankModalVisible(false)}
                className="flex-1 py-3 rounded-xl border border-blue-900 items-center"
              >
                <Text className="text-slate-300" style={{ fontFamily: 'Poppins_600SemiBold' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveBankAccount}
                disabled={createBankAccount.isPending || updateBankAccount.isPending}
                className="flex-1 py-3 rounded-xl bg-blue-600 items-center"
              >
                {(createBankAccount.isPending || updateBankAccount.isPending) ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!deleteConfirmBankId} transparent animationType="fade">
        <View className="flex-1 bg-black/50 justify-center items-center p-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-sm border border-red-900/50">
            <Text className="text-red-400 text-lg mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>Remove Bank Account</Text>
            <Text className="text-slate-300 text-sm mb-6" style={{ fontFamily: 'Poppins_400Regular' }}>
              Are you sure you want to remove this bank account? This action cannot be undone. You will need to add it again if you want to receive payments to this account.
            </Text>
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setDeleteConfirmBankId(null)}
                className="flex-1 py-3 rounded-xl border border-blue-900 items-center"
              >
                <Text className="text-slate-300" style={{ fontFamily: 'Poppins_600SemiBold' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleDeleteConfirm}
                disabled={deleteBankAccount.isPending}
                className="flex-1 py-3 rounded-xl bg-red-600 items-center"
              >
                {deleteBankAccount.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>Remove</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={logoutModalVisible} transparent animationType="fade">
        <View className="flex-1 bg-black/50 justify-center items-center p-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-sm border border-red-900/50">
            <View className="flex-row items-center mb-2">
              <View className="w-10 h-10 rounded-full bg-red-600/20 items-center justify-center mr-3">
                <LogOut size={18} color="#EF4444" strokeWidth={2.2} />
              </View>
              <Text className="text-white text-lg" style={{ fontFamily: 'Poppins_700Bold' }}>
                Logout
              </Text>
            </View>
            <Text className="text-slate-300 text-sm mb-6" style={{ fontFamily: 'Poppins_400Regular' }}>
              Are you sure you want to logout?
            </Text>
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => setLogoutModalVisible(false)}
                className="flex-1 py-3 rounded-xl border border-blue-900 items-center"
              >
                <Text className="text-slate-300" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  setLogoutModalVisible(false);
                  await performLogout();
                }}
                className="flex-1 py-3 rounded-xl bg-red-600 items-center"
              >
                <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Logout
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={passwordModalVisible} transparent animationType="fade">
        <View className="flex-1 bg-black/50 justify-center items-center p-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-sm border border-blue-900">
            <Text className="text-white text-lg mb-1" style={{ fontFamily: 'Poppins_700Bold' }}>
              Change Password
            </Text>
            <Text className="text-slate-300 text-sm mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>
              Use at least 8 characters with uppercase, lowercase, number, and special character.
            </Text>
            <TextInput
              value={passwordForm.currentPassword}
              onChangeText={(t) => setPasswordForm((p) => ({ ...p, currentPassword: t }))}
              placeholder="Current password"
              placeholderTextColor="#6B7280"
              secureTextEntry
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <TextInput
              value={passwordForm.newPassword}
              onChangeText={(t) => setPasswordForm((p) => ({ ...p, newPassword: t }))}
              placeholder="New password"
              placeholderTextColor="#6B7280"
              secureTextEntry
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <TextInput
              value={passwordForm.confirmPassword}
              onChangeText={(t) => setPasswordForm((p) => ({ ...p, confirmPassword: t }))}
              placeholder="Confirm new password"
              placeholderTextColor="#6B7280"
              secureTextEntry
              className="bg-[#0A1628] rounded-xl px-4 py-3 text-white border border-blue-900 mb-4"
              style={{ fontFamily: 'Poppins_400Regular' }}
            />
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => {
                  setPasswordModalVisible(false);
                  setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                }}
                className="flex-1 py-3 rounded-xl border border-blue-900 items-center"
              >
                <Text className="text-slate-300" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleChangePassword}
                disabled={changePassword.isPending}
                className="flex-1 py-3 rounded-xl bg-blue-600 items-center"
              >
                {changePassword.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text className="text-white" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Update
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
