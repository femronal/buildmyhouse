import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { StagePicker } from '@buildmyhouse/shared-ui/src/job-chat/chat-chrome';
import { stageDocumentationService } from '@/services/stageDocumentationService';
import { uploadFile } from '@/utils/fileUpload';
import { friendlyUploadError, IMAGE_ACCEPT, VIDEO_ACCEPT } from '@/lib/upload-rules';
import { StoredImage } from '@/components/StoredImage';

const MATERIAL_UNITS = ['bags', 'kg', 'pieces', 'liters', 'meters', 'tonnes'] as const;
const FONT = 'Poppins_400Regular';
const FONT_MED = 'Poppins_600SemiBold';
const FONT_BOLD = 'Poppins_700Bold';

export type StageOption = { id: string; name?: string | null; status?: string | null; order?: number | null };

type Kind = 'material' | 'team' | 'file';

function pickWebFile(accept: string): Promise<{ uri: string; file: File; name: string; mimeType: string } | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      resolve({ uri: URL.createObjectURL(file), file, name: file.name, mimeType: file.type });
    };
    input.click();
  });
}

async function uploadPicked(picked: { uri: string; file?: File | null; name?: string; mimeType?: string }, kind: 'image' | 'document' | 'media') {
  if (Platform.OS === 'web' && picked.file) {
    const fileUri = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsDataURL(picked.file as File);
    });
    return uploadFile(fileUri, kind, { fileName: picked.name || picked.file.name, mimeType: picked.mimeType || picked.file.type });
  }
  return uploadFile(picked.uri, kind, { fileName: picked.name, mimeType: picked.mimeType });
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad' | 'phone-pad' | 'email-address';
  multiline?: boolean;
}) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ color: '#94A3B8', marginBottom: 6, fontFamily: FONT_MED }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#6B7280"
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'sentences'}
        multiline={multiline}
        style={{ backgroundColor: '#0A1628', borderRadius: 12, padding: 14, color: '#fff', borderWidth: 1, borderColor: '#1E3A5F', fontFamily: FONT, fontSize: 16, minHeight: multiline ? 80 : 48 }}
      />
    </View>
  );
}

