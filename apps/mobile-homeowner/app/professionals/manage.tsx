import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { goToContractorApp } from '@/lib/claim-handoff';

const URL = 'https://gc.buildmyhouse.app/contractor/professional-listing';

export default function ProfessionalManageRoute() {
  useEffect(() => {
    void goToContractorApp(URL);
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: '#fff', padding: 24, justifyContent: 'center' }}>
      <Text style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 22, marginBottom: 16 }}>
        Professional listings are managed on the BuildMyHouse partner app
      </Text>
      <Pressable onPress={() => goToContractorApp(URL)} style={{ backgroundColor: '#111', borderRadius: 999, padding: 14, alignItems: 'center' }}>
        <Text style={{ color: '#fff', fontFamily: 'Poppins_600SemiBold' }}>Continue</Text>
      </Pressable>
    </View>
  );
}
