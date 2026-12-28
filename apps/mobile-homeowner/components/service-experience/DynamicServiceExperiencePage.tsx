import { ActivityIndicator, View } from 'react-native';
import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { normalizeServicePageCanonicalPath } from '@buildmyhouse/shared-types';
import ServiceExperiencePage from '@/components/service-experience/ServiceExperiencePage';
import UnknownLagosServicePage from '@/components/service-experience/UnknownLagosServicePage';
import type { ServiceExperienceContent } from '@/lib/service-experience-content';
import { getSnapshotServicePageByPath } from '@/lib/cms-snapshot';
import { fetchPublishedServicePageByPath, mapCmsServicePageToExperience } from '@/lib/cms-service-pages';
import { applyListedNotVerifiedCopy } from '@/lib/listed-not-verified';
import { applyPaymentFundingCopy } from '@/lib/payment-funding-copy';
import { applyServiceSeoCopy } from '@/lib/seo-copy-overrides';
import { getServiceExperienceContent } from '@/lib/service-experience-content';

function presentServiceContent(content: ServiceExperienceContent): ServiceExperienceContent {
  return applyPaymentFundingCopy(applyListedNotVerifiedCopy(applyServiceSeoCopy(content)));
}

type DynamicServiceExperiencePageProps = {
  canonicalPath: string;
};

function initialServiceContent(resolvedPath: string): ServiceExperienceContent | null {
  const snapshotPage = getSnapshotServicePageByPath(resolvedPath);
  if (snapshotPage?.payload) {
    try {
      return presentServiceContent(mapCmsServicePageToExperience(snapshotPage));
    } catch {
      // Incomplete CMS payload falls through to the bundled page.
    }
  }
  return getServiceExperienceContent(resolvedPath);
}

export default function DynamicServiceExperiencePage({ canonicalPath }: DynamicServiceExperiencePageProps) {
  const router = useRouter();
  const resolvedPath = normalizeServicePageCanonicalPath(canonicalPath);
  const seeded = initialServiceContent(resolvedPath);
  const hasSeed = Boolean(seeded);
  const [content, setContent] = useState<ServiceExperienceContent | null>(seeded);
  const [loading, setLoading] = useState(!hasSeed);

  useEffect(() => {
    if (resolvedPath !== canonicalPath) {
      router.replace(resolvedPath as any);
    }
  }, [canonicalPath, resolvedPath, router]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const cmsPage = await fetchPublishedServicePageByPath(resolvedPath);
      if (cancelled) return;

      if (cmsPage) {
        const mapped = mapCmsServicePageToExperience(cmsPage);
        const snapshotPage = getSnapshotServicePageByPath(resolvedPath);
        if (snapshotPage?.payload) {
          // The build rewrites known bad CMS links in the snapshot. Keep those
          // hrefs so a later fetch does not put the redirect and 404 targets back.
          const seededLinks = mapCmsServicePageToExperience(snapshotPage);
          setContent(
            presentServiceContent({
              ...mapped,
              primaryCta: seededLinks.primaryCta,
              secondaryCta: seededLinks.secondaryCta,
              articleLinks: seededLinks.articleLinks,
            }),
          );
        } else {
          setContent(presentServiceContent(mapped));
        }
      } else if (!hasSeed) {
        setContent(getServiceExperienceContent(resolvedPath));
      }
      setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [resolvedPath, hasSeed]);

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-black">
        <ActivityIndicator size="large" color="#ffffff" />
      </View>
    );
  }

  if (!content) {
    if (resolvedPath.startsWith('/services/lagos/')) {
      return <UnknownLagosServicePage />;
    }
    return null;
  }

  return <ServiceExperiencePage content={content} />;
}
