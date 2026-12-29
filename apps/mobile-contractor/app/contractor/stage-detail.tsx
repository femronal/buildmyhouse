import { View, Text, ScrollView, TouchableOpacity, Modal, TextInput, Alert, ActivityIndicator, Platform, Linking, useWindowDimensions } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { ArrowLeft, Package, Users, FileText, CheckCircle, File, Video, Image as ImageIcon, Music, Home, Plus, Camera, X, Phone, Upload, Download, Trash2, Check, PenLine, MessageCircle } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useProject, useUpdateStageStatus } from '@/hooks/useProjects';
import { stageDocumentationService } from '@/services/stageDocumentationService';
import { projectService } from '@/services/projectService';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { uploadFile, uploadFileWithReceipt } from '@/utils/fileUpload';
import { sha256OfFile, startLocationRequest, type CaptureMethod } from '@/lib/capture-provenance';
import { StoredImage } from '@/components/StoredImage';
import { IMAGE_ACCEPT, VIDEO_ACCEPT, VIDEO_TOO_LARGE, MAX_VIDEO_BYTES, friendlyUploadError } from '@/lib/upload-rules';
import { useResponsivePadding } from '@/lib/responsive-layout';
import { useAppAlert } from '../../components/AppAlertProvider';
import { StageItemModal } from '@/components/stage-forms/StageItemModal';

const MATERIAL_UNITS = ['bags', 'kg', 'pieces', 'liters', 'meters', 'tonnes'] as const;

type MaterialFieldErrors = {
  name: boolean;
  quantity: boolean;
  unitPrice: boolean;
  photo: boolean;
  receipt: boolean;
};

const emptyMaterialErrors = (): MaterialFieldErrors => ({
  name: false,
  quantity: false,
  unitPrice: false,
  photo: false,
  receipt: false,
});

const getFileIcon = (type: string) => {
  switch (type) {
    case "pdf":
    case "doc":
      return <FileText size={20} color="#FFFFFF" strokeWidth={2} />;
    case "video":
      return <Video size={20} color="#FFFFFF" strokeWidth={2} />;
    case "image":
      return <ImageIcon size={20} color="#FFFFFF" strokeWidth={2} />;
    case "audio":
      return <Music size={20} color="#FFFFFF" strokeWidth={2} />;
    default:
      return <File size={20} color="#FFFFFF" strokeWidth={2} />;
  }
};

