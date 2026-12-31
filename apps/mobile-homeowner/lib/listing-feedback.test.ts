import {
  buildListingReviewJsonLd,
  canSubmitScamReport,
  listingReviewSummaryLine,
  scamReportSubmitBlock,
} from './listing-feedback';

const reviews = [
  {
    rating: 5,
    comment: 'Clear quote and the repair was finished.',
    label: 'Community review',
    reviewerName: 'Ada O.',
    dateLabel: 'October 2026',
    publishedAt: '2026-10-02',
  },
  {
    rating: 4,
    comment: 'Came back to fix the leak.',
    label: 'Verified BMH job',
    reviewerName: 'Bola A.',
    dateLabel: 'September 2026',
    publishedAt: '2026-09-11',
  },
];

describe('listing feedback', () => {
  it('keeps zero approved reviews new and carries no rating markup', () => {
    expect(listingReviewSummaryLine({ average: null, count: 0 })).toBe('New. No reviews yet.');
    expect(
      buildListingReviewJsonLd({
        type: 'ProfessionalService',
        name: 'Ada Law',
        url: 'https://buildmyhouse.app/professionals/ada-law',
        summary: { average: null, count: 0 },
        reviews: [],
      }),
    ).toBeNull();
  });

  it('publishes the average and count for approved reviews', () => {
    expect(listingReviewSummaryLine({ average: 4.3, count: 6 })).toBe('4.3 from 6 reviews');
    const markup = buildListingReviewJsonLd({
      type: 'LocalBusiness',
      name: 'Acme Blocks',
      url: 'https://buildmyhouse.app/vendors/acme-blocks',
      summary: { average: 4.5, count: 2 },
      reviews,
    });
    expect(markup?.aggregateRating.ratingValue).toBe('4.5');
    expect(markup?.aggregateRating.reviewCount).toBe(2);
    expect(markup?.review.length).toBe(2);
    expect(markup?.['@type']).toBe('LocalBusiness');
    expect(JSON.stringify(markup).includes('scam')).toBe(false);
  });

  it('blocks a scam report without consent', () => {
    const ready = {
      whatHappened: 'I paid for materials and the person stopped answering after collecting the money.',
      phone: '08030000001',
    };
    expect(canSubmitScamReport({ ...ready, consent: false })).toBe(false);
    expect(canSubmitScamReport({ ...ready, consent: true })).toBe(true);
  });

  it('keeps a short scam story blocked and says how many characters are still needed', () => {
    const story = 'I sent him money online and he never returned it.';
    expect(story.length).toBe(49);
    const input = { consent: true, whatHappened: story, phone: '+234567891015' };
    expect(canSubmitScamReport(input)).toBe(false);
    expect(scamReportSubmitBlock(input)).toBe('49 of 50 characters. Add a few more words about what happened.');
    expect(canSubmitScamReport({ ...input, whatHappened: `${story} Again.` })).toBe(true);
  });
});
