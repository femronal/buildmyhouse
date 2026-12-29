import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CaretRight, House, SquaresFour } from 'phosphor-react-native';

export default function HomeBrowseCards({ compact }: { compact?: boolean }) {
  const router = useRouter();
  const cards = [
    {
      title: 'Browse ready-made plans',
      subtitle: 'Plans uploaded by contractors',
      href: '/(tabs)/property-projects-nigeria',
      icon: SquaresFour,
    },
    {
      title: 'Explore property',
      subtitle: 'Rentals, houses and land for sale',
      href: '/(tabs)/build-opportunities-nigeria',
      icon: House,
    },
  ];
  return (
    <View className="w-full max-w-2xl self-center mb-6" style={{ gap: 10 }}>
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Pressable
            key={card.title}
            onPress={() => router.push(card.href as never)}
            style={{
              backgroundColor: '#151515',
              borderRadius: 18,
              paddingHorizontal: 16,
              paddingVertical: compact ? 14 : 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#1f1f1f', alignItems: 'center', justifyContent: 'center' }}>
              <Icon size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#fff', fontFamily: 'Poppins_600SemiBold', fontSize: compact ? 15 : 16 }}>{card.title}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.5)', fontFamily: 'Poppins_400Regular', fontSize: 13 }}>{card.subtitle}</Text>
            </View>
            <CaretRight size={16} color="rgba(255,255,255,0.45)" />
          </Pressable>
        );
      })}
    </View>
  );
}