export function StageItemModal({
  visible,
  kind,
  projectId,
  stages,
  initialStageId,
  editing,
  showStagePicker,
  onClose,
  onSaved,
}: {
  visible: boolean;
  kind: Kind;
  projectId: string;
  stages: StageOption[];
  initialStageId?: string;
  editing?: any;
  showStagePicker?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const inProgress = useMemo(() => stages.find((stage) => stage.status === 'in_progress'), [stages]);
  const [stageId, setStageId] = useState(initialStageId || inProgress?.id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [material, setMaterial] = useState({
    name: '', brand: '', quantity: '', unit: 'bags', unitPrice: '', supplier: '', supplierContact: '', notes: '',
    photoUri: '' as string, receiptUri: '' as string, photoFile: null as File | null, receiptFile: null as File | null, photoName: '', receiptName: '',
  });
  const [team, setTeam] = useState({
    name: '', role: '', phone: '', email: '', dailyRate: '', rateType: 'daily' as 'daily' | 'hourly' | 'fixed', notes: '',
    photoUri: '' as string, invoiceUri: '' as string, photoFile: null as File | null, invoiceFile: null as File | null, photoName: '', invoiceName: '',
  });
  const [file, setFile] = useState({
    type: 'photo' as 'photo' | 'video' | 'document',
    caption: '',
    fileUri: '' as string,
    fileFile: null as File | null,
    fileName: '',
    fileMimeType: '',
  });

  useEffect(() => {
    if (!visible) return;
    setError('');
    setStageId(editing?.stageId || initialStageId || inProgress?.id || '');
    if (kind === 'material') {
      setMaterial({
        name: editing?.name || '',
        brand: editing?.brand || '',
        quantity: editing?.quantity != null ? String(editing.quantity) : '',
        unit: editing?.unit || 'bags',
        unitPrice: editing?.unitPrice != null ? String(editing.unitPrice) : '',
        supplier: editing?.supplier || '',
        supplierContact: editing?.supplierContact || '',
        notes: editing?.notes || '',
        photoUri: editing?.photoUrl || '',
        receiptUri: editing?.receiptUrl || '',
        photoFile: null,
        receiptFile: null,
        photoName: editing?.photoUrl ? 'Added' : '',
        receiptName: editing?.receiptUrl ? 'Added' : '',
      });
    }
    if (kind === 'team') {
      setTeam({
        name: editing?.name || '',
        role: editing?.role || '',
        phone: editing?.phone || '',
        email: editing?.email || '',
        dailyRate: editing?.dailyRate != null ? String(editing.dailyRate) : '',
        rateType: editing?.rateType || 'daily',
        notes: editing?.notes || '',
        photoUri: editing?.photoUrl || '',
        invoiceUri: editing?.invoiceUrl || '',
        photoFile: null,
        invoiceFile: null,
        photoName: editing?.photoUrl ? 'Added' : '',
        invoiceName: editing?.invoiceUrl ? 'Added' : '',
      });
    }
    if (kind === 'file') {
      setFile({
        type: editing?.itemType === 'document' || editing?.isMedia === false ? 'document' : editing?.type === 'video' ? 'video' : 'photo',
        caption: editing?.caption || editing?.notes || editing?.name || '',
        fileUri: editing?.url || '',
        fileFile: null,
        fileName: editing?.name || '',
        fileMimeType: '',
      });
    }
  }, [visible, kind, editing, initialStageId, inProgress?.id]);

  const title = editing
    ? kind === 'material' ? 'Edit Material' : kind === 'team' ? 'Edit Team Member' : 'Edit File'
    : kind === 'material' ? 'Add Material' : kind === 'team' ? 'Add Team Member' : 'Add File';

  const save = async () => {
    const targetStage = editing?.stageId || stageId;
    if (!targetStage) {
      setError('You can add items only to the stage in progress.');
      return;
    }
    const selected = stages.find((stage) => stage.id === targetStage);
    if (!editing && selected && selected.status !== 'in_progress') {
      setError('You can add items only to the stage in progress.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (kind === 'material') {
        if (!material.name.trim() || !(Number(material.quantity) > 0) || !(Number(material.unitPrice) > 0) || !material.photoUri || !material.receiptUri) {
          throw new Error('Add the material name, quantity, unit price, photo and receipt before saving.');
        }
        const photoUrl = material.photoFile || (!String(material.photoUri).startsWith('http') && !String(material.photoUri).startsWith('/'))
          ? await uploadPicked({ uri: material.photoUri, file: material.photoFile, name: material.photoName }, 'image')
          : material.photoUri;
        const receiptUrl = material.receiptFile || (!String(material.receiptUri).startsWith('http') && !String(material.receiptUri).startsWith('/'))
          ? await uploadPicked({ uri: material.receiptUri, file: material.receiptFile, name: material.receiptName }, 'document')
          : material.receiptUri;
        const payload = {
          name: material.name.trim(),
          brand: material.brand || undefined,
          quantity: Number(material.quantity),
          unit: material.unit,
          unitPrice: Number(material.unitPrice),
          supplier: material.supplier || undefined,
          supplierContact: material.supplierContact || undefined,
          notes: material.notes || undefined,
          photoUrl,
          receiptUrl,
        };
        if (editing?.id) await stageDocumentationService.updateMaterial(editing.id, payload);
        else await stageDocumentationService.addMaterial(projectId, targetStage, { ...payload, payeeKind: 'shop', status: 'planned' });
      }
      if (kind === 'team') {
        if (!team.name.trim() || !team.role.trim()) throw new Error('Name and role are required.');
        const photoUrl = team.photoUri
          ? (team.photoFile || (!String(team.photoUri).startsWith('http') && !String(team.photoUri).startsWith('/'))
            ? await uploadPicked({ uri: team.photoUri, file: team.photoFile, name: team.photoName }, 'image')
            : team.photoUri)
          : undefined;
        const invoiceUrl = team.invoiceUri
          ? (team.invoiceFile || (!String(team.invoiceUri).startsWith('http') && !String(team.invoiceUri).startsWith('/'))
            ? await uploadPicked({ uri: team.invoiceUri, file: team.invoiceFile, name: team.invoiceName }, 'document')
            : team.invoiceUri)
          : undefined;
        const payload = {
          name: team.name.trim(),
          role: team.role.trim(),
          phone: team.phone || undefined,
          email: team.email || undefined,
          dailyRate: team.dailyRate ? Number(team.dailyRate) : undefined,
          rateType: team.rateType,
          notes: team.notes || undefined,
          photoUrl,
          invoiceUrl,
        };
        if (editing?.id) await stageDocumentationService.updateTeamMember(editing.id, payload);
        else await stageDocumentationService.addTeamMember(projectId, targetStage, payload);
      }
      if (kind === 'file') {
        if (editing?.id) {
          if (file.type === 'document' || editing.itemType === 'document' || editing.isMedia === false) {
            await stageDocumentationService.updateDocument(editing.id, { name: file.caption || file.fileName || editing.name, notes: file.caption || undefined });
          } else {
            await stageDocumentationService.updateMedia(editing.id, { caption: file.caption || undefined });
          }
        } else {
          if (!file.fileUri) throw new Error('Please select a file to upload.');
          const uploadKind = file.type === 'document' ? 'document' : file.type === 'video' ? 'media' : 'image';
          const url = await uploadPicked({ uri: file.fileUri, file: file.fileFile, name: file.fileName, mimeType: file.fileMimeType }, uploadKind);
          if (file.type === 'document') {
            await stageDocumentationService.addDocument(projectId, targetStage, {
              type: 'other',
              name: file.fileName || 'Document',
              url,
              category: 'general',
              notes: file.caption || undefined,
            });
          } else {
            await stageDocumentationService.addMedia(projectId, targetStage, {
              type: file.type,
              url,
              caption: file.caption || file.fileName || undefined,
              captureMethod: 'gallery',
            });
          }
        }
      }
      onSaved();
      onClose();
    } catch (err: any) {
      setError(friendlyUploadError(err) || err?.message || 'The item was not saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: '#1E3A5F', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '92%' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ color: '#fff', fontSize: 22, fontFamily: FONT_BOLD }}>{title}</Text>
            <Pressable onPress={onClose} style={{ backgroundColor: '#0A1628', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
              <Text style={{ color: '#CBD5E1', fontFamily: FONT_MED }}>Close</Text>
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">
            {error ? <Text style={{ color: '#F87171', marginBottom: 12, fontFamily: FONT_MED }}>{error}</Text> : null}
            {showStagePicker && !editing ? (
              <View style={{ marginBottom: 16 }}>
                <StagePicker stages={stages} selectedId={stageId} onSelect={setStageId} theme="dark" />
                {!inProgress ? (
                  <Text style={{ color: '#CBD5E1', marginTop: 8, fontFamily: FONT }}>Start the next stage on the dashboard before adding items.</Text>
                ) : null}
              </View>
            ) : null}

            {kind === 'material' ? (
              <>
                <Pressable
                  onPress={async () => {
                    const picked = await pickWebFile(IMAGE_ACCEPT);
                    if (!picked) return;
                    setMaterial((prev) => ({ ...prev, photoUri: picked.uri, photoFile: picked.file, photoName: picked.name }));
                  }}
                  style={{ backgroundColor: '#0A1628', borderRadius: 12, padding: 16, marginBottom: 12, alignItems: 'center', borderWidth: 1, borderColor: '#1E3A5F' }}
                >
                  {material.photoUri ? <View style={{ width: 96, height: 96 }}><StoredImage uri={material.photoUri} className="w-24 h-24 rounded-xl" /></View> : <Text style={{ color: '#94A3B8', fontFamily: FONT_MED }}>Add Material Photo *</Text>}
                  {material.photoUri ? <Text style={{ color: '#C6F432', marginTop: 8, fontFamily: FONT_MED }}>Added · compressed</Text> : null}
                </Pressable>
                <Field label="Material Name *" value={material.name} onChange={(name) => setMaterial((prev) => ({ ...prev, name }))} placeholder="Cement, Dangote 42.5R" />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Field label="Brand" value={material.brand} onChange={(brand) => setMaterial((prev) => ({ ...prev, brand }))} placeholder="Dangote" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field label="Quantity *" value={material.quantity} onChange={(quantity) => setMaterial((prev) => ({ ...prev, quantity }))} placeholder="40" keyboardType="decimal-pad" />
                  </View>
                </View>
                <Text style={{ color: '#94A3B8', marginBottom: 6, fontFamily: FONT_MED }}>Unit</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                  {MATERIAL_UNITS.map((unit) => (
                    <Pressable key={unit} onPress={() => setMaterial((prev) => ({ ...prev, unit }))} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: material.unit === unit ? '#C6F432' : '#0A1628', borderWidth: 1, borderColor: material.unit === unit ? '#C6F432' : '#1E3A5F' }}>
                      <Text style={{ color: material.unit === unit ? '#0A1628' : '#94A3B8', fontFamily: FONT_MED }}>{unit}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Field label="Unit Price *" value={material.unitPrice} onChange={(unitPrice) => setMaterial((prev) => ({ ...prev, unitPrice }))} placeholder="9500" keyboardType="decimal-pad" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field label="Supplier" value={material.supplier} onChange={(supplier) => setMaterial((prev) => ({ ...prev, supplier }))} placeholder="Example Building Supplies" />
                  </View>
                </View>
                <Field label="Supplier Contact" value={material.supplierContact} onChange={(supplierContact) => setMaterial((prev) => ({ ...prev, supplierContact }))} placeholder="Enter supplier contact" />
                <Pressable
                  onPress={async () => {
                    const picked = await pickWebFile(`.pdf,application/pdf,${IMAGE_ACCEPT}`);
                    if (!picked) return;
                    setMaterial((prev) => ({ ...prev, receiptUri: picked.uri, receiptFile: picked.file, receiptName: picked.name }));
                  }}
                  style={{ backgroundColor: '#0A1628', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#1E3A5F' }}
                >
                  <Text style={{ color: material.receiptUri ? '#C6F432' : '#94A3B8', fontFamily: FONT }}>{material.receiptUri ? 'Receipt added' : 'Upload Receipt *'}</Text>
                </Pressable>
                <Field label="Notes" value={material.notes} onChange={(notes) => setMaterial((prev) => ({ ...prev, notes }))} placeholder="Additional notes..." multiline />
              </>
            ) : null}

            {kind === 'team' ? (
              <>
                <Pressable
                  onPress={async () => {
                    const picked = await pickWebFile(IMAGE_ACCEPT);
                    if (!picked) return;
                    setTeam((prev) => ({ ...prev, photoUri: picked.uri, photoFile: picked.file, photoName: picked.name }));
                  }}
                  style={{ backgroundColor: '#0A1628', borderRadius: 12, padding: 16, marginBottom: 12, alignItems: 'center', borderWidth: 1, borderColor: '#1E3A5F' }}
                >
                  {team.photoUri ? <View style={{ width: 96, height: 96 }}><StoredImage uri={team.photoUri} className="w-24 h-24 rounded-xl" /></View> : <Text style={{ color: '#94A3B8', fontFamily: FONT_MED }}>Add Photo</Text>}
                </Pressable>
                <Field label="Name *" value={team.name} onChange={(name) => setTeam((prev) => ({ ...prev, name }))} placeholder="Enter team member name" />
                <Field label="Role *" value={team.role} onChange={(role) => setTeam((prev) => ({ ...prev, role }))} placeholder="Mason" />
                <Field label="Phone" value={team.phone} onChange={(phone) => setTeam((prev) => ({ ...prev, phone }))} placeholder="Enter phone number" keyboardType="phone-pad" />
                <Field label="Email" value={team.email} onChange={(email) => setTeam((prev) => ({ ...prev, email }))} placeholder="Enter email address" keyboardType="email-address" />
                <Field label="Daily Rate" value={team.dailyRate} onChange={(dailyRate) => setTeam((prev) => ({ ...prev, dailyRate }))} placeholder="12000" keyboardType="decimal-pad" />
                <Text style={{ color: '#94A3B8', marginBottom: 6, fontFamily: FONT_MED }}>Rate Type</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  {(['daily', 'hourly', 'fixed'] as const).map((rateType) => (
                    <Pressable key={rateType} onPress={() => setTeam((prev) => ({ ...prev, rateType }))} style={{ flex: 1, paddingVertical: 10, borderRadius: 12, backgroundColor: team.rateType === rateType ? '#2563EB' : '#0A1628', borderWidth: 1, borderColor: '#1E3A5F' }}>
                      <Text style={{ textAlign: 'center', color: '#fff', fontFamily: FONT_MED }}>{rateType}</Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  onPress={async () => {
                    const picked = await pickWebFile(`.pdf,application/pdf,${IMAGE_ACCEPT}`);
                    if (!picked) return;
                    setTeam((prev) => ({ ...prev, invoiceUri: picked.uri, invoiceFile: picked.file, invoiceName: picked.name }));
                  }}
                  style={{ backgroundColor: '#0A1628', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#1E3A5F' }}
                >
                  <Text style={{ color: team.invoiceUri ? '#C6F432' : '#94A3B8', fontFamily: FONT }}>{team.invoiceUri ? 'Invoice added' : 'Upload Invoice/Receipt'}</Text>
                </Pressable>
                <Field label="Notes" value={team.notes} onChange={(notes) => setTeam((prev) => ({ ...prev, notes }))} placeholder="Additional notes..." multiline />
              </>
            ) : null}

            {kind === 'file' ? (
              <>
                {!editing ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                    {(['photo', 'video', 'document'] as const).map((type) => (
                      <Pressable key={type} onPress={() => setFile((prev) => ({ ...prev, type, fileUri: '', fileFile: null, fileName: '' }))} style={{ flex: 1, paddingVertical: 10, borderRadius: 12, backgroundColor: file.type === type ? '#2563EB' : '#0A1628' }}>
                        <Text style={{ textAlign: 'center', color: '#fff', fontFamily: FONT_MED }}>{type === 'document' ? 'PDF' : type === 'video' ? 'Video' : 'Photo'}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {!editing ? (
                  <Pressable
                    onPress={async () => {
                      const accept = file.type === 'document' ? '.pdf,application/pdf' : file.type === 'video' ? VIDEO_ACCEPT : IMAGE_ACCEPT;
                      const picked = await pickWebFile(accept);
                      if (!picked) return;
                      setFile((prev) => ({ ...prev, fileUri: picked.uri, fileFile: picked.file, fileName: picked.name, fileMimeType: picked.mimeType }));
                    }}
                    style={{ backgroundColor: '#0A1628', borderRadius: 12, padding: 16, marginBottom: 12, alignItems: 'center', borderWidth: 1, borderColor: '#1E3A5F' }}
                  >
                    <Text style={{ color: file.fileUri ? '#C6F432' : '#94A3B8', fontFamily: FONT_MED }}>{file.fileUri ? file.fileName || 'File selected' : `Select ${file.type === 'document' ? 'PDF' : file.type}`}</Text>
                  </Pressable>
                ) : null}
                <Field label="Caption/Description" value={file.caption} onChange={(caption) => setFile((prev) => ({ ...prev, caption }))} placeholder="Enter caption or description" multiline />
              </>
            ) : null}

            <Pressable onPress={() => { void save(); }} disabled={busy} style={{ backgroundColor: '#C6F432', borderRadius: 999, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 8, marginBottom: 16, opacity: busy ? 0.6 : 1 }}>
              {busy ? <ActivityIndicator color="#0A1628" /> : <Text style={{ color: '#0A1628', fontFamily: FONT_BOLD }}>{editing ? 'Save changes' : title}</Text>}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
