export const TACTICS = [
  {
    id: 'tactical-empathy',
    name: 'Tactical Empathy',
    category: 'De-escalation',
    summary: 'Name the other person’s perspective and constraints accurately before making your ask.',
    whenToUse: 'Use early in a tense conversation or right after an objection to lower defensiveness.',
    watchOutFor: 'Avoid sounding patronizing or saying “I understand, but…” — let the acknowledgment stand on its own.',
    exampleLine: 'It sounds like protecting the Q4 budget is your top priority right now.',
  },
  {
    id: 'calibrated-question',
    name: 'Calibrated Question',
    category: 'Discovery',
    summary: 'Ask an open “How” or “What” question that invites the counterpart to help solve your constraint.',
    whenToUse: 'Use when you hear a flat “no” or vague pushback and need to uncover real constraints.',
    watchOutFor: 'Avoid “Why” questions, which often feel accusatory and trigger defensive justifications.',
    exampleLine: 'How can we structure this so it fits your approval window without delaying the launch?',
  },
  {
    id: 'shared-criteria',
    name: 'Shared Criteria',
    category: 'Alignment',
    summary: 'Anchor the decision to objective benchmarks, company goals, or mutually agreed standards.',
    whenToUse: 'Use when a debate feels personal or subjective, such as pay, scope, or pricing.',
    watchOutFor: 'Bring verifiable evidence and invite them to weigh in on the criteria rather than lecturing.',
    exampleLine: 'Can we look at the benchmark data and the two delivered milestones together?',
  },
  {
    id: 'value-framing',
    name: 'Value Framing',
    category: 'Persuasion',
    summary: 'Connect your proposal directly to outcomes the counterpart already cares about.',
    whenToUse: 'Use in your opening move and when justifying investment of time, headcount, or budget.',
    watchOutFor: 'Do not list features they do not value; focus on their top metric or risk.',
    exampleLine: 'Moving two weeks earlier cuts support escalations before peak season starts.',
  },
  {
    id: 'labeling',
    name: 'Emotion Labeling',
    category: 'De-escalation',
    summary: 'Gently surface unspoken hesitation using neutral phrases like “It seems like…” or “It feels like…”.',
    whenToUse: 'Use when tone shifts, answers get short, or a hidden political risk is blocking agreement.',
    watchOutFor: 'Pause after labeling; do not rush to fill the silence or over-interpret.',
    exampleLine: 'It seems like setting a precedent for the rest of the team is a real concern here.',
  },
  {
    id: 'pilot-step',
    name: 'Low-Risk Pilot',
    category: 'Commitment',
    summary: 'Propose a time-boxed trial with clear success metrics to shrink perceived downside.',
    whenToUse: 'Use when the counterpart likes the idea in principle but hesitates on a permanent commitment.',
    watchOutFor: 'Define explicit review dates and success criteria upfront so the pilot does not stall.',
    exampleLine: 'What if we test this scope for 30 days and review the numbers together on the 15th?',
  },
  {
    id: 'trade-off',
    name: 'Structured Trade-Off',
    category: 'Negotiation',
    summary: 'Offer a visible give-and-get so every concession is paired with a reciprocal commitment.',
    whenToUse: 'Use when the counterpart pushes for a discount, faster timeline, or extra scope.',
    watchOutFor: 'Never make unilateral concessions; always state what you need in return.',
    exampleLine: 'If we hold the current fee, could we lock in a two-year term and net-30 payment?',
  },
  {
    id: 'anchor-range',
    name: 'Evidence-Backed Range',
    category: 'Negotiation',
    summary: 'Set a clear, defensible target range where the bottom meets your walk-away threshold.',
    whenToUse: 'Use when numbers, timelines, or resource asks are first placed on the table.',
    watchOutFor: 'Expect the counterpart to focus on the lower end of your range, so never quote below your floor.',
    exampleLine: 'Based on market comps and scope, I am looking for a range between $132k and $142k.',
  },
  {
    id: 'mirroring',
    name: 'Selective Mirroring',
    category: 'Discovery',
    summary: 'Repeat the last two or three critical words as a calm question to draw out more detail.',
    whenToUse: 'Use when an objection is brief or ambiguous and you want them to elaborate without pressure.',
    watchOutFor: 'Keep your tone curious, not sarcastic, and use sparingly so it stays natural.',
    exampleLine: '“Not the right cycle?”',
  },
  {
    id: 'loss-aversion-pivot',
    name: 'Cost-of-Inaction Frame',
    category: 'Persuasion',
    summary: 'Calmly quantify the concrete risk or ongoing cost of keeping the status quo.',
    whenToUse: 'Use when the counterpart defaults to “let’s revisit next quarter” despite urgent drag.',
    watchOutFor: 'Present facts neutrally; avoid fear-mongering or ultimatums.',
    exampleLine: 'If we wait another quarter, the manual workaround will consume about 60 engineering hours.',
  },
  {
    id: 'summary-verify',
    name: 'Summary & Verification',
    category: 'Commitment',
    summary: 'Recap agreed points, owners, and dates in plain language and ask for explicit confirmation.',
    whenToUse: 'Use at closing moves to turn verbal goodwill into a concrete next step.',
    watchOutFor: 'Avoid vague endings like “sounds good” — nail down who does what by when.',
    exampleLine: 'To confirm: I will send the written brief by Tuesday, and we will finalize on Thursday at 2pm.',
  },
  {
    id: 'graceful-boundary',
    name: 'Graceful Boundary',
    category: 'Negotiation',
    summary: 'State a firm limit calmly while keeping the relationship respectful and offering an alternative.',
    whenToUse: 'Use when a request crosses your non-negotiable limit on capacity, quality, or ethics.',
    watchOutFor: 'Do not over-apologize or get defensive; state the limit plainly and pivot to options.',
    exampleLine: 'I cannot commit to Friday without cutting QA, so here are the two realistic options.',
  },
];

const TACTIC_MAP = new Map(TACTICS.map((t) => [t.id, t]));

const TACTIC_ALIASES = {
  reframe: 'value-framing',
  anchor: 'anchor-range',
  mutual_criteria: 'shared-criteria',
  mirror_label: 'labeling',
  calibrated_question: 'calibrated-question',
  acknowledge_pivot: 'tactical-empathy',
  conditional_trade: 'trade-off',
  small_concession: 'pilot-step',
  evidence: 'shared-criteria',
  take_away: 'loss-aversion-pivot',
  trial_close: 'summary-verify',
  walk_away: 'graceful-boundary',
};

export function getTactic(id) {
  if (!id || typeof id !== 'string') return null;
  const direct = TACTIC_MAP.get(id);
  if (direct) return direct;
  const aliasId = TACTIC_ALIASES[id];
  return aliasId ? (TACTIC_MAP.get(aliasId) || null) : null;
}

export function getTacticById(id) {
  return getTactic(id) || TACTICS[0];
}

export const TACTIC_CATEGORIES = [...new Set(TACTICS.map((t) => t.category))];

export function getTacticCategories() {
  return [...TACTIC_CATEGORIES];
}
