export const TONE_OPTIONS = [
  'Collaborative',
  'Firm & Calm',
  'Direct',
  'Diplomatic',
  'Curious',
];

export const STAKES_OPTIONS = ['Low', 'Medium', 'High'];

export const WORKED_PRESETS = [
  {
    id: 'preset-comp-review',
    title: 'Q4 Compensation & Role Scope Review',
    goal: 'Secure a 12% base salary adjustment and Senior Lead title aligned with Q3 delivery',
    counterpart: 'Engineering Director',
    tone: 'Collaborative',
    stakes: 'High',
    objections: [
      'Budget is frozen until the Q1 planning cycle',
      'We need another quarter of leadership scope before a title change',
    ],
  },
  {
    id: 'preset-scope-reset',
    title: 'Product Launch Scope & Deadline Reset',
    goal: 'Move non-critical reporting features to Phase 2 so core checkout launches reliably on May 15',
    counterpart: 'VP of Product',
    tone: 'Firm & Calm',
    stakes: 'High',
    objections: [
      'Sales already promised the analytics dashboard to three enterprise prospects',
      'Cutting scope makes the launch look smaller to leadership',
    ],
  },
  {
    id: 'preset-vendor-renewal',
    title: 'Annual Vendor Platform Renewal',
    goal: 'Keep annual renewal flat at $48,000 while adding SSO and priority SLA',
    counterpart: 'Enterprise Account Executive',
    tone: 'Direct',
    stakes: 'Medium',
    objections: [
      'Standard list pricing went up 15% across all accounts this year',
      'SSO is only included in the Enterprise Plus tier',
    ],
  },
];

function cleanText(value, fallback = '') {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s || fallback;
}

