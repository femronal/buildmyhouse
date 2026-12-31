import { View, Text, ScrollView, TouchableOpacity, Image, ActivityIndicator, Alert, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { ArrowLeft, User, Settings, CreditCard, HelpCircle, LogOut, ChevronRight, Bell, Shield, FileText, Briefcase, Clock, Smartphone, CheckCircle2, XCircle, MessageSquare, House } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useUploadProfilePicture } from '@/hooks/useUploadProfilePicture';
import { useAllProjects } from '@/hooks';
import { clearAuthToken } from '@/lib/auth';
import { fetchManagedProfessionalProfile } from '@/lib/professional-manage';
import { fetchManagedVendorProfile } from '@/lib/vendor-manage';
import { goToContractorApp } from '@/lib/claim-handoff';
import * as ImagePicker from 'expo-image-picker';
import { getBackendAssetUrl } from '@/lib/image';
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getScreenHorizontalPadding } from "@/lib/responsive-layout";
import { cardShadowStyle } from "@/lib/card-styles";
import { contractorName, isDeclinedProject, jobStep } from "@/lib/job-step";
import { prepareImageForUpload } from "@/lib/image-upload";
import { friendlyUploadError } from "@/lib/upload-rules";
import { projectChatHref } from "@/lib/project-open";

type MenuItem = {
  icon: any;
  label: string;
  route: string | null;
  highlight?: boolean;
};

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

const menuItems: MenuItem[] = [
  { icon: MessageSquare, label: "Job chats", route: "/(tabs)/chats" },
  { icon: House, label: "Explore property", route: "/(tabs)/build-opportunities-nigeria" },
  { icon: Briefcase, label: "Manage My Listings", route: "manage-listings" },
  { icon: User, label: "Personal Information", route: "/personal-information" },
  { icon: Bell, label: "Notification Settings", route: "/notification-settings" },
  { icon: Smartphone, label: "How we contact you", route: "/contact-preference" },
  { icon: CreditCard, label: "Billing & Payments", route: "/billing-payments" },
  { icon: Shield, label: "Privacy & Security", route: "/privacy-security" },
  { icon: FileText, label: "Terms & Conditions", route: "/terms-conditions" },
  { icon: HelpCircle, label: "Help & Support", route: "/help-support" },
  { icon: Smartphone, label: "Install App", route: "/install-app" },
  { icon: Settings, label: "App Settings", route: "/app-settings" },
];

