import { Platform } from 'react-native';

const DEFAULT_PIN = { latitude: 6.5244, longitude: 3.3792 };

export default function PinDrop({ pin, onPick }: { pin: { latitude: number; longitude: number } | null; onPick: (next: { latitude: number; longitude: number }) => void }) {
  const center = pin || DEFAULT_PIN;
  if (Platform.OS === 'web') return null;
  const maps = require('react-native-maps');
  const MapView = maps.default;
  const Marker = maps.Marker;
  return (
    <MapView
      style={{ width: '100%', height: 110, borderRadius: 12 }}
      initialRegion={{ ...center, latitudeDelta: 0.05, longitudeDelta: 0.05 }}
      onPress={(event: { nativeEvent: { coordinate: { latitude: number; longitude: number } } }) => onPick(event.nativeEvent.coordinate)}
    >
      <Marker coordinate={center} />
    </MapView>
  );
}