function makeShortRef(text, maxLen = 78) {
  const s = cleanText(text);
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function toneOpener(tone, counterpart, goal) {
  switch (tone) {
    case 'Firm & Calm':
      return `Thanks for making time, ${counterpart}. I want to align on a clear plan to ${goal}, and I brought concrete options so we can decide calmly today.`;
    case 'Direct':
      return `I want to be straightforward about what I’m aiming for today: ${goal}. Let’s look at the numbers and see the cleanest path to get there.`;
    case 'Diplomatic':
      return `I appreciate how much you’re balancing right now, ${counterpart}. I’d love to work together on a way to ${goal} that also protects your priorities.`;
    case 'Curious':
      return `Before we jump to conclusions, ${counterpart}, I’d love your perspective on how we can ${goal} in a way that works for both sides.`;
    case 'Collaborative':
    default:
      return `Thanks for sitting down with me, ${counterpart}. My goal today is to partner on a realistic path to ${goal} that creates clear upside for the team.`;
  }
}

function defaultSecondObjection(primaryObj, stakes) {
  const lower = primaryObj.toLowerCase();
  if (/budget|cost|price|money|freeze|frozen/.test(lower)) {
    return 'Approving this right now could set an awkward precedent for other stakeholders';
  }
  if (/time|deadline|schedule|quarter|late|delay/.test(lower)) {
    return 'We do not have enough bandwidth or confidence in the metrics to commit today';
  }
  if (stakes === 'High') {
    return 'The risk feels too high to approve this without broader executive sign-off first';
  }
  return 'This does not feel urgent enough to prioritize ahead of current commitments';
}

function generateId(prefix = 'plan') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/**
 * Generates a strict 5-level branching move tree:
 * Depth 1 (Me) -> 2 children at Depth 2 (Them) -> 2 each at Depth 3 (Me)
 * -> 2 each at Depth 4 (Them) -> 2 each at Depth 5 (Me) = 31 nodes total.
 */
export function generateConversationPlan(rawInput = {}, ownerMeta = {}) {
  const goal = cleanText(
    rawInput.goal,
    'reach a clear, mutually beneficial agreement on scope, timing, and next steps',
  );
  const counterpart = cleanText(rawInput.counterpart, 'your counterpart');
  const title = cleanText(
    rawInput.title,
    makeShortRef(goal.charAt(0).toUpperCase() + goal.slice(1), 54),
  );
  const tone = TONE_OPTIONS.includes(rawInput.tone) ? rawInput.tone : 'Collaborative';
  const stakes = STAKES_OPTIONS.includes(rawInput.stakes) ? rawInput.stakes : 'Medium';

  const rawObjections = Array.isArray(rawInput.objections)
    ? rawInput.objections.map((o) => cleanText(o)).filter(Boolean)
    : [];

  const obj1 = rawObjections[0] || 'Timing and resources are too tight to approve this right now';
  const obj2 = rawObjections[1] || defaultSecondObjection(obj1, stakes);
  const extraObj = rawObjections[2] || null;

  const shortGoal = makeShortRef(goal, 64);
  const shortObj1 = makeShortRef(obj1, 68);
  const shortObj2 = makeShortRef(obj2, 68);

  const nodes = {};

  function addNode({
    id,
    parentId = null,
    depth,
    speaker,
    line,
    reason,
    tacticId,
    likelihood = 'possible',
    risk = 'medium',
  }) {
    nodes[id] = {
      id,
      parentId,
      depth,
      speaker,
      line,
      reason,
      tacticId,
      likelihood,
      risk,
      children: [],
    };
    if (parentId && nodes[parentId]) {
      nodes[parentId].children.push(id);
    }
    return nodes[id];
  }

  // LEVEL 1 — Root (Me)
  const rootId = 'n1';
  addNode({
    id: rootId,
    parentId: null,
    depth: 1,
    speaker: 'me',
    line: toneOpener(tone, counterpart, goal),
    reason: `Sets a ${tone.toLowerCase()} frame and anchors the conversation directly to your goal without putting ${counterpart} on the defensive.`,
    tacticId: tone === 'Direct' ? 'anchor-range' : 'value-framing',
    likelihood: 'likely',
    risk: 'low',
  });

  // Two Level-2 counterpart objections
  const level2Specs = [
    {
      id: 'n1-1',
      objection: obj1,
      shortObj: shortObj1,
      likelihood: 'likely',
      risk: stakes === 'Low' ? 'medium' : 'high',
      line: `“${obj1}. Given everything else on our plate, I don’t see how we can sign off on ${shortGoal} right now.”`,
      reason: `Primary anticipated pushback from ${counterpart}; tests whether you have accounted for real operational constraints.`,
      tacticId: 'tactical-empathy',
      responses: [
        {
          id: 'n1-1-1',
          tacticId: 'tactical-empathy',
          likelihood: 'likely',
          risk: 'low',
          line: `It sounds like "${shortObj1}" is the real constraint you need to protect. If we keep that guardrail intact, how could we phase in ${shortGoal}?`,
          reason: 'Validates their constraint first (tactical empathy), then shifts into joint problem-solving with a calibrated "How" question.',
          followUps: [
            {
              id: 'n1-1-1-1',
              likelihood: 'likely',
              risk: 'medium',
              line: `“Even with phasing, I’m worried we’ll lose momentum or look inconsistent once we start.”`,
              reason: 'Counterpart is testing execution credibility and internal perception rather than rejecting the goal outright.',
              tacticId: 'pilot-step',
              closers: [
                {
                  id: 'n1-1-1-1-1',
                  tacticId: 'pilot-step',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `Let’s run a 30-day milestone check: we document two measurable targets today, and if we hit them, ${shortGoal} locks in automatically.`,
                  reason: 'Shrinks perceived risk to a concrete, measurable pilot with an automatic trigger for your goal.',
                },
                {
                  id: 'n1-1-1-1-2',
                  tacticId: 'summary-verify',
                  likelihood: 'possible',
                  risk: 'low',
                  line: `To make this easy to defend internally, I’ll draft a one-page scorecard by tomorrow so you have clear criteria before we finalize Friday.`,
                  reason: 'Arms the counterpart with objective backing and secures a concrete date and owner.',
                },
              ],
            },
            {
              id: 'n1-1-1-2',
              likelihood: 'possible',
              risk: 'high',
              line: `“Honestly, I don’t have sole sign-off when "${shortObj1}" is in play — leadership will push back.”`,
              reason: 'Surfaces the hidden approval bottleneck so you can equip them to champion the ask upward.',
              tacticId: 'shared-criteria',
              closers: [
                {
                  id: 'n1-1-1-2-1',
                  tacticId: 'shared-criteria',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `What two proof points would leadership need to see? Let’s co-author a 5-line brief together and book a 15-minute review with them next week.`,
                  reason: 'Turns the counterpart into an ally by co-building the justification around shared executive criteria.',
                },
                {
                  id: 'n1-1-1-2-2',
                  tacticId: 'loss-aversion-pivot',
                  likelihood: 'possible',
                  risk: 'medium',
                  line: `Before we defer to leadership, let’s note the cost of waiting another cycle — putting that risk on the brief helps them prioritize this now.`,
                  reason: 'Calmly frames the status-quo cost so deferral is no longer treated as the "free" default option.',
                },
              ],
            },
          ],
        },
        {
          id: 'n1-1-2',
          tacticId: 'trade-off',
          likelihood: 'possible',
          risk: 'medium',
          line: `I hear you on "${shortObj1}". If I take on a clear deliverable or trade-off to offset that concern, could we commit to ${shortGoal} on a defined schedule?`,
          reason: 'Uses a structured give-and-get trade-off so any flexibility from you earns a concrete commitment toward your goal.',
          followUps: [
            {
              id: 'n1-1-2-1',
              likelihood: 'likely',
              risk: 'medium',
              line: `“What exact trade-off are you proposing, and how do I know it won’t slip later?”`,
              reason: 'They are now bargaining on terms — a strong buying signal that requires concrete specifics.',
              tacticId: 'anchor-range',
              closers: [
                {
                  id: 'n1-1-2-1-1',
                  tacticId: 'anchor-range',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `Here are two concrete options — both protect "${shortObj1}" while delivering ${shortGoal}. Which option fits your calendar better?`,
                  reason: 'Narrows the decision from "yes/no" to "Option A or Option B", keeping both above your walk-away floor.',
                },
                {
                  id: 'n1-1-2-1-2',
                  tacticId: 'summary-verify',
                  likelihood: 'possible',
                  risk: 'low',
                  line: `Let’s write both commitments into a short recap email right after this call — my deliverable on Monday, and your approval confirmation by Wednesday.`,
                  reason: 'Locks down mutual accountability in writing while goodwill is fresh.',
                },
              ],
            },
            {
              id: 'n1-1-2-2',
              likelihood: 'unlikely',
              risk: 'high',
              line: `“Even with a trade-off, I still want to punt this completely for a couple of months.”`,
              reason: 'Hard stall tactic — calls for a calm boundary and explicit cost-of-delay check.',
              tacticId: 'graceful-boundary',
              closers: [
                {
                  id: 'n1-1-2-2-1',
                  tacticId: 'graceful-boundary',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `I respect your timeline, and I also need clarity so I can plan responsibly. If today is a no, what exact date and metric will trigger a yes?`,
                  reason: 'Holds a respectful boundary without burning trust, turning a vague delay into a dated commitment.',
                },
                {
                  id: 'n1-1-2-2-2',
                  tacticId: 'calibrated-question',
                  likelihood: 'possible',
                  risk: 'medium',
                  line: `What would need to change between today and next month for you to feel confident saying yes to ${shortGoal}?`,
                  reason: 'Forces hidden decision criteria into the open before the meeting closes.',
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'n1-2',
      objection: obj2,
      shortObj: shortObj2,
      likelihood: extraObj ? 'possible' : 'possible',
      risk: stakes === 'High' ? 'high' : 'medium',
      line: `“${obj2}. Why should we prioritize ${shortGoal} ahead of our existing plan?”`,
      reason: `Secondary resistance angle from ${counterpart}; challenges urgency, fairness, or precedent.`,
      tacticId: 'labeling',
      responses: [
        {
          id: 'n1-2-1',
          tacticId: 'shared-criteria',
          likelihood: 'likely',
          risk: 'low',
          line: `It seems like fairness and clear standards matter a lot here. Can we measure ${shortGoal} against the same objective benchmarks we already use?`,
          reason: 'Combines emotion labeling with shared criteria so the decision feels principled rather than arbitrary.',
          followUps: [
            {
              id: 'n1-2-1-1',
              likelihood: 'likely',
              risk: 'medium',
              line: `“The benchmarks are fair, though some stakeholders might still feel we moved too fast.”`,
              reason: 'Political/optics hesitation — solvable by clarifying communication and sequencing.',
              tacticId: 'value-framing',
              closers: [
                {
                  id: 'n1-2-1-1-1',
                  tacticId: 'value-framing',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `Let’s frame the announcement around the shared outcomes everyone benefits from — I can share a draft message for your review by Thursday.`,
                  reason: 'Directly solves the optics concern and positions the counterpart to look thoughtful and decisive.',
                },
                {
                  id: 'n1-2-1-1-2',
                  tacticId: 'summary-verify',
                  likelihood: 'possible',
                  risk: 'low',
                  line: `Since we agree the criteria are met, let’s confirm the target effective date today and align on who we brief first.`,
                  reason: 'Converts agreement on principle into a confirmed timeline and stakeholder plan.',
                },
              ],
            },
            {
              id: 'n1-2-1-2',
              likelihood: 'possible',
              risk: 'high',
              line: extraObj
                ? `“Even if the criteria fit, there’s another hurdle: ${extraObj}.”`
                : `“I’m still skeptical that the evidence is strong enough to act this month.”`,
              reason: 'Raises a deeper evidentiary or secondary hurdle to test your preparedness.',
              tacticId: 'calibrated-question',
              closers: [
                {
                  id: 'n1-2-1-2-1',
                  tacticId: 'calibrated-question',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `Which single gap feels biggest to you right now? Let’s verify that piece first this week and reconvene next Tuesday with the facts in front of us.`,
                  reason: 'Isolates the final blocker instead of letting vague doubt derail the entire plan.',
                },
                {
                  id: 'n1-2-1-2-2',
                  tacticId: 'pilot-step',
                  likelihood: 'possible',
                  risk: 'low',
                  line: `Rather than debating projections, let’s run a small scoped test for two weeks so the results speak for themselves.`,
                  reason: 'Replaces speculation with low-risk empirical evidence.',
                },
              ],
            },
          ],
        },
        {
          id: 'n1-2-2',
          tacticId: 'loss-aversion-pivot',
          likelihood: 'possible',
          risk: 'medium',
          line: `I get why "${shortObj2}" gives you pause. At the same time, what happens to our core priorities if we leave ${shortGoal} unresolved for another quarter?`,
          reason: 'Rebalances the risk equation by surfacing the quiet cost of inaction alongside their stated objection.',
          followUps: [
            {
              id: 'n1-2-2-1',
              likelihood: 'likely',
              risk: 'medium',
              line: `“Fair point — waiting does create drag, I just don’t want to overcommit today.”`,
              reason: 'Counterpart acknowledges urgency and is looking for a safe, bounded yes.',
              tacticId: 'pilot-step',
              closers: [
                {
                  id: 'n1-2-2-1-1',
                  tacticId: 'pilot-step',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `Let’s approve Phase 1 today with a hard check-in in 14 days — enough to stop the drag without locking you into an open-ended commitment.`,
                  reason: 'Gives them a safe, reversible first step that starts momentum immediately.',
                },
                {
                  id: 'n1-2-2-1-2',
                  tacticId: 'trade-off',
                  likelihood: 'possible',
                  risk: 'low',
                  line: `To keep your risk capped, let’s pair this approval with a clear pause clause if our agreed KPI isn’t trending up by the midpoint.`,
                  reason: 'Neutralizes fear of overcommitment through an explicit guardrail.',
                },
              ],
            },
            {
              id: 'n1-2-2-2',
              likelihood: 'unlikely',
              risk: 'high',
              line: `“I hear the risk, but I’m still holding firm — we cannot make this change right now.”`,
              reason: 'Firm refusal — requires preserving dignity, clarifying boundaries, and keeping the door open on clear terms.',
              tacticId: 'mirroring',
              closers: [
                {
                  id: 'n1-2-2-2-1',
                  tacticId: 'graceful-boundary',
                  likelihood: 'likely',
                  risk: 'low',
                  line: `Understood — I appreciate your candor. Let’s agree today on the exact review date and criteria so I know how to prioritize my next 60 days.`,
                  reason: 'Maintains composure and leaves with concrete expectations instead of resentment or ambiguity.',
                },
                {
                  id: 'n1-2-2-2-2',
                  tacticId: 'summary-verify',
                  likelihood: 'possible',
                  risk: 'low',
                  line: `Thank you for being direct. I’ll follow up with a short summary of what we agreed to revisit next cycle and what stays unchanged for now.`,
                  reason: 'Documents the outcome cleanly so future conversations build on an agreed baseline.',
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  for (const l2 of level2Specs) {
    addNode({
      id: l2.id,
      parentId: rootId,
      depth: 2,
      speaker: 'them',
      line: l2.line,
      reason: l2.reason,
      tacticId: l2.tacticId,
      likelihood: l2.likelihood,
      risk: l2.risk,
    });

    for (const l3 of l2.responses) {
      addNode({
        id: l3.id,
        parentId: l2.id,
        depth: 3,
        speaker: 'me',
        line: l3.line,
        reason: l3.reason,
        tacticId: l3.tacticId,
        likelihood: l3.likelihood,
        risk: l3.risk,
      });

      for (const l4 of l3.followUps) {
        addNode({
          id: l4.id,
          parentId: l3.id,
          depth: 4,
          speaker: 'them',
          line: l4.line,
          reason: l4.reason,
          tacticId: l4.tacticId,
          likelihood: l4.likelihood,
          risk: l4.risk,
        });

        for (const l5 of l4.closers) {
          addNode({
            id: l5.id,
            parentId: l4.id,
            depth: 5,
            speaker: 'me',
            line: l5.line,
            reason: l5.reason,
            tacticId: l5.tacticId,
            likelihood: l5.likelihood,
            risk: l5.risk,
          });
        }
      }
    }
  }

  const now = new Date().toISOString();
  const planId = rawInput.id || generateId('plan');

  return {
    id: planId,
    createdAt: now,
    updatedAt: now,
    setup: {
      title,
      goal,
      counterpart,
      tone,
      stakes,
      objections: rawObjections.length ? rawObjections : [obj1, obj2],
    },
    rootId,
    nodes,
    collapsedNodeIds: [],
    rehearsal: {
      visitedNodeIds: [],
      completedLeafIds: [],
      sessions: 0,
      lastRunAt: null,
    },
    ownership: {
      ownerDeviceId: ownerMeta.deviceId || 'local',
      ownerDeviceName: ownerMeta.deviceName || 'This Device',
      source: 'local',
      receivedFromDeviceId: null,
      receivedFromDeviceName: null,
    },
    sharing: {
      enabled: false,
      allowedPeerIds: [],
    },
  };
}

export function createDefaultSamplePlan(ownerMeta = {}) {
  const sample = WORKED_PRESETS[0];
  return generateConversationPlan(
    {
      ...sample,
      id: 'sample-comp-review',
    },
    ownerMeta,
  );
}
