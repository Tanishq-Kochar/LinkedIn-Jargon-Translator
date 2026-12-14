import type { TranslationResult } from './types';

export interface DemoSample {
  id: string;
  title: string;
  author: string;
  excerpt: string;
  result: TranslationResult;
}

export const DEMO_SAMPLES: DemoSample[] = [
  {
    id: 'fired-top-performer',
    title: "I fired my top performer today—here's why it saved our culture",
    author: 'Founder & Chief Evangelist',
    excerpt:
      'She hit 180% of quota.\n\nClients loved her.\n\nBut she left at 5:02 PM and declined our optional Sunday Slack standup.\n\nCulture eats revenue for breakfast. Agree? 👇',
    result: {
      plain_english:
        'I fired our highest-earning employee because she maintained normal work-life boundaries and refused to work unpaid weekends.',
      cringe_score: 94,
      buzzwords_detected: [
        'CultureFirst',
        '10xMindset',
        'RadicalCandor',
        'FounderMode',
        'Agree?',
      ],
      one_line_roast:
        'Spinning a catastrophic management mistake into a heroic LinkedIn parable so investors do not notice the churn.',
    },
  },
  {
    id: 'delayed-flight-saas',
    title: 'My flight was delayed 5 hours. 6 B2B SaaS lessons I learned',
    author: '3x Fractional Growth Advisor',
    excerpt:
      'Everyone at Gate B14 was complaining.\n\nNot me.\n\nI opened Notion, audited my funnel, and realized a thunderstorm is just like enterprise procurement. Here is my 6-step framework 🧵',
    result: {
      plain_english:
        'I sat at an airport gate waiting for a delayed plane and forced it into a listicle to stay visible in the algorithm.',
      cringe_score: 88,
      buzzwords_detected: [
        'B2BSaaS',
        'GrowthMindset',
        'ValueAdd',
        'EnterpriseFunnel',
        'ThoughtLeadership',
      ],
      one_line_roast:
        'Turning a routine travel inconvenience into unsolicited sales advice because silence is bad for impressions.',
    },
  },
  {
    id: 'declined-400k-offer',
    title: "I turned down a $400k offer to 'stay hungry'—what it taught me about grit",
    author: 'Stealth AI Builder',
    excerpt:
      'Comfort is the enemy of greatness.\n\nYesterday I walked away from a $400k Big Tech package to build in stealth with $0 ARR and a 4:30 AM cold plunge routine.\n\nBet on yourself.',
    result: {
      plain_english:
        'I want everyone to know I got a high-paying job offer while subtly pitching my pre-revenue startup.',
      cringe_score: 64,
      buzzwords_detected: [
        'BuildInStealth',
        'StayHungry',
        'Grit',
        'BetOnYourself',
        'ZeroToOne',
      ],
      one_line_roast:
        'A textbook humblebrag using a rejected salary number to signal status while asking for founder applause.',
    },
  },
];