export default function GCStageDetailScreen() {
  const router = useRouter();
  const { showAlert } = useAppAlert();
  const { width: screenWidth } = useWindowDimensions();
  const unitLabelSize = screenWidth < 480 ? 10 : 12;
  const { stageId, name, status, projectId, tab, itemId, edit } = useLocalSearchParams();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'materials' | 'team' | 'files'>('materials');
  const [editItem, setEditItem] = useState<{ kind: 'material' | 'team' | 'file'; item: any } | null>(null);
  const openedEdit = useRef(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentRequested, setPaymentRequested] = useState(false);
  
  // Form modals
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [showMaterialModal, setShowMaterialModal] = useState(false);
  const [showFileModal, setShowFileModal] = useState(false);
  
  // Delete confirmation modals
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [materialToDelete, setMaterialToDelete] = useState<{ id: string; name: string } | null>(null);
  const [showDeleteTeamModal, setShowDeleteTeamModal] = useState(false);
  const [teamMemberToDelete, setTeamMemberToDelete] = useState<{ id: string; name: string } | null>(null);
  const [showDeleteFileModal, setShowDeleteFileModal] = useState(false);
  const [fileToDelete, setFileToDelete] = useState<{ id: string; name: string; isMedia: boolean } | null>(null);
  const [showFileTooLargeModal, setShowFileTooLargeModal] = useState(false);
  const [showStageChangeModal, setShowStageChangeModal] = useState(false);
  
  // Mark as complete modal
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [confirmations, setConfirmations] = useState({
    stageComplete: false,
  });
  
  // Documentation requirements modal
  const [showDocsRequiredModal, setShowDocsRequiredModal] = useState(false);
  const [missingRequirements, setMissingRequirements] = useState<string[]>([]);
  
  // Update stage status mutation
  const updateStageStatusMutation = useUpdateStageStatus();
  
  // Form states
  const [teamForm, setTeamForm] = useState({
    name: '',
    role: '',
    phone: '',
    email: '',
    dailyRate: '',
    rateType: 'daily' as 'daily' | 'hourly' | 'fixed',
    notes: '',
    photoUri: '' as string | null,
    invoiceUri: '' as string | null,
    photoFile: null as File | null,
    invoiceFile: null as File | null,
    photoName: '' as string,
    invoiceName: '' as string,
  });
  
  const [materialForm, setMaterialForm] = useState({
    name: '',
    brand: '',
    quantity: '',
    unit: 'bags',
    unitPrice: '',
    supplier: '',
    supplierContact: '',
    notes: '',
    photoUri: '' as string | null,
    receiptUri: '' as string | null,
    photoFile: null as File | null,
    receiptFile: null as File | null,
    photoName: '' as string,
    receiptName: '' as string,
  });
  const [materialFieldErrors, setMaterialFieldErrors] = useState<MaterialFieldErrors>(emptyMaterialErrors);
  const [materialSubmitError, setMaterialSubmitError] = useState('');
  
  const [fileForm, setFileForm] = useState({
    type: 'photo' as 'photo' | 'video' | 'document',
    caption: '',
    fileUri: '' as string | null,
    fileFile: null as File | null,
    fileName: '' as string,
    fileMimeType: '' as string,
    captureMethod: null as CaptureMethod | null,
    capturedAt: null as string | null,
  });
  const locationRequestRef = useRef<Promise<{ lat: number; lng: number; accuracyMeters: number } | null> | null>(null);
  const pendingCaptureRef = useRef<{ captureMethod: CaptureMethod | null; capturedAt: string | null }>({
    captureMethod: null,
    capturedAt: null,
  });

  // Rename modal state
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameType, setRenameType] = useState<'photo' | 'invoice' | 'receipt' | 'file' | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [pendingFileData, setPendingFileData] = useState<{
    uri: string;
    fileName: string;
    file?: File;
    mimeType?: string;
    captureMethod?: CaptureMethod | null;
    capturedAt?: string | null;
  } | null>(null);
  const [stageChangeForm, setStageChangeForm] = useState({
    requestTypes: [] as ('additional_funding' | 'additional_timing' | 'change_of_site')[],
    additionalAmount: '',
    additionalDurationDays: '',
    siteChangeDetails: '',
    reason: '',
    documentEvidence: [] as { uri: string; name: string; mimeType?: string; file?: File | null }[],
    mediaEvidence: [] as { uri: string; name: string; mimeType?: string; file?: File | null }[],
  });

  // Fetch project to get stage data
  const { data: project, refetch: refetchProject } = useProject(projectId as string || null);

  const stage = project?.stages?.find((s: any) => s.id === stageId) as any;

  useEffect(() => {
    const nextTab = String(tab || '');
    if (nextTab === 'materials' || nextTab === 'team' || nextTab === 'files') setActiveTab(nextTab);
  }, [tab]);

  useEffect(() => {
    if (openedEdit.current || String(edit || '') !== '1' || !itemId || !stage) return;
    const id = String(itemId);
    const material = (stage.materials || []).find((item: any) => item.id === id);
    const member = (stage.teamMembers || []).find((item: any) => item.id === id);
    const mediaItem = (stage.media || []).find((item: any) => item.id === id);
    const documentItem = (stage.documents || []).find((item: any) => item.id === id);
    if (material) setEditItem({ kind: 'material', item: { ...material, stageId: stage.id } });
    else if (member) setEditItem({ kind: 'team', item: { ...member, stageId: stage.id } });
    else if (mediaItem) setEditItem({ kind: 'file', item: { ...mediaItem, stageId: stage.id, itemType: 'media', name: mediaItem.caption || 'Photo' } });
    else if (documentItem) setEditItem({ kind: 'file', item: { ...documentItem, stageId: stage.id, itemType: 'document', isMedia: false } });
    else return;
    openedEdit.current = true;
  }, [edit, itemId, stage]);
  const actualStatus = stage?.status || status;
  const isWaiting = actualStatus === 'pending_homeowner_approval';
  const isComplete = actualStatus === 'complete' || actualStatus === 'completed';
  const isInProgress = !isWaiting && !isComplete && (actualStatus === 'in-progress' || actualStatus === 'in_progress');
  const homeownerFirstName = String(project?.homeowner?.fullName || 'the homeowner').trim().split(' ')[0];
  const materials = stage?.materials || [];
  const teamMembers = stage?.teamMembers || [];
  const media = stage?.media || [];
  const documents = stage?.documents || [];
  const pendingStageChangeRequest = stage?.changeRequests?.find((request: any) => request.status === 'pending');
  const allFiles = [
    ...media.map((m: any) => ({ ...m, fileType: m.type, isMedia: true, name: m.url?.split('/').pop() || 'Media' })),
    ...documents.map((d: any) => ({ ...d, fileType: d.type, isMedia: false, name: d.name || d.url?.split('/').pop() || 'Document' })),
  ];

  const openReceipt = (url?: string) => {
    if (!url) {
      Alert.alert('No receipt', 'This material has no receipt attached');
      return;
    }
    Linking.openURL(url).catch(() => Alert.alert('Error', 'Unable to open receipt'));
  };

  const callSupplier = (phone?: string) => {
    if (!phone) {
      Alert.alert('No contact', 'No supplier phone number provided');
      return;
    }
    const telUrl = `tel:${phone}`;
    Linking.openURL(telUrl).catch(() => Alert.alert('Error', 'Unable to start a call on this device'));
  };

  const callTeamMember = (phone?: string) => {
    if (!phone) {
      Alert.alert('No contact', 'No phone number provided');
      return;
    }
    Linking.openURL(`tel:${phone}`).catch(() => Alert.alert('Error', 'Unable to make call'));
  };

  const openInvoice = (url?: string) => {
    if (!url) {
      Alert.alert('No invoice', 'This team member has no invoice attached');
      return;
    }
    Linking.openURL(url).catch(() => Alert.alert('Error', 'Unable to open invoice'));
  };

  const downloadFile = (url?: string, fileName?: string) => {
    if (!url) {
      Alert.alert('No file', 'File URL not available');
      return;
    }
    Linking.openURL(url).catch(() => Alert.alert('Error', 'Unable to download file'));
  };

  const isFileTooLargeError = (error: any) => {
    const message = String(error?.message || '').toLowerCase();
    return (
      message.includes('file too large') ||
      message.includes('payload too large') ||
      message.includes('413')
    );
  };

  const handleRequestPayment = () => {
    setPaymentRequested(true);
    setTimeout(() => {
      setShowPaymentModal(false);
      if (router.canGoBack()) {
        router.back();
      } else {
        router.push(`/contractor/gc-project-detail?id=${projectId}`);
      }
    }, 1500);
  };

  const takePickedCapture = () => {
    const staged = pendingCaptureRef.current;
    pendingCaptureRef.current = { captureMethod: null, capturedAt: null };
    if (fileForm.type === 'video') return { captureMethod: 'gallery' as CaptureMethod, capturedAt: null as string | null };
    if (fileForm.type === 'photo') return staged;
    return { captureMethod: null, capturedAt: null };
  };

  const clearRename = () => {
    locationRequestRef.current = null;
    setShowRenameModal(false);
    setPendingFileData(null);
    setRenameType(null);
    setRenameValue('');
  };

  // Image picker handlers
  const pickImage = async (type: 'photo' | 'invoice' | 'receipt' | 'file') => {
    try {
      if (Platform.OS === 'web') {
        // For web, use a hidden file input
        const input = document.createElement('input');
        input.type = 'file';
        // Set accept based on type and current fileForm type
        if (type === 'file') {
          if (fileForm.type === 'document') {
            input.accept = '.pdf,application/pdf';
          } else if (fileForm.type === 'video') {
            input.accept = VIDEO_ACCEPT;
          } else {
            input.accept = IMAGE_ACCEPT;
          }
        } else {
          input.accept = type === 'receipt' || type === 'invoice' ? `.pdf,application/pdf,${IMAGE_ACCEPT}` : IMAGE_ACCEPT;
        }
        input.multiple = false; // Only allow single file selection
        input.onchange = (e: any) => {
          const file = e.target.files?.[0];
          if (file) {
            const uri = URL.createObjectURL(file);
            const fileName = file.name;

            // Only "Files" should be renameable. Team/Material uploads are named by the form fields.
            if (type === 'file') {
              const capture = takePickedCapture();
              setPendingFileData({
                uri,
                fileName,
                file,
                mimeType: file.type,
                captureMethod: capture.captureMethod,
                capturedAt: capture.capturedAt,
              });
              setRenameType(type);
              setRenameValue(fileName);
              setShowRenameModal(true);
              return;
            }

            if (type === 'photo') {
              // Used by both Team photo and Material photo depending on which modal is open.
              // We set both; only the visible modal/form will use it.
              setTeamForm(prev => ({ ...prev, photoUri: uri, photoFile: file, photoName: fileName }));
              setMaterialForm(prev => ({ ...prev, photoUri: uri, photoFile: file, photoName: fileName }));
              return;
            }

            if (type === 'invoice') {
              setTeamForm(prev => ({ ...prev, invoiceUri: uri, invoiceFile: file, invoiceName: fileName }));
              return;
            }

            if (type === 'receipt') {
              setMaterialForm(prev => ({ ...prev, receiptUri: uri, receiptFile: file, receiptName: fileName }));
              return;
            }
          }
        };
        input.click();
        return;
      }

      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'We need camera roll permissions to upload images');
        return;
      }

      const pickingVideo = type === 'file' && fileForm.type === 'video';
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: pickingVideo ? ['videos'] : type === 'file' ? ['images', 'videos'] : ['images'],
        quality: 0.8,
        allowsMultipleSelection: false,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        videoMaxDuration: pickingVideo ? 180 : undefined,
        videoQuality: pickingVideo ? ImagePicker.UIImagePickerControllerQualityType.Medium : undefined,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        if (pickingVideo && asset.fileSize && asset.fileSize > MAX_VIDEO_BYTES) {
          showAlert('Upload error', VIDEO_TOO_LARGE);
          return;
        }
        const uri = asset.uri;
        const fileName = asset.fileName || asset.uri.split('/').pop() || `file-${Date.now()}`;

        // Only "Files" should be renameable. Team/Material uploads are named by the form fields.
        if (type === 'file') {
          const capture = takePickedCapture();
          setPendingFileData({
            uri,
            fileName,
            mimeType: asset.mimeType || undefined,
            captureMethod: capture.captureMethod,
            capturedAt: capture.capturedAt,
          });
          setRenameType(type);
          setRenameValue(fileName);
          setShowRenameModal(true);
          return;
        }

        if (type === 'photo') {
          // Used by both Team photo and Material photo depending on which modal is open.
          // We set both; only the visible modal/form will use it.
          setTeamForm(prev => ({ ...prev, photoUri: uri, photoName: fileName }));
          setMaterialForm(prev => ({ ...prev, photoUri: uri, photoName: fileName }));
          return;
        }

        if (type === 'invoice') {
          setTeamForm(prev => ({ ...prev, invoiceUri: uri, invoiceName: fileName }));
          return;
        }

        if (type === 'receipt') {
          setMaterialForm(prev => ({ ...prev, receiptUri: uri, receiptName: fileName }));
          return;
        }
      }
    } catch (error) {
      showAlert('Upload error', friendlyUploadError(error));
    }
  };

  const chooseFromGallery = () => {
    locationRequestRef.current = null;
    pendingCaptureRef.current = { captureMethod: 'gallery', capturedAt: null };
    pickImage('file');
  };

  const takePhotoNow = async () => {
    pendingCaptureRef.current = { captureMethod: null, capturedAt: null };
    if (Platform.OS === 'web') {
      locationRequestRef.current = startLocationRequest();
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = IMAGE_ACCEPT;
      input.setAttribute('capture', 'environment');
      input.multiple = false;
      input.onchange = (event: any) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const capturedAt = new Date().toISOString();
        const fresh = typeof file.lastModified === 'number' && Date.now() - file.lastModified <= 5 * 60 * 1000;
        if (!fresh) locationRequestRef.current = null;
        const uri = URL.createObjectURL(file);
        setPendingFileData({
          uri,
          fileName: file.name,
          file,
          mimeType: file.type,
          captureMethod: fresh ? 'camera' : 'gallery',
          capturedAt,
        });
        setRenameType('file');
        setRenameValue(file.name);
        setShowRenameModal(true);
      };
      input.click();
      return;
    }

    locationRequestRef.current = null;
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert('Permission needed', 'We need camera permission to take a photo');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const uri = asset.uri;
      const fileName = asset.fileName || uri.split('/').pop() || `photo-${Date.now()}`;
      setPendingFileData({
        uri,
        fileName,
        mimeType: asset.mimeType || undefined,
        captureMethod: 'camera',
        capturedAt: new Date().toISOString(),
      });
      setRenameType('file');
      setRenameValue(fileName);
      setShowRenameModal(true);
    } catch (error) {
      showAlert('Upload error', friendlyUploadError(error));
    }
  };

  // Add team member mutation
  const addTeamMemberMutation = useMutation({
    mutationFn: async (data: any) => {
      // Upload photos first
      let photoUrl: string | undefined;
      let invoiceUrl: string | undefined;
      
      try {
        if (data.photoUri) {
          if (Platform.OS === 'web' && data.photoFile) {
            const fileUri = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.readAsDataURL(data.photoFile);
            });
            photoUrl = await uploadFile(fileUri, 'image', {
              fileName: data.photoName || data.photoFile?.name,
              mimeType: data.photoFile?.type,
            });
          } else {
            photoUrl = await uploadFile(data.photoUri, 'image');
          }
        }
        
        if (data.invoiceUri) {
          if (Platform.OS === 'web' && data.invoiceFile) {
            const fileUri = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.readAsDataURL(data.invoiceFile);
            });
            invoiceUrl = await uploadFile(fileUri, 'document', {
              fileName: data.invoiceName || data.invoiceFile?.name,
              mimeType: data.invoiceFile?.type,
            });
          } else {
            invoiceUrl = await uploadFile(data.invoiceUri, 'document');
          }
        }
      } catch (error: any) {
        throw new Error(friendlyUploadError(error));
      }
      
      // Now save the team member with uploaded URLs
      return stageDocumentationService.addTeamMember(projectId as string, stageId as string, {
        name: data.name,
        role: data.role,
        phone: data.phone || undefined,
        email: data.email || undefined,
        dailyRate: data.dailyRate ? parseFloat(data.dailyRate) : undefined,
        rateType: data.rateType,
        notes: data.notes || undefined,
        photoUrl,
        invoiceUrl,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      refetchProject();
      setShowTeamModal(false);
      setTeamForm({
        name: '',
        role: '',
        phone: '',
        email: '',
        dailyRate: '',
        rateType: 'daily',
        notes: '',
        photoUri: null,
        invoiceUri: null,
        photoFile: null,
        invoiceFile: null,
        photoName: '',
        invoiceName: '',
      });
      Alert.alert('Success', 'Team member added successfully');
    },
    onError: (error: any) => {
      Alert.alert('Error', error?.message || 'Failed to add team member');
    },
  });

  // Add material mutation
  const addMaterialMutation = useMutation({
    mutationFn: async (data: any) => {
      // Upload photos first
      let photoUrl: string | undefined;
      let receiptUrl: string | undefined;
      
      try {
        if (data.photoUri) {
          if (Platform.OS === 'web' && data.photoFile) {
            const fileUri = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.readAsDataURL(data.photoFile);
            });
            photoUrl = await uploadFile(fileUri, 'image', {
              fileName: data.photoName || data.photoFile?.name,
              mimeType: data.photoFile?.type,
            });
          } else {
            photoUrl = await uploadFile(data.photoUri, 'image');
          }
        }
        
        if (data.receiptUri) {
          if (Platform.OS === 'web' && data.receiptFile) {
            const fileUri = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.readAsDataURL(data.receiptFile);
            });
            receiptUrl = await uploadFile(fileUri, 'document', {
              fileName: data.receiptName || data.receiptFile?.name,
              mimeType: data.receiptFile?.type,
            });
          } else {
            receiptUrl = await uploadFile(data.receiptUri, 'document');
          }
        }
      } catch (error: any) {
        throw new Error(friendlyUploadError(error));
      }
      
      const quantity = parseFloat(data.quantity) || 0;
      const unitPrice = parseFloat(data.unitPrice) || 0;
      
      // Now save the material with uploaded URLs
      return stageDocumentationService.addMaterial(projectId as string, stageId as string, {
        name: data.name,
        brand: data.brand || undefined,
        quantity,
        unit: data.unit,
        unitPrice,
        supplier: data.supplier || undefined,
        supplierContact: data.supplierContact || undefined,
        notes: data.notes || undefined,
        photoUrl,
        receiptUrl,
        payeeKind: 'shop',
        status: 'planned',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      refetchProject();
      setShowMaterialModal(false);
      setMaterialForm({
        name: '',
        brand: '',
        quantity: '',
        unit: 'bags',
        unitPrice: '',
        supplier: '',
        supplierContact: '',
        notes: '',
        photoUri: null,
        receiptUri: null,
        photoFile: null,
        receiptFile: null,
        photoName: '',
        receiptName: '',
      });
      setMaterialFieldErrors(emptyMaterialErrors());
      setMaterialSubmitError('');
      showAlert('Material added', 'The material was saved.');
    },
    onError: (error: any) => {
      const message = friendlyUploadError(error);
      setMaterialSubmitError(message);
      showAlert('Could not add this material', message);
    },
  });

  // Add media/document mutation
  const addMediaMutation = useMutation({
    mutationFn: async (data: any) => {
      let fileUrl: string = '';
      let receipt: {
        url: string;
        sha256?: string | null;
        originalSha256?: string | null;
        fingerprintToken?: string | null;
      } | null = null;

      try {
        if (!data.fileUri) throw new Error('No file selected');
        if (data.type === 'document') {
          const uploadType = 'document';
          if (Platform.OS === 'web' && data.fileFile) {
            const fileUri = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.readAsDataURL(data.fileFile);
            });
            fileUrl = await uploadFile(fileUri, uploadType, {
              fileName: data.fileName || data.fileFile?.name,
              mimeType: data.fileMimeType || data.fileFile?.type,
            });
          } else {
            fileUrl = await uploadFile(data.fileUri, uploadType, {
              fileName: data.fileName,
              mimeType: data.fileMimeType || data.fileFile?.type,
            });
          }
        } else {
          const originalSha256 = data.fileFile ? await sha256OfFile(data.fileFile) : null;
          const uploadType = data.type === 'video' ? 'media' : 'image';
          const uploadOptions = {
            fileName: data.fileName || data.fileFile?.name,
            mimeType: data.fileMimeType || data.fileFile?.type,
            originalSha256,
          };
          if (Platform.OS === 'web' && data.fileFile) {
            const fileUri = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.readAsDataURL(data.fileFile);
            });
            receipt = await uploadFileWithReceipt(fileUri, uploadType, uploadOptions);
          } else {
            receipt = await uploadFileWithReceipt(data.fileUri, uploadType, uploadOptions);
          }
          fileUrl = receipt.url;
        }
      } catch (error: any) {
        throw new Error(friendlyUploadError(error));
      }

      let loc: { lat: number; lng: number; accuracyMeters: number } | null = null;
      if (data.type !== 'document') {
        const pendingLocation = locationRequestRef.current;
        locationRequestRef.current = null;
        try {
          loc = pendingLocation ? await pendingLocation : null;
        } catch {
          loc = null;
        }
      }

      if (data.type === 'document') {
        return stageDocumentationService.addDocument(projectId as string, stageId as string, {
          type: 'other',
          name: data.fileName || 'Document',
          url: fileUrl,
          category: 'general',
          notes: data.caption || undefined,
        });
      }

      const captureMethod = data.type === 'video' ? 'gallery' : data.captureMethod || undefined;
      return stageDocumentationService.addMedia(projectId as string, stageId as string, {
        type: data.type,
        url: fileUrl,
        caption: data.caption || data.fileName || undefined,
        ...(captureMethod ? { captureMethod } : {}),
        ...(data.capturedAt ? { capturedAt: data.capturedAt } : {}),
        ...(loc ? { captureLat: loc.lat, captureLng: loc.lng, accuracyMeters: loc.accuracyMeters } : {}),
        ...(receipt?.sha256 ? { sha256: receipt.sha256 } : {}),
        ...(receipt?.originalSha256 ? { originalSha256: receipt.originalSha256 } : {}),
        ...(receipt?.fingerprintToken ? { fingerprintToken: receipt.fingerprintToken } : {}),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      refetchProject();
      setShowFileModal(false);
      locationRequestRef.current = null;
      setFileForm({
        type: 'photo',
        caption: '',
        fileUri: null,
        fileFile: null,
        fileName: '',
        fileMimeType: '',
        captureMethod: null,
        capturedAt: null,
      });
      Alert.alert('Success', 'File uploaded successfully');
    },
    onError: (error: any) => {
      if (isFileTooLargeError(error)) {
        setShowFileTooLargeModal(true);
        return;
      }
      showAlert('Upload error', friendlyUploadError(error));
    },
  });

  const handleAddTeamMember = () => {
    if (!teamForm.name || !teamForm.role) {
      Alert.alert('Required Fields', 'Name and role are required');
      return;
    }
    addTeamMemberMutation.mutate(teamForm);
  };

  const handleAddMaterial = () => {
    const errors: MaterialFieldErrors = {
      name: !String(materialForm.name || '').trim(),
      quantity: !(Number(materialForm.quantity) > 0),
      unitPrice: !(Number(materialForm.unitPrice) > 0),
      photo: !materialForm.photoUri,
      receipt: !materialForm.receiptUri,
    };
    setMaterialFieldErrors(errors);
    const missing = [
      errors.name ? 'material name' : '',
      errors.quantity ? 'quantity' : '',
      errors.unitPrice ? 'unit price' : '',
      errors.photo ? 'material photo' : '',
      errors.receipt ? 'receipt' : '',
    ].filter(Boolean);
    if (missing.length > 0) {
      const message = `Add ${missing.join(', ')} before submitting.`;
      setMaterialSubmitError(message);
      showAlert('Could not add this material', message);
      return;
    }
    setMaterialSubmitError('');
    addMaterialMutation.mutate(materialForm);
  };

  const handleAddFile = () => {
    if (!fileForm.fileUri) {
      Alert.alert('Required', 'Please select a file to upload');
      return;
    }
    addMediaMutation.mutate(fileForm);
  };

  const toggleStageChangeType = (type: 'additional_funding' | 'additional_timing' | 'change_of_site') => {
    setStageChangeForm((prev) => {
      const hasType = prev.requestTypes.includes(type);
      return {
        ...prev,
        requestTypes: hasType ? prev.requestTypes.filter((item) => item !== type) : [...prev.requestTypes, type],
      };
    });
  };

  const pickStageChangeEvidence = async (bucket: 'documentEvidence' | 'mediaEvidence') => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: bucket === 'documentEvidence'
          ? ['application/pdf', 'image/*', 'image/heic', 'image/heif']
          : ['video/*', 'video/mp4', 'video/quicktime', 'video/3gpp', 'video/webm', 'video/x-matroska', 'video/x-msvideo'],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      setStageChangeForm((prev) => ({
        ...prev,
        [bucket]: [
          ...prev[bucket],
          {
            uri: asset.uri,
            name: asset.name || `evidence-${Date.now()}`,
            mimeType: asset.mimeType || undefined,
            file: Platform.OS === 'web' ? ((asset as any).file || null) : null,
          },
        ],
      }));
    } catch (error: any) {
      showAlert('Upload error', friendlyUploadError(error));
    }
  };

  const removeStageChangeEvidence = (bucket: 'documentEvidence' | 'mediaEvidence', index: number) => {
    setStageChangeForm((prev) => ({
      ...prev,
      [bucket]: prev[bucket].filter((_, fileIndex) => fileIndex !== index),
    }));
  };

  const submitStageChangeMutation = useMutation({
    mutationFn: async () => {
      if (!projectId || !stageId) throw new Error('Missing project context');
      if (stageChangeForm.requestTypes.length === 0) {
        throw new Error('Select at least one type of change');
      }
      if (!stageChangeForm.reason.trim()) {
        throw new Error('Please describe the reason for this change');
      }

      const totalEvidence = [...stageChangeForm.documentEvidence, ...stageChangeForm.mediaEvidence];
      if (totalEvidence.length === 0) {
        throw new Error('At least one proof file is required');
      }

      const uploadedEvidence = [] as { url: string; type: string; label?: string }[];
      for (const evidence of totalEvidence) {
        const mimeType = String(evidence.mimeType || '').toLowerCase();
        const uploadType =
          mimeType.startsWith('image/')
            ? 'image'
            : mimeType.startsWith('video/') || mimeType.startsWith('audio/')
              ? 'media'
              : 'document';
        const url = await uploadFile(evidence.uri, uploadType, {
          fileName: evidence.name,
          mimeType: evidence.mimeType,
        });
        uploadedEvidence.push({
          url,
          type: mimeType || (uploadType === 'media' ? 'video' : uploadType),
          label: evidence.name,
        });
      }

      return stageDocumentationService.createStageChangeRequest(projectId as string, stageId as string, {
        requestTypes: stageChangeForm.requestTypes,
        additionalAmount: stageChangeForm.requestTypes.includes('additional_funding')
          ? Number(stageChangeForm.additionalAmount || 0)
          : undefined,
        additionalDurationDays: stageChangeForm.requestTypes.includes('additional_timing')
          ? Number(stageChangeForm.additionalDurationDays || 0)
          : undefined,
        requestedSiteChange: stageChangeForm.requestTypes.includes('change_of_site'),
        siteChangeDetails: stageChangeForm.requestTypes.includes('change_of_site')
          ? stageChangeForm.siteChangeDetails.trim()
          : undefined,
        reason: stageChangeForm.reason.trim(),
        evidence: uploadedEvidence,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gc-projects', projectId] });
      refetchProject();
      setShowStageChangeModal(false);
      setStageChangeForm({
        requestTypes: [],
        additionalAmount: '',
        additionalDurationDays: '',
        siteChangeDetails: '',
        reason: '',
        documentEvidence: [],
        mediaEvidence: [],
      });
      Alert.alert('Submitted', 'Your stage change request has been sent for admin verification.');
    },
    onError: (error: any) => {
      Alert.alert('Unable to submit', error?.message || 'Failed to submit stage change request');
    },
  });

  // Delete material mutation
  const deleteMaterialMutation = useMutation({
    mutationFn: async (materialId: string) => {
      return stageDocumentationService.deleteMaterial(materialId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      refetchProject();
      Alert.alert('Success', 'Material deleted successfully');
    },
    onError: (error: any) => {
      console.error('❌ [Delete Material] Error:', error);
      Alert.alert('Error', error?.message || 'Failed to delete material');
    },
  });

  const handleDeleteMaterial = (materialId: string, materialName: string) => {
    if (!materialId) {
      console.error('❌ [Delete Material] No material ID provided');
      Alert.alert('Error', 'Cannot delete material: No ID found');
      return;
    }
    
    // Show custom delete confirmation modal
    setMaterialToDelete({ id: materialId, name: materialName });
    setShowDeleteModal(true);
  };

  const confirmDeleteMaterial = () => {
    if (materialToDelete) {
      deleteMaterialMutation.mutate(materialToDelete.id);
      setShowDeleteModal(false);
      setMaterialToDelete(null);
    }
  };

  const cancelDeleteMaterial = () => {
    setShowDeleteModal(false);
    setMaterialToDelete(null);
  };

  // Delete team member mutation
  const deleteTeamMemberMutation = useMutation({
    mutationFn: async (teamMemberId: string) => {
      return stageDocumentationService.deleteTeamMember(teamMemberId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      refetchProject();
      Alert.alert('Success', 'Team member deleted successfully');
    },
    onError: (error: any) => {
      console.error('❌ [Delete Team Member] Error:', error);
      Alert.alert('Error', error?.message || 'Failed to delete team member');
    },
  });

  const handleDeleteTeamMember = (teamMemberId: string, teamMemberName: string) => {
    if (!teamMemberId) {
      console.error('❌ [Delete Team Member] No team member ID provided');
      Alert.alert('Error', 'Cannot delete team member: No ID found');
      return;
    }
    
    // Show custom delete confirmation modal
    setTeamMemberToDelete({ id: teamMemberId, name: teamMemberName });
    setShowDeleteTeamModal(true);
  };

  const confirmDeleteTeamMember = () => {
    if (teamMemberToDelete) {
      deleteTeamMemberMutation.mutate(teamMemberToDelete.id);
      setShowDeleteTeamModal(false);
      setTeamMemberToDelete(null);
    }
  };

  const cancelDeleteTeamMember = () => {
    setShowDeleteTeamModal(false);
    setTeamMemberToDelete(null);
  };

  // Delete file mutation (for both media and documents)
  const deleteFileMutation = useMutation({
    mutationFn: async (data: { id: string; isMedia: boolean }) => {
      if (data.isMedia) {
        return stageDocumentationService.deleteMedia(data.id);
      } else {
        return stageDocumentationService.deleteDocument(data.id);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      refetchProject();
      Alert.alert('Success', 'File deleted successfully');
    },
    onError: (error: any) => {
      console.error('❌ [Delete File] Error:', error);
      Alert.alert('Error', error?.message || 'Failed to delete file');
    },
  });

  const handleDeleteFile = (fileId: string, fileName: string, isMedia: boolean) => {
    if (!fileId) {
      console.error('❌ [Delete File] No file ID provided');
      Alert.alert('Error', 'Cannot delete file: No ID found');
      return;
    }
    
    // Show custom delete confirmation modal
    setFileToDelete({ id: fileId, name: fileName, isMedia });
    setShowDeleteFileModal(true);
  };

  const confirmDeleteFile = () => {
    if (fileToDelete) {
      deleteFileMutation.mutate({ id: fileToDelete.id, isMedia: fileToDelete.isMedia });
      setShowDeleteFileModal(false);
      setFileToDelete(null);
    }
  };

  const cancelDeleteFile = () => {
    setShowDeleteFileModal(false);
    setFileToDelete(null);
  };

  const { horizontalPad, headerPaddingTop, scrollBottomPadding, insets } =
    useResponsivePadding('stack');

  return (
    <View className="flex-1 bg-[#0A1628]">
      <View className="pb-4" style={{ paddingTop: headerPaddingTop, paddingHorizontal: horizontalPad }}>
        <View className="flex-row items-center mb-4">
          <TouchableOpacity 
            onPress={() => router.canGoBack() ? router.back() : router.push(`/contractor/gc-project-detail?id=${projectId}`)} 
            className="w-10 h-10 bg-black/50 rounded-full items-center justify-center mr-3"
          >
            <ArrowLeft size={22} color="#FFFFFF" strokeWidth={2} />
          </TouchableOpacity>
          <TouchableOpacity 
            onPress={() => router.push('/contractor/gc-dashboard')} 
            className="w-10 h-10 bg-black/50 rounded-full items-center justify-center"
          >
            <Home size={20} color="#FFFFFF" strokeWidth={2} />
          </TouchableOpacity>
        </View>
        
        <View className="flex-row items-start justify-between mb-2">
          <Text
            className="text-2xl text-white flex-1 mr-3"
            style={{ fontFamily: 'Poppins_800ExtraBold' }}
            numberOfLines={3}
          >
            {name}
          </Text>
          <TouchableOpacity
            onPress={() => setShowStageChangeModal(true)}
            className="w-10 h-10 rounded-full bg-blue-600/20 border border-blue-500 items-center justify-center"
            accessibilityLabel="Request stage change"
          >
            <PenLine size={18} color="#60A5FA" strokeWidth={2.2} />
          </TouchableOpacity>
        </View>
        {stage?.doneWhen ? (
          <Text className="text-gray-300 text-sm mb-2" style={{ fontFamily: 'Poppins_400Regular', lineHeight: 20 }}>
            Done when: {stage.doneWhen}
          </Text>
        ) : null}
        <View className={`rounded-full px-3 py-1 self-start ${isComplete ? 'bg-green-600' : isWaiting ? 'bg-gray-500' : 'bg-blue-600'}`}>
          <Text 
            className="text-xs text-white"
            style={{ fontFamily: 'Poppins_500Medium' }}
          >
            {isComplete ? 'Complete' : isWaiting ? 'Sent for homeowner approval' : 'In Progress'}
          </Text>
        </View>
        {isWaiting && stage?.submittedForApprovalAt ? (
          <Text className="text-gray-300 text-xs mt-2" style={{ fontFamily: 'Poppins_400Regular' }}>
            Submitted {new Date(stage.submittedForApprovalAt).toLocaleString()}
          </Text>
        ) : null}
        {!!pendingStageChangeRequest && (
          <Text className="text-amber-300 text-xs mt-2" style={{ fontFamily: 'Poppins_500Medium' }}>
            Stage change request pending admin review
          </Text>
        )}
      </View>

      {/* Tab Navigation */}
      <View className="flex-row mb-4" style={{ paddingHorizontal: horizontalPad }}>
        <View className="flex-1 bg-[#1E3A5F] rounded-xl p-1 flex-row border border-blue-900">
          <TouchableOpacity
            onPress={() => setActiveTab('materials')}
            className={`flex-1 py-3 rounded-lg flex-row items-center justify-center ${
              activeTab === 'materials' ? 'bg-blue-600' : ''
            }`}
          >
            <Package size={16} color={activeTab === 'materials' ? '#FFFFFF' : '#6B7280'} strokeWidth={2} />
            <Text 
              className={`ml-2 text-sm ${activeTab === 'materials' ? 'text-white' : 'text-gray-400'}`}
              style={{ fontFamily: 'Poppins_600SemiBold' }}
            >
              Materials
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('team')}
            className={`flex-1 py-3 rounded-lg flex-row items-center justify-center ${
              activeTab === 'team' ? 'bg-blue-600' : ''
            }`}
          >
            <Users size={16} color={activeTab === 'team' ? '#FFFFFF' : '#6B7280'} strokeWidth={2} />
            <Text 
              className={`ml-2 text-sm ${activeTab === 'team' ? 'text-white' : 'text-gray-400'}`}
              style={{ fontFamily: 'Poppins_600SemiBold' }}
            >
              Team
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('files')}
            className={`flex-1 py-3 rounded-lg flex-row items-center justify-center ${
              activeTab === 'files' ? 'bg-blue-600' : ''
            }`}
          >
            <FileText size={16} color={activeTab === 'files' ? '#FFFFFF' : '#6B7280'} strokeWidth={2} />
            <Text 
              className={`ml-2 text-sm ${activeTab === 'files' ? 'text-white' : 'text-gray-400'}`}
              style={{ fontFamily: 'Poppins_600SemiBold' }}
            >
              Files
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: horizontalPad,
          paddingBottom: scrollBottomPadding + 140,
        }}
      >
        {/* Materials Tab */}
        {activeTab === 'materials' && (
          <View className="pb-32">
            <TouchableOpacity
              onPress={() => setShowMaterialModal(true)}
              className="bg-blue-600 rounded-xl p-4 mb-4 flex-row items-center justify-center"
            >
              <Plus size={20} color="#FFFFFF" strokeWidth={2} />
              <Text className="text-white ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Add Material
              </Text>
            </TouchableOpacity>
            
            {materials.length === 0 ? (
              <View className="bg-[#1E3A5F] rounded-xl p-6 items-center border border-blue-900">
                <Package size={48} color="#6B7280" strokeWidth={1.5} />
                <Text className="text-gray-400 text-lg mt-4" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  No Materials Yet
                </Text>
                <Text className="text-gray-500 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Add materials for this stage
                </Text>
              </View>
            ) : (
              materials.map((material: any, index: number) => (
                <View key={material.id || index} className="bg-[#1E3A5F] rounded-xl mb-4 overflow-hidden border border-blue-900 relative">
                  <View className="flex-row p-4">
                    {material.photoUrl ? (
                      <StoredImage uri={material.photoUrl} className="w-24 h-24 bg-gray-700 rounded-xl" />
                    ) : (
                      <View className="w-24 h-24 bg-gray-700 rounded-xl items-center justify-center">
                        <Package size={32} color="#6B7280" strokeWidth={2} />
                      </View>
                    )}
                    <View className="flex-1 p-4 justify-center">
                      <Text 
                        className="text-base text-white mb-1"
                        style={{ fontFamily: 'Poppins_700Bold' }}
                      >
                        {material.name}
                      </Text>
                      <Text 
                        className="text-gray-400 text-sm mb-2"
                        style={{ fontFamily: 'Poppins_400Regular' }}
                      >
                        {material.supplier || 'No supplier'} • {material.quantity} {material.unit}
                      </Text>
                      <Text 
                        className="text-white text-sm"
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
                      className="w-9 h-9 rounded-full bg-blue-600 items-center justify-center mr-2"
                      accessibilityLabel="Download receipt"
                    >
                      <Download size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => callSupplier(material.supplierContact || material.supplierPhone)}
                      className="w-9 h-9 rounded-full bg-emerald-600 items-center justify-center mr-2"
                      accessibilityLabel="Call supplier"
                    >
                      <Phone size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setEditItem({ kind: 'material', item: { ...material, stageId: stage.id } })}
                      className="w-9 h-9 rounded-full bg-blue-600 items-center justify-center mr-2"
                      accessibilityLabel="Edit material"
                    >
                      <PenLine size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDeleteMaterial(material.id, material.name)}
                      className="w-9 h-9 rounded-full bg-red-600 items-center justify-center"
                      accessibilityLabel="Delete material"
                      disabled={deleteMaterialMutation.isPending}
                    >
                      {deleteMaterialMutation.isPending ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Trash2 size={16} color="#FFFFFF" strokeWidth={2} />
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Team Tab */}
        {activeTab === 'team' && (
          <View className="pb-32">
            <TouchableOpacity
              onPress={() => setShowTeamModal(true)}
              className="bg-blue-600 rounded-xl p-4 mb-4 flex-row items-center justify-center"
            >
              <Plus size={20} color="#FFFFFF" strokeWidth={2} />
              <Text className="text-white ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Add Team Member
              </Text>
            </TouchableOpacity>
            
            {teamMembers.length === 0 ? (
              <View className="bg-[#1E3A5F] rounded-xl p-6 items-center border border-blue-900">
                <Users size={48} color="#6B7280" strokeWidth={1.5} />
                <Text className="text-gray-400 text-lg mt-4" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  No Team Members Yet
                </Text>
                <Text className="text-gray-500 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Add team members for this stage
                </Text>
              </View>
            ) : (
              teamMembers.map((member: any, index: number) => (
                <View key={member.id || index} className="bg-[#1E3A5F] rounded-xl mb-4 overflow-hidden border border-blue-900 relative">
                  <View className="flex-row p-4">
                    {member.photoUrl ? (
                      <StoredImage uri={member.photoUrl} className="w-20 h-20 rounded-xl bg-gray-700" />
                    ) : (
                      <View className="w-20 h-20 bg-gray-700 rounded-xl items-center justify-center">
                        <Users size={32} color="#6B7280" strokeWidth={2} />
                      </View>
                    )}
                    <View className="flex-1 ml-4 justify-center">
                      <Text 
                        className="text-lg text-white mb-1"
                        style={{ fontFamily: 'Poppins_700Bold' }}
                      >
                        {member.name}
                      </Text>
                      <Text 
                        className="text-white mb-1"
                        style={{ fontFamily: 'Poppins_500Medium' }}
                      >
                        {member.role}
                      </Text>
                      {member.dailyRate && (
                        <Text 
                          className="text-gray-400 text-sm"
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
                      className="w-9 h-9 rounded-full bg-blue-600 items-center justify-center mr-2"
                      accessibilityLabel="Download invoice"
                    >
                      <Download size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => callTeamMember(member.phone)}
                      className="w-9 h-9 rounded-full bg-emerald-600 items-center justify-center mr-2"
                      accessibilityLabel="Call team member"
                    >
                      <Phone size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setEditItem({ kind: 'team', item: { ...member, stageId: stage.id } })}
                      className="w-9 h-9 rounded-full bg-blue-600 items-center justify-center mr-2"
                      accessibilityLabel="Edit team member"
                    >
                      <PenLine size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDeleteTeamMember(member.id, member.name)}
                      className="w-9 h-9 rounded-full bg-red-600 items-center justify-center"
                      accessibilityLabel="Delete team member"
                      disabled={deleteTeamMemberMutation.isPending}
                    >
                      {deleteTeamMemberMutation.isPending ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Trash2 size={16} color="#FFFFFF" strokeWidth={2} />
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Files Tab */}
        {activeTab === 'files' && (
          <View className="pb-32">
            <TouchableOpacity
              onPress={() => setShowFileModal(true)}
              className="bg-blue-600 rounded-xl p-4 mb-4 flex-row items-center justify-center"
            >
              <Plus size={20} color="#FFFFFF" strokeWidth={2} />
              <Text className="text-white ml-2" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Add File/Media
              </Text>
            </TouchableOpacity>
            
            {allFiles.length === 0 ? (
              <View className="bg-[#1E3A5F] rounded-xl p-6 items-center border border-blue-900">
                <FileText size={48} color="#6B7280" strokeWidth={1.5} />
                <Text className="text-gray-400 text-lg mt-4" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  No Files Yet
                </Text>
                <Text className="text-gray-500 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                  Upload files, photos, videos, and documents for this stage
                </Text>
              </View>
            ) : (
              allFiles.map((file: any, index: number) => (
                <View 
                  key={file.id || index}
                  className="bg-[#1E3A5F] rounded-xl p-4 mb-3 flex-row items-center border border-blue-900 relative"
                >
                  <View className="w-12 h-12 bg-blue-600 rounded-xl items-center justify-center">
                    {getFileIcon(file.fileType || 'file')}
                  </View>
                  <View className="flex-1 ml-4">
                    <Text 
                      className="text-white text-base"
                      style={{ fontFamily: 'Poppins_500Medium' }}
                      numberOfLines={1}
                    >
                      {file.name}
                    </Text>
                    <Text 
                      className="text-gray-400 text-sm"
                      style={{ fontFamily: 'Poppins_400Regular' }}
                    >
                      {file.uploadedAt ? new Date(file.uploadedAt).toLocaleDateString() : 'Recent'}
                    </Text>
                  </View>
                  {/* Quick actions - right side */}
                  <View className="flex-row items-center">
                    <TouchableOpacity
                      onPress={() => downloadFile(file.url, file.name)}
                      className="w-9 h-9 rounded-full bg-blue-600 items-center justify-center mr-2"
                      accessibilityLabel="Download file"
                    >
                      <Download size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setEditItem({ kind: 'file', item: { ...file, stageId: stage.id, itemType: file.isMedia ? 'media' : 'document' } })}
                      className="w-9 h-9 rounded-full bg-blue-600 items-center justify-center mr-2"
                      accessibilityLabel="Edit file"
                    >
                      <PenLine size={16} color="#FFFFFF" strokeWidth={2} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDeleteFile(file.id, file.name, file.isMedia)}
                      className="w-9 h-9 rounded-full bg-red-600 items-center justify-center"
                      accessibilityLabel="Delete file"
                      disabled={deleteFileMutation.isPending}
                    >
                      {deleteFileMutation.isPending ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Trash2 size={16} color="#FFFFFF" strokeWidth={2} />
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* Fixed Bottom Section */}
      <View
        className="absolute bottom-0 left-0 right-0 bg-[#0A1628] py-6 border-t border-blue-900"
        style={{ paddingHorizontal: horizontalPad, paddingBottom: Math.max(insets.bottom, 20) }}
      >
        {isComplete ? (
          <View className="bg-green-600 rounded-xl p-5">
            <View className="flex-row items-center justify-center mb-2">
              <CheckCircle size={24} color="#FFFFFF" strokeWidth={2} fill="#FFFFFF" />
              <Text 
                className="text-white text-lg ml-2"
                style={{ fontFamily: 'Poppins_700Bold' }}
              >
                Stage Completed!
              </Text>
            </View>
            <Text 
              className="text-white/90 text-center text-sm"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Congratulations! This stage has been successfully completed.
            </Text>
          </View>
        ) : isWaiting ? (
          <>
            <TouchableOpacity
              onPress={() =>
                router.push(
                  `/contractor/chat?projectId=${projectId}&userId=${project?.homeowner?.id || project?.homeownerId}&name=${encodeURIComponent(project?.homeowner?.fullName || homeownerFirstName)}`,
                )
              }
              className="bg-black rounded-full py-5 px-8"
            >
              <View className="flex-row items-center justify-center">
                <MessageCircle size={18} color="#FFFFFF" strokeWidth={2} />
                <Text className="text-white text-lg text-center ml-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                  Message {homeownerFirstName}
                </Text>
              </View>
            </TouchableOpacity>
            <Text className="text-gray-400 text-xs text-center mt-3" style={{ fontFamily: 'Poppins_400Regular' }}>
              No reply yet? Follow up with the homeowner in chat.
            </Text>
          </>
        ) : isInProgress ? (
          <>
            <TouchableOpacity
              onPress={() => setShowCompleteModal(true)}
              className="bg-green-600 rounded-full py-5 px-8"
            >
              <Text 
                className="text-white text-lg text-center"
                style={{ fontFamily: 'Poppins_700Bold' }}
              >
                Mark as Complete
              </Text>
            </TouchableOpacity>
            <Text 
              className="text-gray-400 text-xs text-center mt-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Confirm that this stage is complete
            </Text>
          </>
        ) : (
          <>
            <TouchableOpacity
              onPress={() => setShowPaymentModal(true)}
              className="bg-blue-600 rounded-full py-5 px-8"
            >
              <Text 
                className="text-white text-lg text-center"
                style={{ fontFamily: 'Poppins_700Bold' }}
              >
                Request Payment
              </Text>
            </TouchableOpacity>
            <Text 
              className="text-gray-400 text-xs text-center mt-3"
              style={{ fontFamily: 'Poppins_400Regular' }}
            >
              Request payment from homeowner for this stage
            </Text>
          </>
        )}
      </View>

      {/* Payment Request Modal */}
      <Modal
        visible={showPaymentModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowPaymentModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-3xl p-8 w-full max-w-md border border-blue-900">
            {!paymentRequested ? (
              <>
                <Text 
                  className="text-3xl text-white mb-4 text-center"
                  style={{ fontFamily: 'Poppins_800ExtraBold' }}
                >
                  Request Payment
                </Text>
                
                <View className="bg-[#0A1628] rounded-xl p-6 mb-6 border border-blue-900">
                  <View className="flex-row justify-between mb-3">
                    <Text 
                      className="text-gray-400"
                      style={{ fontFamily: 'Poppins_400Regular' }}
                    >
                      Stage
                    </Text>
                    <Text 
                      className="text-white"
                      style={{ fontFamily: 'Poppins_500Medium' }}
                    >
                      {name}
                    </Text>
                  </View>
                  
                  <View className="flex-row justify-between">
                    <Text 
                      className="text-gray-400"
                      style={{ fontFamily: 'Poppins_400Regular' }}
                    >
                      Amount
                    </Text>
                    <Text 
                      className="text-2xl text-white"
                      style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                    >
                      ₦{(stage?.estimatedCost || 0).toLocaleString()}
                    </Text>
                  </View>
                </View>

                <View className="bg-[#0A1628] rounded-xl p-4 mb-6 border border-blue-900">
                  <Text 
                    className="text-gray-400 text-sm text-center"
                    style={{ fontFamily: 'Poppins_400Regular' }}
                  >
                    A payment request will be sent to the homeowner for approval.
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={handleRequestPayment}
                  className="bg-blue-600 rounded-full py-5 px-8 mb-3"
                >
                  <Text 
                    className="text-white text-lg text-center"
                    style={{ fontFamily: 'Poppins_700Bold' }}
                  >
                    Send Request
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowPaymentModal(false)}
                  className="py-3"
                >
                  <Text 
                    className="text-gray-400 text-center"
                    style={{ fontFamily: 'Poppins_500Medium' }}
                  >
                    Cancel
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <View className="items-center py-8">
                <CheckCircle size={80} color="#10B981" strokeWidth={2} fill="#10B981" />
                <Text 
                  className="text-2xl text-white mt-6 text-center"
                  style={{ fontFamily: 'Poppins_800ExtraBold' }}
                >
                  Payment Request Sent!
                </Text>
                <Text 
                  className="text-gray-400 mt-2 text-center"
                  style={{ fontFamily: 'Poppins_400Regular' }}
                >
                  The homeowner will be notified to approve the payment.
                </Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Stage Change Request Modal */}
      <Modal
        visible={showStageChangeModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowStageChangeModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-[#1E3A5F] rounded-t-3xl p-6 max-h-[92%] border-t border-blue-900">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-xl text-white" style={{ fontFamily: 'Poppins_700Bold' }}>
                Request Stage Change
              </Text>
              <TouchableOpacity onPress={() => setShowStageChangeModal(false)}>
                <X size={24} color="#FFFFFF" strokeWidth={2} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text className="text-gray-300 text-sm mb-3" style={{ fontFamily: 'Poppins_400Regular' }}>
                Select applicable changes
              </Text>
              <View className="gap-2 mb-4">
                {[
                  { key: 'additional_funding' as const, label: 'Request additional funding' },
                  { key: 'additional_timing' as const, label: 'Request additional timing' },
                  { key: 'change_of_site' as const, label: 'Request change of site' },
                ].map((option) => {
                  const selected = stageChangeForm.requestTypes.includes(option.key);
                  return (
                    <TouchableOpacity
                      key={option.key}
                      onPress={() => toggleStageChangeType(option.key)}
                      className={`rounded-xl px-4 py-3 border ${selected ? 'bg-blue-600 border-blue-500' : 'bg-[#0A1628] border-blue-900'}`}
                    >
                      <Text className={selected ? 'text-white' : 'text-gray-300'} style={{ fontFamily: 'Poppins_500Medium' }}>
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {stageChangeForm.requestTypes.includes('additional_funding') && (
                <View className="mb-4">
                  <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                    Additional amount needed (NGN)
                  </Text>
                  <View className="bg-[#0A1628] border border-blue-900 rounded-xl p-4">
                    <Text className="text-gray-400 text-xs mb-1" style={{ fontFamily: 'Poppins_400Regular' }}>
                      Current stage price: ₦{(stage?.estimatedCost || 0).toLocaleString()}
                    </Text>
                    <TextInput
                      value={stageChangeForm.additionalAmount}
                      onChangeText={(text) => setStageChangeForm((prev) => ({ ...prev, additionalAmount: text }))}
                      placeholder="e.g. 5000"
                      placeholderTextColor="#6B7280"
                      keyboardType="decimal-pad"
                      className="text-white text-lg mt-1"
                      style={{ fontFamily: 'JetBrainsMono_500Medium' }}
                    />
                  </View>
                </View>
              )}

              {stageChangeForm.requestTypes.includes('additional_timing') && (
                <View className="mb-4">
                  <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                    Additional days needed
                  </Text>
                  <TextInput
                    value={stageChangeForm.additionalDurationDays}
                    onChangeText={(text) => setStageChangeForm((prev) => ({ ...prev, additionalDurationDays: text }))}
                    placeholder="e.g. 3"
                    placeholderTextColor="#6B7280"
                    keyboardType="number-pad"
                    className="bg-[#0A1628] rounded-xl p-4 text-white border border-blue-900"
                    style={{ fontFamily: 'Poppins_400Regular' }}
                  />
                </View>
              )}

              {stageChangeForm.requestTypes.includes('change_of_site') && (
                <View className="mb-4">
                  <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                    Site/workshop change details
                  </Text>
                  <TextInput
                    value={stageChangeForm.siteChangeDetails}
                    onChangeText={(text) => setStageChangeForm((prev) => ({ ...prev, siteChangeDetails: text }))}
                    placeholder="Explain where work will continue and why..."
                    placeholderTextColor="#6B7280"
                    multiline
                    numberOfLines={3}
                    className="bg-[#0A1628] rounded-xl p-4 text-white border border-blue-900"
                    style={{ fontFamily: 'Poppins_400Regular' }}
                  />
                </View>
              )}

              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Reason for this change *
              </Text>
              <TextInput
                value={stageChangeForm.reason}
                onChangeText={(text) => setStageChangeForm((prev) => ({ ...prev, reason: text }))}
                placeholder="Describe the unforeseen issue and why this request is necessary"
                placeholderTextColor="#6B7280"
                multiline
                numberOfLines={4}
                className="bg-[#0A1628] rounded-xl p-4 text-white border border-blue-900 mb-4"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Submit evidences to justify this change *
              </Text>
              <TouchableOpacity
                onPress={() => pickStageChangeEvidence('documentEvidence')}
                className="bg-[#0A1628] rounded-xl p-4 mb-3 border border-blue-900"
              >
                <Text className="text-white" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Upload Photos / PDFs
                </Text>
              </TouchableOpacity>
              {stageChangeForm.documentEvidence.map((file, index) => (
                <View key={`${file.uri}-${index}`} className="flex-row items-center justify-between bg-[#0F243F] rounded-lg px-3 py-2 mb-2">
                  <Text className="text-gray-200 text-xs flex-1 mr-2" numberOfLines={1} style={{ fontFamily: 'Poppins_400Regular' }}>
                    {file.name}
                  </Text>
                  <TouchableOpacity onPress={() => removeStageChangeEvidence('documentEvidence', index)}>
                    <X size={14} color="#F87171" strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              ))}

              <TouchableOpacity
                onPress={() => pickStageChangeEvidence('mediaEvidence')}
                className="bg-[#0A1628] rounded-xl p-4 mb-3 border border-blue-900"
              >
                <Text className="text-white" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Upload Videos / Audio
                </Text>
              </TouchableOpacity>
              {stageChangeForm.mediaEvidence.map((file, index) => (
                <View key={`${file.uri}-${index}`} className="flex-row items-center justify-between bg-[#0F243F] rounded-lg px-3 py-2 mb-2">
                  <Text className="text-gray-200 text-xs flex-1 mr-2" numberOfLines={1} style={{ fontFamily: 'Poppins_400Regular' }}>
                    {file.name}
                  </Text>
                  <TouchableOpacity onPress={() => removeStageChangeEvidence('mediaEvidence', index)}>
                    <X size={14} color="#F87171" strokeWidth={2} />
                  </TouchableOpacity>
                </View>
              ))}

              <TouchableOpacity
                onPress={() => submitStageChangeMutation.mutate()}
                disabled={submitStageChangeMutation.isPending}
                className="bg-blue-600 rounded-full py-4 mt-4 mb-2"
              >
                {submitStageChangeMutation.isPending ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_700Bold' }}>
                    Submit to BMH
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Add Team Member Modal */}
      <Modal
        visible={showTeamModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowTeamModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-[#1E3A5F] rounded-t-3xl p-6 max-h-[90%] border-t border-blue-900">
            <View className="flex-row items-center justify-between mb-6">
              <Text className="text-2xl text-white" style={{ fontFamily: 'Poppins_700Bold' }}>
                Add Team Member
              </Text>
              <TouchableOpacity onPress={() => setShowTeamModal(false)}>
                <X size={24} color="#FFFFFF" strokeWidth={2} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Photo Upload */}
              <TouchableOpacity
                onPress={() => pickImage('photo')}
                className="bg-[#0A1628] rounded-xl p-6 mb-4 items-center border border-blue-900"
              >
                {teamForm.photoUri ? (
                  <StoredImage uri={teamForm.photoUri} className="w-24 h-24 rounded-xl" />
                ) : (
                  <>
                    <Camera size={32} color="#6B7280" strokeWidth={2} />
                    <Text className="text-gray-400 mt-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                      Add Photo
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Name */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Name *
              </Text>
              <TextInput
                value={teamForm.name}
                onChangeText={(text) => setTeamForm(prev => ({ ...prev, name: text }))}
                placeholder="Enter team member name"
                placeholderTextColor="#6B7280"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Role */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Role *
              </Text>
              <TextInput
                value={teamForm.role}
                onChangeText={(text) => setTeamForm(prev => ({ ...prev, role: text }))}
                placeholder="e.g., Foreman, Mason, Electrician"
                placeholderTextColor="#6B7280"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Phone */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Phone
              </Text>
              <TextInput
                value={teamForm.phone}
                onChangeText={(text) => setTeamForm(prev => ({ ...prev, phone: text }))}
                placeholder="Enter phone number"
                placeholderTextColor="#6B7280"
                keyboardType="phone-pad"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Email */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Email
              </Text>
              <TextInput
                value={teamForm.email}
                onChangeText={(text) => setTeamForm(prev => ({ ...prev, email: text }))}
                placeholder="Enter email address"
                placeholderTextColor="#6B7280"
                keyboardType="email-address"
                autoCapitalize="none"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Daily Rate */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Daily Rate
              </Text>
              <TextInput
                value={teamForm.dailyRate}
                onChangeText={(text) => setTeamForm(prev => ({ ...prev, dailyRate: text }))}
                placeholder="Enter daily rate"
                placeholderTextColor="#6B7280"
                keyboardType="decimal-pad"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Rate Type */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Rate Type
              </Text>
              <View className="flex-row mb-4">
                {(['daily', 'hourly', 'fixed'] as const).map((type) => (
                  <TouchableOpacity
                    key={type}
                    onPress={() => setTeamForm(prev => ({ ...prev, rateType: type }))}
                    className={`flex-1 py-3 rounded-xl mr-2 border ${
                      teamForm.rateType === type
                        ? 'bg-blue-600 border-blue-600'
                        : 'bg-[#0A1628] border-blue-900'
                    }`}
                  >
                    <Text
                      className={`text-center capitalize ${
                        teamForm.rateType === type ? 'text-white' : 'text-gray-400'
                      }`}
                      style={{ fontFamily: 'Poppins_500Medium' }}
                    >
                      {type}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Invoice Upload */}
              <TouchableOpacity
                onPress={() => pickImage('invoice')}
                className="bg-[#0A1628] rounded-xl p-4 mb-4 flex-row items-center border border-blue-900"
              >
                <FileText size={20} color="#6B7280" strokeWidth={2} />
                <View className="flex-1 ml-2">
                  <Text className="text-gray-400" style={{ fontFamily: 'Poppins_400Regular' }}>
                    {teamForm.invoiceUri ? (teamForm.invoiceName || 'Invoice uploaded') : 'Upload Invoice/Receipt'}
                  </Text>
                </View>
                {teamForm.invoiceUri && (
                  <View className="flex-row items-center">
                    <CheckCircle size={20} color="#10B981" strokeWidth={2} />
                    <TouchableOpacity
                      onPress={() => setTeamForm(prev => ({ ...prev, invoiceUri: null, invoiceFile: null, invoiceName: '' }))}
                      className="ml-2"
                    >
                      <X size={16} color="#EF4444" strokeWidth={2} />
                    </TouchableOpacity>
                  </View>
                )}
              </TouchableOpacity>

              {/* Notes */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Notes
              </Text>
              <TextInput
                value={teamForm.notes}
                onChangeText={(text) => setTeamForm(prev => ({ ...prev, notes: text }))}
                placeholder="Additional notes..."
                placeholderTextColor="#6B7280"
                multiline
                numberOfLines={3}
                className="bg-[#0A1628] rounded-xl p-4 mb-6 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Submit Button */}
              <TouchableOpacity
                onPress={handleAddTeamMember}
                disabled={addTeamMemberMutation.isPending}
                className="bg-blue-600 rounded-full py-4 mb-4"
              >
                {addTeamMemberMutation.isPending ? (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>Uploading...</Text>
                ) : (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Add Team Member
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setShowTeamModal(false)}
                className="py-3"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Add Material Modal */}
      <Modal
        visible={showMaterialModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowMaterialModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-[#1E3A5F] rounded-t-3xl p-6 max-h-[90%] border-t border-blue-900">
            <View className="flex-row items-center justify-between mb-6">
              <Text className="text-2xl text-white" style={{ fontFamily: 'Poppins_700Bold' }}>
                Add Material
              </Text>
              <TouchableOpacity onPress={() => {
                setMaterialFieldErrors(emptyMaterialErrors());
                setMaterialSubmitError('');
                setShowMaterialModal(false);
              }}>
                <X size={24} color="#FFFFFF" strokeWidth={2} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {materialSubmitError ? (
                <Text className="text-red-400 mb-4" style={{ fontFamily: 'Poppins_500Medium', lineHeight: 20 }}>
                  {materialSubmitError}
                </Text>
              ) : null}
              <TouchableOpacity
                onPress={() => {
                  setMaterialFieldErrors((prev) => ({ ...prev, photo: false }));
                  pickImage('photo');
                }}
                className={`bg-[#0A1628] rounded-xl p-6 mb-4 items-center border ${materialFieldErrors.photo ? 'border-red-500' : 'border-blue-900'}`}
              >
                {materialForm.photoUri ? (
                  <View className="items-center">
                    <StoredImage uri={materialForm.photoUri} className="w-24 h-24 rounded-xl mb-2" />
                    {materialForm.photoName && (
                      <Text className="text-gray-400 text-xs" style={{ fontFamily: 'Poppins_400Regular' }} numberOfLines={1}>
                        {materialForm.photoName}
                      </Text>
                    )}
                    <TouchableOpacity
                      onPress={() => setMaterialForm(prev => ({ ...prev, photoUri: null, photoFile: null, photoName: '' }))}
                      className="mt-2"
                    >
                      <Text className="text-red-400 text-xs" style={{ fontFamily: 'Poppins_500Medium' }}>
                        Remove
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <Camera size={32} color={materialFieldErrors.photo ? '#F87171' : '#6B7280'} strokeWidth={2} />
                    <Text className={`mt-2 ${materialFieldErrors.photo ? 'text-red-400' : 'text-gray-400'}`} style={{ fontFamily: 'Poppins_500Medium' }}>
                      Add Material Photo *
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Name */}
              <Text className={`mb-2 ${materialFieldErrors.name ? 'text-red-400' : 'text-gray-400'}`} style={{ fontFamily: 'Poppins_500Medium' }}>
                Material Name *
              </Text>
              <TextInput
                value={materialForm.name}
                onChangeText={(text) => {
                  setMaterialFieldErrors((prev) => ({ ...prev, name: false }));
                  setMaterialForm(prev => ({ ...prev, name: text }));
                }}
                placeholder="Enter material name"
                placeholderTextColor="#6B7280"
                className={`bg-[#0A1628] rounded-xl p-4 mb-4 text-white border ${materialFieldErrors.name ? 'border-red-500' : 'border-blue-900'}`}
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Brand */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Brand
              </Text>
              <TextInput
                value={materialForm.brand}
                onChangeText={(text) => setMaterialForm(prev => ({ ...prev, brand: text }))}
                placeholder="Enter brand name"
                placeholderTextColor="#6B7280"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Quantity and Unit */}
              <Text className={`mb-2 ${materialFieldErrors.quantity ? 'text-red-400' : 'text-gray-400'}`} style={{ fontFamily: 'Poppins_500Medium' }}>
                Quantity *
              </Text>
              <TextInput
                value={materialForm.quantity}
                onChangeText={(text) => {
                  setMaterialFieldErrors((prev) => ({ ...prev, quantity: false }));
                  setMaterialForm(prev => ({ ...prev, quantity: text }));
                }}
                placeholder="0"
                placeholderTextColor="#6B7280"
                keyboardType="decimal-pad"
                className={`bg-[#0A1628] rounded-xl p-4 mb-4 text-white border ${materialFieldErrors.quantity ? 'border-red-500' : 'border-blue-900'}`}
                style={{ fontFamily: 'Poppins_400Regular' }}
              />
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Unit
              </Text>
              <View className="flex-row flex-wrap mb-4" style={{ gap: 6 }}>
                {MATERIAL_UNITS.map((unit) => (
                  <TouchableOpacity
                    key={unit}
                    onPress={() => setMaterialForm(prev => ({ ...prev, unit }))}
                    className={`px-2.5 py-1.5 rounded-full border ${
                      materialForm.unit === unit
                        ? 'bg-blue-600 border-blue-600'
                        : 'bg-[#0A1628] border-blue-900'
                    }`}
                  >
                    <Text
                      numberOfLines={1}
                      className={materialForm.unit === unit ? 'text-white' : 'text-gray-400'}
                      style={{ fontFamily: 'Poppins_500Medium', fontSize: unitLabelSize }}
                    >
                      {unit}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Unit Price */}
              <Text className={`mb-2 ${materialFieldErrors.unitPrice ? 'text-red-400' : 'text-gray-400'}`} style={{ fontFamily: 'Poppins_500Medium' }}>
                Unit Price *
              </Text>
              <TextInput
                value={materialForm.unitPrice}
                onChangeText={(text) => {
                  setMaterialFieldErrors((prev) => ({ ...prev, unitPrice: false }));
                  setMaterialForm(prev => ({ ...prev, unitPrice: text }));
                }}
                placeholder="Enter price per unit"
                placeholderTextColor="#6B7280"
                keyboardType="decimal-pad"
                className={`bg-[#0A1628] rounded-xl p-4 mb-4 text-white border ${materialFieldErrors.unitPrice ? 'border-red-500' : 'border-blue-900'}`}
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Supplier */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Supplier
              </Text>
              <TextInput
                value={materialForm.supplier}
                onChangeText={(text) => setMaterialForm(prev => ({ ...prev, supplier: text }))}
                placeholder="Enter supplier name"
                placeholderTextColor="#6B7280"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Supplier Contact */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Supplier Contact
              </Text>
              <TextInput
                value={materialForm.supplierContact}
                onChangeText={(text) => setMaterialForm(prev => ({ ...prev, supplierContact: text }))}
                placeholder="Enter supplier contact"
                placeholderTextColor="#6B7280"
                className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Receipt Upload */}
              <TouchableOpacity
                onPress={() => {
                  setMaterialFieldErrors((prev) => ({ ...prev, receipt: false }));
                  pickImage('receipt');
                }}
                className={`bg-[#0A1628] rounded-xl p-4 mb-4 flex-row items-center border ${materialFieldErrors.receipt ? 'border-red-500' : 'border-blue-900'}`}
              >
                <FileText size={20} color={materialFieldErrors.receipt ? '#F87171' : '#6B7280'} strokeWidth={2} />
                <View className="flex-1 ml-2">
                  <Text className={materialFieldErrors.receipt ? 'text-red-400' : 'text-gray-400'} style={{ fontFamily: 'Poppins_400Regular' }}>
                    {materialForm.receiptUri ? (materialForm.receiptName || 'Receipt uploaded') : 'Upload Receipt *'}
                  </Text>
                </View>
                {materialForm.receiptUri && (
                  <View className="flex-row items-center">
                    <CheckCircle size={20} color="#10B981" strokeWidth={2} />
                    <TouchableOpacity
                      onPress={() => setMaterialForm(prev => ({ ...prev, receiptUri: null, receiptFile: null, receiptName: '' }))}
                      className="ml-2"
                    >
                      <X size={16} color="#EF4444" strokeWidth={2} />
                    </TouchableOpacity>
                  </View>
                )}
              </TouchableOpacity>

              {/* Notes */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Notes
              </Text>
              <TextInput
                value={materialForm.notes}
                onChangeText={(text) => setMaterialForm(prev => ({ ...prev, notes: text }))}
                placeholder="Additional notes..."
                placeholderTextColor="#6B7280"
                multiline
                numberOfLines={3}
                className="bg-[#0A1628] rounded-xl p-4 mb-6 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Submit Button */}
              <TouchableOpacity
                onPress={handleAddMaterial}
                disabled={addMaterialMutation.isPending}
                className="bg-blue-600 rounded-full py-4 mb-4"
              >
                {addMaterialMutation.isPending ? (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>Uploading...</Text>
                ) : (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Add Material
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setMaterialFieldErrors(emptyMaterialErrors());
                  setMaterialSubmitError('');
                  setShowMaterialModal(false);
                }}
                className="py-3"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Add File/Media Modal */}
      <Modal
        visible={showFileModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowFileModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-[#1E3A5F] rounded-t-3xl p-6 max-h-[90%] border-t border-blue-900">
            <View className="flex-row items-center justify-between mb-6">
              <Text className="text-2xl text-white" style={{ fontFamily: 'Poppins_700Bold' }}>
                Add File/Media
              </Text>
              <TouchableOpacity onPress={() => setShowFileModal(false)}>
                <X size={24} color="#FFFFFF" strokeWidth={2} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* File Type */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                File Type
              </Text>
              <View className="flex-row mb-4 gap-2">
                <TouchableOpacity
                  onPress={() => setFileForm(prev => ({ ...prev, type: 'photo' }))}
                  className={`flex-1 py-3 rounded-xl border ${
                    fileForm.type === 'photo'
                      ? 'bg-blue-600 border-blue-600'
                      : 'bg-[#0A1628] border-blue-900'
                  }`}
                >
                  <Text
                    className={`text-center ${fileForm.type === 'photo' ? 'text-white' : 'text-gray-400'}`}
                    style={{ fontFamily: 'Poppins_500Medium' }}
                  >
                    Photo
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setFileForm(prev => ({ ...prev, type: 'video' }))}
                  className={`flex-1 py-3 rounded-xl border ${
                    fileForm.type === 'video'
                      ? 'bg-blue-600 border-blue-600'
                      : 'bg-[#0A1628] border-blue-900'
                  }`}
                >
                  <Text
                    className={`text-center ${fileForm.type === 'video' ? 'text-white' : 'text-gray-400'}`}
                    style={{ fontFamily: 'Poppins_500Medium' }}
                  >
                    Video
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setFileForm(prev => ({ ...prev, type: 'document' }))}
                  className={`flex-1 py-3 rounded-xl border ${
                    fileForm.type === 'document'
                      ? 'bg-blue-600 border-blue-600'
                      : 'bg-[#0A1628] border-blue-900'
                  }`}
                >
                  <Text
                    className={`text-center ${fileForm.type === 'document' ? 'text-white' : 'text-gray-400'}`}
                    style={{ fontFamily: 'Poppins_500Medium' }}
                  >
                    PDF
                  </Text>
                </TouchableOpacity>
              </View>

              {/* File Upload */}
              {fileForm.type === 'photo' && !fileForm.fileUri ? (
                <View className="mb-4">
                  <TouchableOpacity onPress={takePhotoNow} className="bg-blue-600 rounded-full py-4 mb-3">
                    <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                      Take photo now
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={chooseFromGallery}
                    className="rounded-full py-4 border border-blue-400"
                  >
                    <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                      Choose from gallery
                    </Text>
                  </TouchableOpacity>
                  <Text className="text-gray-400 text-xs text-center mt-2" style={{ fontFamily: 'Poppins_400Regular' }}>
                    Photos taken now are checked against the site location.
                  </Text>
                </View>
              ) : null}
              {fileForm.type === 'photo' && !fileForm.fileUri ? null : (
              <TouchableOpacity
                onPress={() => pickImage('file')}
                className="bg-[#0A1628] rounded-xl p-6 mb-4 items-center border border-blue-900"
              >
                {fileForm.fileUri ? (
                  <View className="items-center">
                    {fileForm.type === 'photo' ? (
                      <StoredImage uri={fileForm.fileUri} className="w-24 h-24 rounded-xl mb-2" />
                    ) : fileForm.type === 'video' ? (
                      <View className="w-24 h-24 rounded-xl mb-2 bg-blue-600 items-center justify-center">
                        <Video size={32} color="#FFFFFF" strokeWidth={2} />
                      </View>
                    ) : (
                      <View className="w-24 h-24 rounded-xl mb-2 bg-red-600 items-center justify-center">
                        <FileText size={32} color="#FFFFFF" strokeWidth={2} />
                      </View>
                    )}
                    {fileForm.fileName && (
                      <Text className="text-gray-400 text-xs" style={{ fontFamily: 'Poppins_400Regular' }} numberOfLines={1}>
                        {fileForm.fileName}
                      </Text>
                    )}
                    <TouchableOpacity
                      onPress={() => {
                        locationRequestRef.current = null;
                        setFileForm(prev => ({
                          ...prev,
                          fileUri: null,
                          fileFile: null,
                          fileName: '',
                          fileMimeType: '',
                          captureMethod: null,
                          capturedAt: null,
                        }));
                      }}
                      className="mt-2"
                    >
                      <Text className="text-red-400 text-xs" style={{ fontFamily: 'Poppins_500Medium' }}>
                        Remove
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <Upload size={32} color="#6B7280" strokeWidth={2} />
                    <Text className="text-gray-400 mt-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                      Select {fileForm.type === 'document' ? 'PDF' : fileForm.type}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
              )}

              {/* Caption */}
              <Text className="text-gray-400 mb-2" style={{ fontFamily: 'Poppins_500Medium' }}>
                Caption/Description
              </Text>
              <TextInput
                value={fileForm.caption}
                onChangeText={(text) => setFileForm(prev => ({ ...prev, caption: text }))}
                placeholder="Enter caption or description"
                placeholderTextColor="#6B7280"
                multiline
                numberOfLines={3}
                className="bg-[#0A1628] rounded-xl p-4 mb-6 text-white border border-blue-900"
                style={{ fontFamily: 'Poppins_400Regular' }}
              />

              {/* Submit Button */}
              <TouchableOpacity
                onPress={handleAddFile}
                disabled={addMediaMutation.isPending}
                className="bg-blue-600 rounded-full py-4 mb-4"
              >
                {addMediaMutation.isPending ? (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>Uploading...</Text>
                ) : (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Upload File
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setShowFileModal(false)}
                className="py-3"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Rename File Modal */}
      <Modal
        visible={showRenameModal}
        animationType="fade"
        transparent={true}
        onRequestClose={clearRename}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-md border border-blue-900">
            <Text className="text-xl text-white mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>
              Rename File
            </Text>
            
            <Text className="text-gray-400 mb-4" style={{ fontFamily: 'Poppins_400Regular' }}>
              Enter a name for this file:
            </Text>
            
            <TextInput
              value={renameValue}
              onChangeText={setRenameValue}
              placeholder="File name"
              placeholderTextColor="#6B7280"
              className="bg-[#0A1628] rounded-xl p-4 mb-4 text-white border border-blue-900"
              style={{ fontFamily: 'Poppins_400Regular' }}
              autoFocus
            />
            
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={clearRename}
                className="flex-1 bg-[#0A1628] rounded-xl py-3 border border-blue-900"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                onPress={() => {
                  if (pendingFileData && renameType) {
                    const finalName = renameValue.trim() || pendingFileData.fileName;
                    
                    if (renameType === 'photo') {
                      setTeamForm(prev => ({ 
                        ...prev, 
                        photoUri: pendingFileData.uri, 
                        photoFile: pendingFileData.file || null,
                        photoName: finalName 
                      }));
                    } else if (renameType === 'invoice') {
                      setTeamForm(prev => ({ 
                        ...prev, 
                        invoiceUri: pendingFileData.uri, 
                        invoiceFile: pendingFileData.file || null,
                        invoiceName: finalName 
                      }));
                    } else if (renameType === 'receipt') {
                      setMaterialForm(prev => ({ 
                        ...prev, 
                        receiptUri: pendingFileData.uri, 
                        receiptFile: pendingFileData.file || null,
                        receiptName: finalName 
                      }));
                    } else if (renameType === 'file') {
                      setFileForm(prev => ({ 
                        ...prev, 
                        fileUri: pendingFileData.uri, 
                        fileFile: pendingFileData.file || null,
                        fileName: finalName,
                        fileMimeType: pendingFileData.mimeType || '',
                        captureMethod: pendingFileData.captureMethod ?? null,
                        capturedAt: pendingFileData.capturedAt ?? null,
                      }));
                    }
                  }
                  
                  setShowRenameModal(false);
                  setPendingFileData(null);
                  setRenameType(null);
                  setRenameValue('');
                }}
                className="flex-1 bg-blue-600 rounded-xl py-3"
              >
                <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                  OK
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Material Confirmation Modal */}
      <Modal
        visible={showDeleteModal}
        animationType="fade"
        transparent={true}
        onRequestClose={cancelDeleteMaterial}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-md border border-blue-900">
            <View className="items-center mb-6">
              <View className="w-16 h-16 rounded-full bg-red-600/20 items-center justify-center mb-4">
                <Trash2 size={32} color="#EF4444" strokeWidth={2} />
              </View>
              <Text className="text-2xl text-white mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                Delete Material
              </Text>
              <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                Are you sure you want to delete &quot;{materialToDelete?.name}&quot;?
              </Text>
              <Text className="text-red-400 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                This action cannot be undone.
              </Text>
            </View>
            
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={cancelDeleteMaterial}
                className="flex-1 bg-[#0A1628] rounded-xl py-3 border border-blue-900"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                onPress={confirmDeleteMaterial}
                disabled={deleteMaterialMutation.isPending}
                className="flex-1 bg-red-600 rounded-xl py-3"
              >
                {deleteMaterialMutation.isPending ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Delete
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Team Member Confirmation Modal */}
      <Modal
        visible={showDeleteTeamModal}
        animationType="fade"
        transparent={true}
        onRequestClose={cancelDeleteTeamMember}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-md border border-blue-900">
            <View className="items-center mb-6">
              <View className="w-16 h-16 rounded-full bg-red-600/20 items-center justify-center mb-4">
                <Trash2 size={32} color="#EF4444" strokeWidth={2} />
              </View>
              <Text className="text-2xl text-white mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                Delete Team Member
              </Text>
              <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                Are you sure you want to delete &quot;{teamMemberToDelete?.name}&quot;?
              </Text>
              <Text className="text-red-400 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                This action cannot be undone.
              </Text>
            </View>
            
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={cancelDeleteTeamMember}
                className="flex-1 bg-[#0A1628] rounded-xl py-3 border border-blue-900"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                onPress={confirmDeleteTeamMember}
                disabled={deleteTeamMemberMutation.isPending}
                className="flex-1 bg-red-600 rounded-xl py-3"
              >
                {deleteTeamMemberMutation.isPending ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Delete
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete File Confirmation Modal */}
      <Modal
        visible={showDeleteFileModal}
        animationType="fade"
        transparent={true}
        onRequestClose={cancelDeleteFile}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-md border border-blue-900">
            <View className="items-center mb-6">
              <View className="w-16 h-16 rounded-full bg-red-600/20 items-center justify-center mb-4">
                <Trash2 size={32} color="#EF4444" strokeWidth={2} />
              </View>
              <Text className="text-2xl text-white mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                Delete File
              </Text>
              <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_400Regular' }}>
                Are you sure you want to delete &quot;{fileToDelete?.name}&quot;?
              </Text>
              <Text className="text-red-400 text-sm mt-2 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                This action cannot be undone.
              </Text>
            </View>
            
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={cancelDeleteFile}
                className="flex-1 bg-[#0A1628] rounded-xl py-3 border border-blue-900"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                onPress={confirmDeleteFile}
                disabled={deleteFileMutation.isPending}
                className="flex-1 bg-red-600 rounded-xl py-3"
              >
                {deleteFileMutation.isPending ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Delete
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Mark as Complete Confirmation Modal */}
      <Modal
        visible={showCompleteModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => {
          setShowCompleteModal(false);
          setConfirmations({ stageComplete: false });
        }}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-md border border-blue-900 max-h-[90%]">
            <Text className="text-2xl text-white mb-4" style={{ fontFamily: 'Poppins_700Bold' }}>
              Confirm Stage Completion
            </Text>
            
            <Text className="text-gray-400 mb-6" style={{ fontFamily: 'Poppins_400Regular' }}>
              Please confirm the following before marking this stage as complete:
            </Text>

            <ScrollView showsVerticalScrollIndicator={false} className="max-h-96">
              <TouchableOpacity
                onPress={() => setConfirmations(prev => ({ ...prev, stageComplete: !prev.stageComplete }))}
                className="flex-row items-start p-4 bg-[#0A1628] rounded-xl border border-blue-900 mb-3"
              >
                <View className={`w-6 h-6 rounded border-2 mr-3 mt-0.5 items-center justify-center ${
                  confirmations.stageComplete ? 'bg-green-600 border-green-600' : 'border-gray-400'
                }`}>
                  {confirmations.stageComplete && (
                    <Check size={16} color="#FFFFFF" strokeWidth={3} />
                  )}
                </View>
                <View className="flex-1">
                  <Text className="text-white text-base mb-1" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Stage is Truly Complete
                  </Text>
                  <Text className="text-gray-400 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                    I confirm that this stage of the building process has been fully completed according to specifications.
                  </Text>
                </View>
              </TouchableOpacity>

            </ScrollView>

            {/* Action Buttons */}
            <View className="flex-row gap-3 mt-4">
              <TouchableOpacity
                onPress={() => {
                  setShowCompleteModal(false);
                  setConfirmations({ stageComplete: false });
                }}
                className="flex-1 bg-[#0A1628] rounded-xl py-3 border border-blue-900"
              >
                <Text className="text-gray-400 text-center" style={{ fontFamily: 'Poppins_500Medium' }}>
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  if (!confirmations.stageComplete) {
                    Alert.alert('Required', 'Please confirm this stage is complete');
                    return;
                  }
                  
                  try {
                    await projectService.submitStageForApproval(projectId as string, stageId as string);
                    setShowCompleteModal(false);
                    setConfirmations({ stageComplete: false });
                    refetchProject();
                    Alert.alert(
                      'Sent for homeowner approval',
                      `Project will be completed once ${homeownerFirstName} approves the evidence you have submitted.`,
                    );
                  } catch (error: any) {
                    // Extract the error message and show it clearly
                    const errorMessage = error?.message || 'Failed to complete stage';
                    if (errorMessage.includes('Missing required documentation')) {
                      // Parse error message to extract missing requirements
                      const errorText = errorMessage.replace('Cannot complete stage. Missing required documentation: ', '');
                      const missingItems = errorText.split(';').map((item: string) => item.trim());
                      setMissingRequirements(missingItems);
                      setShowDocsRequiredModal(true);
                    } else {
                      Alert.alert('Error', errorMessage);
                    }
                  }
                }}
                disabled={!confirmations.stageComplete}
                className={`flex-1 bg-green-600 rounded-xl py-3 ${
                  !confirmations.stageComplete ? 'opacity-50' : ''
                }`}
              >
                  <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                    Confirm & Complete
                  </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* File Too Large Modal */}
      <Modal
        visible={showFileTooLargeModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowFileTooLargeModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-md border border-red-500/40">
            <Text className="text-2xl text-white mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
              File Too Large
            </Text>
            <Text className="text-gray-300 text-sm leading-6" style={{ fontFamily: 'Poppins_400Regular' }}>
              The file you selected is too large to upload. Please choose a smaller file and try again.
            </Text>
            <Text className="text-gray-400 text-xs mt-3" style={{ fontFamily: 'Poppins_400Regular' }}>
              Tip: compress videos or export documents with a smaller size.
            </Text>
            <TouchableOpacity
              onPress={() => setShowFileTooLargeModal(false)}
              className="mt-6 bg-blue-600 rounded-xl py-3"
            >
              <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Okay
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Documentation Requirements Modal */}
      <Modal
        visible={showDocsRequiredModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowDocsRequiredModal(false)}
      >
        <View className="flex-1 bg-black/50 justify-center items-center px-6">
          <View className="bg-[#1E3A5F] rounded-2xl p-6 w-full max-w-md border border-blue-900 max-h-[90%]">
            <View className="items-center mb-4">
              <View className="w-16 h-16 rounded-full bg-yellow-600/20 items-center justify-center mb-4">
                <FileText size={32} color="#F59E0B" strokeWidth={2} />
              </View>
              <Text className="text-2xl text-white mb-2" style={{ fontFamily: 'Poppins_700Bold' }}>
                Missing Documentation
              </Text>
              <Text className="text-gray-400 text-center text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                Please add the required documentation before marking this stage as complete.
              </Text>
            </View>

            <View className="bg-[#0A1628] rounded-xl p-4 mb-6 border border-blue-900">
              <Text className="text-white text-lg mb-3" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                What You Need to Do:
              </Text>
              
              <ScrollView showsVerticalScrollIndicator={false}>
                <View className="space-y-3">
                  {missingRequirements.some(req => req.includes('photo') && req.includes('process')) && (
                    <View className="flex-row items-start">
                      <View className="w-2 h-2 rounded-full bg-blue-600 mt-2 mr-3" />
                      <Text className="text-gray-300 flex-1 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                        Upload at least one <Text className="text-blue-400" style={{ fontFamily: 'Poppins_600SemiBold' }}>photo</Text> in the Files/Media section (click &quot;Add File/Media&quot; → select &quot;Photo&quot;)
                      </Text>
                    </View>
                  )}
                  
                  {missingRequirements.some(req => req.includes('video')) && (
                    <View className="flex-row items-start">
                      <View className="w-2 h-2 rounded-full bg-blue-600 mt-2 mr-3" />
                      <Text className="text-gray-300 flex-1 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                        Upload at least one <Text className="text-blue-400" style={{ fontFamily: 'Poppins_600SemiBold' }}>video</Text> in the Files/Media section (click &quot;Add File/Media&quot; → select &quot;Video&quot;)
                      </Text>
                    </View>
                  )}
                  
                  {missingRequirements.some(req => req.toLowerCase().includes('team')) && (
                    <View className="flex-row items-start">
                      <View className="w-2 h-2 rounded-full bg-blue-600 mt-2 mr-3" />
                      <Text className="text-gray-300 flex-1 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                        Ensure team members have <Text className="text-blue-400" style={{ fontFamily: 'Poppins_600SemiBold' }}>photos and invoices</Text>
                      </Text>
                    </View>
                  )}
                  
                  {missingRequirements.some(req => req.toLowerCase().includes('material')) && (
                    <View className="flex-row items-start">
                      <View className="w-2 h-2 rounded-full bg-blue-600 mt-2 mr-3" />
                      <Text className="text-gray-300 flex-1 text-sm" style={{ fontFamily: 'Poppins_400Regular' }}>
                        Ensure materials have <Text className="text-blue-400" style={{ fontFamily: 'Poppins_600SemiBold' }}>receipts and photos</Text>
                      </Text>
                    </View>
                  )}
                </View>
              </ScrollView>
            </View>

            <Text className="text-gray-400 text-center text-sm mb-6" style={{ fontFamily: 'Poppins_400Regular' }}>
              Once all documentation is added, try &quot;Mark as Complete&quot; again. The system will verify everything is in place before allowing completion.
            </Text>

            <TouchableOpacity
              onPress={() => {
                setShowDocsRequiredModal(false);
                setMissingRequirements([]);
              }}
              className="bg-blue-600 rounded-xl py-3"
            >
              <Text className="text-white text-center" style={{ fontFamily: 'Poppins_600SemiBold' }}>
                Got It, I&apos;ll Add the Documentation
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      {editItem ? (
        <StageItemModal
          visible
          kind={editItem.kind}
          projectId={String(projectId || '')}
          stages={[{ id: String(stageId), name: String(name || stage?.name || 'Stage'), status: stage?.status, order: stage?.order }]}
          initialStageId={String(stageId)}
          editing={editItem.item}
          onClose={() => setEditItem(null)}
          onSaved={() => {
            setEditItem(null);
            queryClient.invalidateQueries({ queryKey: ['gc-projects', projectId] });
            refetchProject();
          }}
        />
      ) : null}
    </View>
  );
}

