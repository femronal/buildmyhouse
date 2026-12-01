import { Pressable, Text } from 'react-native';
import { LANDING_BORDER, LANDING_INK } from '@/lib/home-landing-content';
import {
  listingManagePath,
  type ListingWelcomeKind,
} from '@/lib/listing-welcome';
import { goToContractorApp } from '@/lib/claim-handoff';

export default function ManageListingEntry({ kind }: { kind: ListingWelcomeKind }) {
  const open = () => {
    void goToContractorApp(listingManagePath(kind));
  };

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      style={{
        borderRadius: 999,
        paddingHorizontal: 14,
        paddingVertical: 8,
        marginRight: 8,
        marginBottom: 8,
        minHeight: 44,
        justifyContent: 'center',
        backgroundColor: '#fff',
        borderWidth: 1,
        borderColor: LANDING_BORDER,
      }}
    >
      <Text style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 13, color: LANDING_INK }}>Manage listing</Text>
    </Pressable>
  );
}
