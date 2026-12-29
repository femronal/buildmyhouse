import { useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Camera, PaperPlaneRight } from 'phosphor-react-native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-upload';
import { fillChip, HOME_CHIPS } from '@/lib/home-chips';

type PhotoDraft = { uri: string; asset: ImagePicker.ImagePickerAsset };

export default function HomeJobStart({
  firstName,
  returning,
  expanded,
  onExpanded,
  onStarted,
}: {
  firstName?: string;
  returning: boolean;
  expanded: boolean;
  onExpanded: (open: boolean) => void;
  onStarted: (jobId: string) => void;
}) {
  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [photo, setPhoto] = useState<PhotoDraft | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [requestId, setRequestId] = useState(() => `home-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const canSend = Boolean(text.trim() || photo);

  const pickPhoto = async (fromCamera: boolean) => {
    setError('');
    onExpanded(true);
    try {
      if (fromCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (permission.granted) {
          const shot = await ImagePicker.launchCameraAsync({ quality: 0.7 });
          if (!shot.canceled && shot.assets[0]) {
            setPhoto({ uri: shot.assets[0].uri, asset: shot.assets[0] });
            return;
          }
        }
      }
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) return;
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.7,
      });
      if (!picked.canceled && picked.assets[0]) setPhoto({ uri: picked.assets[0].uri, asset: picked.assets[0] });
    } catch {
      setError('The photo could not be added. Try again.');
    }
  };

  const send = async () => {
    if (sending) return;
    if (!canSend) {
      onExpanded(true);
      return;
    }
    setSending(true);
    setError('');
    try {
      let photoUrl = '';
      if (photo) {
        const prepared = await prepareImageForUpload(photo.asset);
        const form = new FormData();
        if (Platform.OS === 'web') {
          const response = await fetch(prepared.uri || photo.uri);
          form.append('file', await response.blob(), prepared.fileName || 'job-photo.jpg');
        } else {
          form.append('file', { uri: prepared.uri || photo.uri, name: prepared.fileName || 'job-photo.jpg', type: prepared.mimeType || 'image/jpeg' } as never);
        }
        const uploaded = await api.post('/upload/image', form);
        photoUrl = uploaded.url;
      }
      const created = await api.post('/job-chats/home', {
        text: text.trim(),
        category: category || undefined,
        photoUrl: photoUrl || undefined,
        clientRequestId: requestId,
      });
      setText('');
      setPhoto(null);
      setCategory('');
      setRequestId(`home-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      onStarted(created.id);
    } catch (err: any) {
      setError(err?.message || 'The job chat could not start. Try again.');
    } finally {
      setSending(false);
    }
  };

  if (returning && !expanded) {
    return (
      <View className="w-full max-w-2xl self-center mb-6">
        <Pressable
          onPress={() => onExpanded(true)}
          style={{ borderWidth: 1, borderColor: 'rgba(198,244,50,0.55)', borderRadius: 22, padding: 14, backgroundColor: '#111' }}
        >
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontFamily: 'Poppins_400Regular', marginBottom: 12 }}>
            Start a new job. What needs doing?
          </Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Pressable
              accessibilityLabel="Add a photo"
              onPress={() => { void pickPhoto(true); }}
              style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#1c1c1c', alignItems: 'center', justifyContent: 'center' }}
            >
              <Camera size={18} color="#fff" />
            </Pressable>
            <Pressable
              onPress={() => { void send(); }}
              style={{ backgroundColor: '#2a2a2a', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <Text style={{ color: '#9ca3af', fontFamily: 'Poppins_600SemiBold' }}>Start job chat</Text>
              <PaperPlaneRight size={14} color="#9ca3af" />
            </Pressable>
          </View>
        </Pressable>
      </View>
    );
  }

  return (
    <View className="w-full max-w-2xl self-center mb-6">
      {!returning ? (
        <>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontFamily: 'Poppins_400Regular', marginBottom: 8 }}>
            Hi {firstName || 'there'}
          </Text>
          <Text style={{ color: '#fff', fontFamily: 'Poppins_700Bold', fontSize: 32, lineHeight: 38, marginBottom: 10 }}>
            What needs doing at the property?
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontFamily: 'Poppins_400Regular', marginBottom: 16 }}>
            Tell us in your own words. We open a job chat and find an artisan near the property.
          </Text>
        </>
      ) : null}
      <View style={{ borderWidth: 1, borderColor: text || photo ? '#C6F432' : 'rgba(255,255,255,0.12)', borderRadius: 22, padding: 14, backgroundColor: '#111' }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="e.g. The kitchen tap has been leaking since last week"
          placeholderTextColor="rgba(255,255,255,0.35)"
          multiline
          style={{ minHeight: 72, color: '#fff', fontFamily: 'Poppins_400Regular', fontSize: 16, textAlignVertical: 'top' }}
        />
        {photo ? (
          <View style={{ marginTop: 8, marginBottom: 8 }}>
            <Image source={{ uri: photo.uri }} style={{ width: 88, height: 88, borderRadius: 12 }} />
            <Pressable onPress={() => setPhoto(null)} style={{ marginTop: 6 }}>
              <Text style={{ color: '#C6F432', fontFamily: 'Poppins_600SemiBold' }}>Remove photo</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
          <Pressable
            accessibilityLabel="Add a photo"
            onPress={() => { void pickPhoto(true); }}
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#1c1c1c', alignItems: 'center', justifyContent: 'center' }}
          >
            <Camera size={18} color="#fff" />
          </Pressable>
          <Pressable
            disabled={sending}
            onPress={() => { void send(); }}
            style={{
              backgroundColor: canSend ? '#C6F432' : '#2a2a2a',
              borderRadius: 999,
              paddingHorizontal: 16,
              paddingVertical: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              opacity: sending ? 0.7 : 1,
            }}
          >
            {sending ? <ActivityIndicator color={canSend ? '#111' : '#9ca3af'} /> : null}
            <Text style={{ color: canSend ? '#111' : '#9ca3af', fontFamily: 'Poppins_600SemiBold' }}>Start job chat</Text>
            <PaperPlaneRight size={14} color={canSend ? '#111' : '#9ca3af'} />
          </Pressable>
        </View>
      </View>
      {error ? <Text style={{ color: '#fca5a5', marginTop: 8, fontFamily: 'Poppins_400Regular' }}>{error}</Text> : null}
      <Text style={{ color: 'rgba(255,255,255,0.4)', fontFamily: 'Poppins_600SemiBold', letterSpacing: 1, marginTop: 18, marginBottom: 10 }}>
        OR PICK ONE
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {HOME_CHIPS.map((chip) => {
          const selected = category === chip;
          return (
            <Pressable
              key={chip}
              onPress={() => {
                setCategory(chip);
                setText((current) => fillChip(current, chip));
              }}
              style={{
                borderRadius: 999,
                paddingHorizontal: 14,
                paddingVertical: 10,
                backgroundColor: selected ? '#C6F432' : 'transparent',
                borderWidth: 1,
                borderColor: selected ? '#C6F432' : 'rgba(255,255,255,0.18)',
              }}
            >
              <Text style={{ color: selected ? '#111' : '#fff', fontFamily: 'Poppins_600SemiBold' }}>{chip}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
