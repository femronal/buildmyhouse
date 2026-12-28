import { Platform, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { SeoHeading } from '@/components/seo/SeoHeading';
import { hasPageAnswers, pageAnswersFor, type PageAnswerPlacement } from '@/lib/page-answers';

type AnswerFirstSectionsProps = {
  path?: string;
  placement: PageAnswerPlacement;
  tone?: 'light' | 'dark';
};

function AnswerLink({ href, label, color }: { href: string; label: string; color: string }) {
  if (Platform.OS === 'web') {
    return (
      <a
        href={href}
        style={{
          color,
          fontFamily: 'Poppins_600SemiBold',
          fontSize: 16,
          lineHeight: '26px',
          paddingTop: 8,
          paddingBottom: 8,
        }}
      >
        {label}
      </a>
    );
  }
  return (
    <Link href={href as never}>
      <Text style={{ fontFamily: 'Poppins_600SemiBold', fontSize: 16, lineHeight: 26, color }}>{label}</Text>
    </Link>
  );
}

export default function AnswerFirstSections({ path, placement, tone = 'light' }: AnswerFirstSectionsProps) {
  const block = pageAnswersFor(path);
  if (!block || block.placement !== placement || !hasPageAnswers(path, placement)) return null;
  const ink = tone === 'dark' ? '#f3f0e8' : '#171717';
  const muted = tone === 'dark' ? 'rgba(243,240,232,.78)' : '#404040';
  const linkColor = tone === 'dark' ? '#22c55e' : '#166534';
  // SeoHeading writes this style onto a raw DOM h2, so web needs CSS units.
  const headingStyle =
    Platform.OS === 'web'
      ? { fontFamily: 'Poppins_700Bold', fontSize: 28, lineHeight: '34px', color: ink, margin: 0 }
      : { fontFamily: 'Poppins_700Bold', fontSize: 28, lineHeight: 34, color: ink, margin: 0 };

  return (
    <View style={{ marginTop: 8, marginBottom: 8, gap: 28 }}>
      {block.sections.map((section) => (
        <View key={section.heading} style={{ gap: 10 }}>
          <SeoHeading level={2} style={headingStyle}>
            {section.heading}
          </SeoHeading>
          <Text style={{ fontFamily: 'Poppins_400Regular', fontSize: 17, lineHeight: 28, color: ink }}>{section.lead}</Text>
          {section.bullets?.map((item) => (
            <Text key={item} style={{ fontFamily: 'Poppins_400Regular', fontSize: 16, lineHeight: 26, color: muted }}>
              {`\u2022 ${item}`}
            </Text>
          ))}
          {section.after?.map((paragraph) => (
            <Text key={paragraph} style={{ fontFamily: 'Poppins_400Regular', fontSize: 16, lineHeight: 26, color: muted }}>
              {paragraph}
            </Text>
          ))}
          {section.links?.map((link) => (
            <AnswerLink key={`${link.href}-${link.label}`} href={link.href} label={link.label} color={linkColor} />
          ))}
        </View>
      ))}
    </View>
  );
}