export default function ProfileScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const horizontalPadding = useMemo(() => getScreenHorizontalPadding(width), [width]);
  const contentBottomPadding = Math.max(24, insets.bottom + 16);
  const { data: currentUser, isLoading } = useCurrentUser();
  const uploadProfilePicture = useUploadProfilePicture();
  const { data: allProjects = [] } = useAllProjects();
  const [activeTab, setActiveTab] = useState<'active' | 'completed' | 'pending' | 'declined'>('active');
  const [profileImageFailed, setProfileImageFailed] = useState(false);

  const handleLogout = async () => {
    await clearAuthToken();
    router.replace('/login');
  };

  const openManagedListings = async () => {
    const [professional, vendor] = await Promise.allSettled([
      fetchManagedProfessionalProfile(),
      fetchManagedVendorProfile(),
    ]);
    const hasProfessional = professional.status === 'fulfilled';
    const hasVendor = vendor.status === 'fulfilled';
    if (hasProfessional && !hasVendor) {
      void goToContractorApp('https://gc.buildmyhouse.app/contractor/professional-listing');
      return;
    }
    if (hasVendor && !hasProfessional) {
      void goToContractorApp('https://gc.buildmyhouse.app/vendor/manage');
      return;
    }
    Alert.alert(
      'Manage My Listings',
      hasProfessional && hasVendor
        ? 'This account has a professional listing and a vendor listing.'
        : 'Choose the listing you want to open.',
      [
        { text: 'Professional', onPress: () => { void goToContractorApp('https://gc.buildmyhouse.app/contractor/professional-listing'); } },
        { text: 'Vendor', onPress: () => { void goToContractorApp('https://gc.buildmyhouse.app/vendor/manage'); } },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };

  const handleMenuPress = (item: MenuItem) => {
    if (item.route === 'manage-listings') {
      void openManagedListings();
      return;
    }
    if (item.route) {
      router.push(item.route as any);
      return;
    }
    Alert.alert('Coming soon', 'This section will be available in a future update.');
  };

  const userName = currentUser?.fullName || 'User';
  const userEmail = currentUser?.email || '';
  const userPicture = currentUser?.pictureUrl;
  const userRole = currentUser?.role;

  useEffect(() => {
    setProfileImageFailed(false);
  }, [userPicture]);

  const isCompletedProject = (project: any) => {
    const progressValue = Number(project?.progress ?? 0);
    return project?.status === 'completed' || progressValue >= 100;
  };

  const gcHasAccepted = (project: any) => {
    const requests = Array.isArray(project?.projectRequests) ? project.projectRequests : [];
    return requests.some((request: any) => !request?.stageId && request?.status === 'accepted');
  };

  const isPaidProject = (project: any) => {
    if (project?.paymentConfirmationStatus === 'confirmed' || project?.paymentConfirmedAt) return true;
    if (Number(project?.spent) > 0) return true;
    const payments = Array.isArray(project?.payments) ? project.payments : [];
    return payments.some((payment: any) =>
      ['completed', 'succeeded', 'paid'].includes(String(payment?.status || '').toLowerCase()),
    );
  };

  const handlePickProfilePicture = async () => {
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

      const preparedAsset = await prepareImageForUpload(asset);
      const { fileName, mimeType } = normalizeImageAssetMeta(preparedAsset, 'profile');

      await uploadProfilePicture.mutateAsync({
        uri: preparedAsset.uri,
        name: fileName,
        type: mimeType,
      });

      Alert.alert('Updated', 'Your profile picture has been updated.');
    } catch (e: any) {
      Alert.alert('Upload failed', friendlyUploadError(e));
    }
  };
  
  // Active means the contractor accepted and the project has been paid for.
  // Unpaid requests stay pending even if a contractor id was stored early.
  const isOpenProject = (project: any) => {
    if (!project) return false;
    if (isCompletedProject(project)) return false;
    if (project.status === 'paused' || project.status === 'cancelled') return false;
    return true;
  };
  const trulyActiveProjects = allProjects.filter((project: any) => {
    if (!isOpenProject(project)) return false;
    return isPaidProject(project) || (project.status === 'active' && gcHasAccepted(project));
  });
  const declinedProjects = allProjects.filter((project: any) => isOpenProject(project) && isDeclinedProject(project) && !trulyActiveProjects.includes(project));
  const pendingProjects = allProjects.filter((project: any) => isOpenProject(project) && !isDeclinedProject(project) && !trulyActiveProjects.includes(project));
  const completedProjectsAllTime = allProjects.filter((p: any) => isCompletedProject(p));

  return (
    <View className="flex-1 bg-white">
      {/* Header */}
      <View
        className="pb-4 flex-row items-center"
        style={{ paddingTop: Math.max(16, insets.top + 8), paddingHorizontal: horizontalPadding }}
      >
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.push('/(tabs)/home')} className="mr-4">
          <ArrowLeft size={28} color="#000000" strokeWidth={2} />
        </TouchableOpacity>
        <Text 
          className="text-2xl text-black"
          style={{ fontFamily: 'Poppins_600SemiBold' }}
        >
          Profile
        </Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: horizontalPadding, paddingBottom: contentBottomPadding }}
      >
        {/* General Contractor Dashboard Button */}
        {userRole === 'general_contractor' && (
          <TouchableOpacity
            onPress={() => router.push('/contractor/gc-dashboard' as any)}
            className="bg-blue-600 rounded-2xl p-6 mb-6 flex-row items-center"
          >
            <View className="w-12 h-12 bg-white rounded-full items-center justify-center">
              <Briefcase size={24} color="#3B82F6" strokeWidth={2.5} />
            </View>
            <View className="flex-1 ml-4">
              <Text className="text-white text-lg" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                GC Dashboard
              </Text>
              <Text className="text-blue-100 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                Manage projects & requests
              </Text>
            </View>
            <ChevronRight size={24} color="#FFFFFF" strokeWidth={2} />
          </TouchableOpacity>
        )}

        {(userRole === 'vendor' || userRole === 'admin') && (
          <TouchableOpacity
            onPress={() => { void goToContractorApp('https://gc.buildmyhouse.app/vendor/manage'); }}
            className="bg-black rounded-2xl p-6 mb-6 flex-row items-center"
          >
            <View className="w-12 h-12 bg-white rounded-full items-center justify-center">
              <Briefcase size={24} color="#000000" strokeWidth={2.5} />
            </View>
            <View className="flex-1 ml-4">
              <Text className="text-white text-lg" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Vendor listing
              </Text>
              <Text className="text-gray-300 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                Storefront, logo, photos and contact
              </Text>
            </View>
            <ChevronRight size={24} color="#FFFFFF" strokeWidth={2} />
          </TouchableOpacity>
        )}
        {/* Profile Card */}
        <View className="bg-black rounded-3xl p-6 mb-6 flex-row items-center">
          <TouchableOpacity
            onPress={handlePickProfilePicture}
            disabled={isLoading || uploadProfilePicture.isPending}
            activeOpacity={0.8}
            className="w-20 h-20 rounded-full overflow-hidden items-center justify-center bg-gray-800"
          >
            {isLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : userPicture && !profileImageFailed ? (
              <Image
                source={{ uri: getBackendAssetUrl(userPicture) }}
                className="w-20 h-20 rounded-full"
                resizeMode="cover"
                onError={() => setProfileImageFailed(true)}
              />
            ) : (
              <User size={32} color="#FFFFFF" strokeWidth={2} />
            )}

            {uploadProfilePicture.isPending && (
              <View className="absolute inset-0 bg-black/50 items-center justify-center">
                <ActivityIndicator size="small" color="#FFFFFF" />
              </View>
            )}
          </TouchableOpacity>
          <View className="ml-4 flex-1">
            <Text 
              className="text-white text-xl"
              style={{ fontFamily: 'Poppins_600SemiBold' }}
            >
              {userName}
            </Text>
            <Text 
              className="text-white/70"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              {userEmail}
            </Text>
            <View className="bg-white/20 rounded-full px-3 py-1 mt-2 self-start">
              <Text 
                className="text-white text-xs"
                style={{ fontFamily: 'Poppins_600SemiBold' }}
              >
                Home Owner
              </Text>
            </View>
          </View>
        </View>

        {/* Stats */}
        <View className="flex-row mb-6">
          <View style={cardShadowStyle} className="flex-1 bg-gray-50 rounded-2xl p-4 mr-2 border border-gray-200">
            <Text 
              className="text-3xl text-black"
              style={{ fontFamily: 'Poppins_600SemiBold' }}
            >
              {trulyActiveProjects.length}
            </Text>
            <Text 
              className="text-gray-500 text-sm"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Active Projects
            </Text>
          </View>
          <View style={cardShadowStyle} className="flex-1 bg-gray-50 rounded-2xl p-4 ml-2 border border-gray-200">
            <Text 
              className="text-3xl text-black"
              style={{ fontFamily: 'Poppins_600SemiBold' }}
            >
              {completedProjectsAllTime.length}
            </Text>
            <Text 
              className="text-gray-500 text-sm"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Completed
            </Text>
          </View>
        </View>

        {/* Projects Section with Tabs */}
        <View className="mb-6">
          <Text 
            className="text-xl text-black mb-4"
            style={{ fontFamily: 'Poppins_700Bold' }}
          >
            My Projects
          </Text>
          
          {/* Tabs */}
          <View className="flex-row bg-gray-100 rounded-2xl p-1 mb-4">
            {(
              [
                { id: 'active' as const, label: 'Active', count: trulyActiveProjects.length, Icon: Briefcase },
                { id: 'completed' as const, label: 'Completed', count: completedProjectsAllTime.length, Icon: CheckCircle2 },
                { id: 'pending' as const, label: 'Pending', count: pendingProjects.length, Icon: Clock },
                { id: 'declined' as const, label: 'Declined', count: declinedProjects.length, Icon: XCircle },
              ]
            ).map(({ id, label, count, Icon }) => {
              const selected = activeTab === id;
              const color = selected ? '#FFFFFF' : '#6B7280';
              return (
                <TouchableOpacity
                  key={id}
                  onPress={() => setActiveTab(id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${label}, ${count}`}
                  className={`flex-1 items-center justify-center py-2 px-1 rounded-xl ${selected ? 'bg-black' : ''}`}
                >
                  <Icon size={16} color={color} strokeWidth={2.2} />
                  <Text
                    numberOfLines={1}
                    className="text-center mt-1"
                    style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 10, color }}
                  >
                    {label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    className="text-center"
                    style={{ fontFamily: 'Poppins_500Medium', fontSize: 10, color }}
                  >
                    {count}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Projects List */}
          {activeTab === 'active' && (
            <View>
              {trulyActiveProjects.length === 0 ? (
                <View style={cardShadowStyle} className="bg-gray-50 rounded-2xl p-6 items-center border border-gray-200">
                  <Text className="text-gray-500 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                    No active projects
                  </Text>
                </View>
              ) : (
                trulyActiveProjects.map((project: any) => (
                  <TouchableOpacity
                    key={project.id}
                    onPress={() => router.push(projectChatHref(project.id) as any)}
                    style={cardShadowStyle}
                    className="bg-gray-50 rounded-2xl p-4 mb-3 border border-gray-200"
                  >
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-black text-base flex-1 pr-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                        {project.name}
                      </Text>
                      <View className="bg-blue-100 rounded-full px-2 py-1">
                        <Text className="text-blue-700 text-[10px]" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                          Active
                        </Text>
                      </View>
                    </View>
                    <Text className="text-gray-500 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                      {project.address}
                    </Text>
                    <View className="flex-row items-center mt-2">
                      <Text className="text-gray-500 text-xs" style={{ fontFamily: 'Poppins_400Regular' }}>
                        Progress: {project.progress}%
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </View>
          )}

          {activeTab === 'pending' && (
            <View>
              {pendingProjects.length === 0 ? (
                <View style={cardShadowStyle} className="bg-gray-50 rounded-2xl p-6 items-center border border-gray-200">
                  <Text className="text-gray-500 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                    No pending projects
                  </Text>
                </View>
              ) : (
                pendingProjects.map((project: any) => (
                  <TouchableOpacity
                    key={project.id}
                    onPress={() => router.push(`${project.designId ? '/request-status' : '/house-summary'}?projectId=${project.id}` as any)}
                    style={cardShadowStyle}
                    className="bg-gray-50 rounded-2xl p-4 mb-3 border border-gray-200"
                  >
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-black text-base flex-1 pr-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                        {project.name}
                      </Text>
                      <View className="bg-amber-100 rounded-full px-2 py-1">
                        <Text className="text-amber-800 text-[10px]" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                          Pending
                        </Text>
                      </View>
                    </View>
                    <Text className="text-gray-500 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                      {project.address}
                    </Text>
                    {contractorName(project) ? (
                      <Text className="text-gray-700 text-sm mt-1" style={{ fontFamily: 'Poppins_500Medium' }}>
                        {contractorName(project)}
                      </Text>
                    ) : null}
                    <View className="flex-row items-center mt-2">
                      <Text className="text-gray-500 text-xs" style={{ fontFamily: 'Poppins_400Regular' }}>
                        {jobStep(project).label}. {jobStep(project).detail}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </View>
          )}

          {activeTab === 'declined' && (
            <View>
              {declinedProjects.length === 0 ? (
                <View style={cardShadowStyle} className="bg-gray-50 rounded-2xl p-6 items-center border border-gray-200">
                  <Text className="text-gray-500 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                    No declined projects
                  </Text>
                </View>
              ) : (
                declinedProjects.map((project: any) => (
                  <TouchableOpacity
                    key={project.id}
                    onPress={() => router.push(`${project.designId ? '/request-status' : '/house-summary'}?projectId=${project.id}` as any)}
                    style={cardShadowStyle}
                    className="bg-gray-50 rounded-2xl p-4 mb-3 border border-gray-200"
                  >
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-black text-base flex-1 pr-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                        {project.name}
                      </Text>
                      <View className="bg-red-100 rounded-full px-2 py-1">
                        <Text className="text-red-700 text-[10px]" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                          Declined
                        </Text>
                      </View>
                    </View>
                    <Text className="text-gray-500 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                      {project.address}
                    </Text>
                    {contractorName(project) ? (
                      <Text className="text-gray-700 text-sm mt-1" style={{ fontFamily: 'Poppins_500Medium' }}>
                        {contractorName(project)}
                      </Text>
                    ) : null}
                    <View className="flex-row items-center mt-2">
                      <Text className="text-gray-500 text-xs" style={{ fontFamily: 'Poppins_400Regular' }}>
                        A contractor declined this project
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </View>
          )}

          {activeTab === 'completed' && (
            <View>
              {completedProjectsAllTime.length === 0 ? (
                <View style={cardShadowStyle} className="bg-gray-50 rounded-2xl p-6 items-center border border-gray-200">
                  <Text className="text-gray-500 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                    No completed projects
                  </Text>
                </View>
              ) : (
                completedProjectsAllTime.map((project: any) => (
                  <TouchableOpacity
                    key={project.id}
                    onPress={() => router.push(projectChatHref(project.id) as any)}
                    style={cardShadowStyle}
                    className="bg-gray-50 rounded-2xl p-4 mb-3 border border-gray-200"
                  >
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-black text-base flex-1 pr-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                        {project.name}
                      </Text>
                      <View className="bg-emerald-100 rounded-full px-2 py-1">
                        <Text className="text-emerald-700 text-[10px]" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                          Completed
                        </Text>
                      </View>
                    </View>
                    <Text className="text-gray-500 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                      {project.address}
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </View>
          )}
        </View>

        {/* Menu Items */}
        <View className="mb-8">
          {menuItems.map((item, index) => (
            <TouchableOpacity
              key={index}
              onPress={() => handleMenuPress(item)}
              className={`flex-row items-center py-4 border-b border-gray-100 ${item.highlight ? 'bg-gray-50 -mx-4 px-4 rounded-2xl border-0 mb-2' : ''}`}
            >
              <View className={`w-10 h-10 rounded-full items-center justify-center ${item.highlight ? 'bg-black' : 'bg-gray-100'}`}>
                <item.icon size={20} color={item.highlight ? '#FFFFFF' : '#000000'} strokeWidth={2} />
              </View>
              <Text 
                className={`flex-1 ml-4 ${item.highlight ? 'text-black' : 'text-black'}`}
                style={{ fontFamily: item.highlight ? 'Poppins_600SemiBold' : 'Poppins_500Medium' }}
              >
                {item.label}
              </Text>
              <ChevronRight size={20} color="#A3A3A3" strokeWidth={2} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Logout */}
        <TouchableOpacity 
          onPress={handleLogout}
          className="flex-row items-center py-4 mb-8"
        >
          <View className="w-10 h-10 bg-gray-100 rounded-full items-center justify-center">
            <LogOut size={20} color="#EF4444" strokeWidth={2} />
          </View>
          <Text 
            className="flex-1 ml-4 text-red-500"
            style={{ fontFamily: 'Poppins_500Medium' }}
          >
            Log Out
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
