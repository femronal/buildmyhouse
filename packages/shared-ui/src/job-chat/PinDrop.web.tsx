import { Image, Pressable, Text, View } from 'react-native';

const DEFAULT_PIN = { latitude: 6.5244, longitude: 3.3792 };

function tileUrl(latitude: number, longitude: number) {
  const zoom = 15;
  const n = 2 ** zoom;
  const x = Math.floor(((longitude + 180) / 360) * n);
  const lat = (latitude * Math.PI) / 180;
  const y = Math.floor((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n);
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

function pointFromTilePress(center: { latitude: number; longitude: number }, x: number, y: number, width: number, height: number) {
  const zoom = 15;
  const n = 2 ** zoom;
  const tileX = Math.floor(((center.longitude + 180) / 360) * n);
  const latRad = (center.latitude * Math.PI) / 180;
  const tileY = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  const world = 256 * n;
  const nextX = (tileX + x / Math.max(width, 1)) * 256;
  const nextY = (tileY + y / Math.max(height, 1)) * 256;
  return {
    latitude: (Math.atan(Math.sinh(Math.PI * (1 - (2 * nextY) / world))) * 180) / Math.PI,
    longitude: (nextX / world) * 360 - 180,
  };
}

export default function PinDrop({ pin, onPick }: { pin: { latitude: number; longitude: number } | null; onPick: (next: { latitude: number; longitude: number }) => void }) {
  const center = pin || DEFAULT_PIN;
  const tile = tileUrl(center.latitude, center.longitude);
  return (
    <Pressable
      onPress={(event) => {
        const native = event.nativeEvent as { locationX?: number; locationY?: number };
        onPick(pointFromTilePress(center, native.locationX || 120, native.locationY || 55, 240, 110));
      }}
    >
      {tile ? <Image source={{ uri: tile }} style={{ width: '100%', height: 110, borderRadius: 12, backgroundColor: '#e5e7eb' }} /> : <View style={{ width: '100%', height: 110, borderRadius: 12, backgroundColor: '#e5e7eb' }} />}
      <Text style={{ color: '#525252', marginTop: 2 }}>Tap the map to drop a pin.</Text>
    </Pressable>
  );
}
