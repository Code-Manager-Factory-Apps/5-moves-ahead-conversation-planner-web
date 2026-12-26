import { generateTreeFromSetup } from '../features/generator/tree-generator.js';

export const SAMPLE_PRESETS = [
  {
    title: 'Q4 Compensation & Role Scope Review',
    goal: 'Secure a 12% base salary adjustment and Senior Lead title aligned with Q3 delivery',
    counterpart: 'Engineering Director',
    context: 'Led two flagship launches ahead of schedule and mentored three mid-level engineers over the past six months.',
    tone: 'friendly',
    stakes: 'high',
    stakesNote: 'Need either an immediate adjustment or a written 60-day review milestone',
    objections: [
      'Budget is frozen until the Q1 planning cycle',
      'We need another quarter of leadership scope before a title change',
    ],
  },
  {
    title: 'Product Launch Scope & Deadline Reset',
    goal: 'Move non-critical analytics widgets to Phase 2 so core checkout launches reliably on May 15',
    counterpart: 'VP of Product',
    context: 'QA surfaced three checkout edge cases and the engineering team is at full sprint capacity.',
    tone: 'firm',
    stakes: 'high',
    stakesNote: 'Cannot ship core checkout without full QA sign-off',
    objections: [
      'Sales already promised the analytics dashboard to three enterprise prospects',
      'Trimming scope makes the launch look smaller to leadership',
    ],
  },
  {
    title: 'Annual Vendor Platform Renewal',
    goal: 'Keep annual renewal flat at $48,000 while adding SSO and priority support SLA',
    counterpart: 'Enterprise Account Executive',
    context: 'Two-year customer with zero late payments and a credible competing quote at $46,000.',
    tone: 'formal',
    stakes: 'medium',
    stakesNote: 'Walk away and migrate if renewal exceeds $50,000 without SSO',
    objections: [
      'Standard list pricing went up 15% across all accounts this year',
      'SSO is only included in the Enterprise Plus tier',
    ],
  },
];

export function createSamplePlan() {
  return generateTreeFromSetup(SAMPLE_PRESETS[0], {
    planId: 'sample-plan-comp-review',
  });
}
