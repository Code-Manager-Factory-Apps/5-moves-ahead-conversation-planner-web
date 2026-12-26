import {
  SCHEMA_VERSION,
  STAKES_LEVELS,
  TONES,
  createId,
  migratePlan,
} from '../../shared/schema.js';
import { TACTICS, getTactic } from '../../shared/tactics.js';

const VALID_TACTIC_IDS = new Set(TACTICS.map((t) => t.id));

function cleanText(value, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized || fallback;
}

function truncatePhrase(text, maxLen = 72) {
  const cleaned = cleanText(text);
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function lowercaseFirst(text) {
  const cleaned = cleanText(text);
  if (!cleaned) return '';
  if (/^[A-Z]{2,}/.test(cleaned)) return cleaned;
  return cleaned.charAt(0).toLowerCase() + cleaned.slice(1);
}

function extractContextClause(context) {
  const cleaned = cleanText(context);
  if (!cleaned) return '';
  const firstSentence = cleaned.split(/[.!?]/)[0].trim();
  return truncatePhrase(firstSentence || cleaned, 90);
}

function classifyObjection(objectionText) {
  const lower = cleanText(objectionText).toLowerCase();
  if (/budget|cost|price|fee|expensive|money|freeze|frozen|discount|afford|rate|spend/.test(lower)) {
    return 'budget';
  }
  if (/time|timing|later|quarter|delay|busy|bandwidth|schedule|deadline|rush|wait|soon/.test(lower)) {
    return 'timing';
  }
  if (/approv|boss|board|team|precedent|risk|policy|legal|trust|ready|sign-off|committee|stakeholder/.test(lower)) {
    return 'authority';
  }
  return 'scope';
}

function safeTacticId(preferredId, fallbackId = 'reframe') {
  const preferred = getTactic(preferredId);
  if (preferred) return preferred.id;
  const fallback = getTactic(fallbackId);
  if (fallback) return fallback.id;
  return TACTICS[0]?.id || 'tactical-empathy';
}

function tonePrefix(tone, counterpart) {
  switch (tone) {
    case 'firm':
      return `${counterpart}, I want to be direct about what we need here:`;
    case 'formal':
      return `Thank you for making time, ${counterpart}. My objective today is clear:`;
    case 'informal':
      return `Hey ${counterpart}, here is what I am hoping we can land on today:`;
    case 'friendly':
    default:
      return `Thanks for sitting down with me, ${counterpart}. I would love to find a path where we can`;
  }
}

function toneBridge(tone) {
  switch (tone) {
    case 'firm':
      return 'Here is where I stand:';
    case 'formal':
      return 'To address that directly:';
    case 'informal':
      return 'Totally hear you on that —';
    case 'friendly':
    default:
      return 'I appreciate you raising that —';
  }
}

function normalizeSetup(rawSetup = {}) {
  const title = cleanText(rawSetup.title, 'Conversation Plan');
  const goal = cleanText(rawSetup.goal, 'Reach a clear, mutually workable agreement');
  const counterpart = cleanText(rawSetup.counterpart, 'Counterpart');
  const context = cleanText(rawSetup.context, '');
  const tone = TONES.includes(rawSetup.tone) ? rawSetup.tone : 'friendly';
  const stakes = STAKES_LEVELS.includes(rawSetup.stakes) ? rawSetup.stakes : 'medium';
  const stakesNote = cleanText(rawSetup.stakesNote, '');

  const rawObjections = Array.isArray(rawSetup.objections)
    ? rawSetup.objections.map((o) => cleanText(o)).filter(Boolean)
    : [];

  const objections = [...rawObjections];
  if (objections.length === 0) {
    objections.push(
      `We do not have the budget or resources to ${lowercaseFirst(truncatePhrase(goal, 60))} right now`,
      `The timing feels too tight given our current commitments`
    );
  } else if (objections.length === 1) {
    const firstKind = classifyObjection(objections[0]);
    if (firstKind === 'budget') {
      objections.push('Approving this right now could set an awkward precedent for other teams');
    } else {
      objections.push('We need stronger proof of upside before committing to this now');
    }
  }

  return {
    title,
    goal,
    counterpart,
    context,
    tone,
    stakes,
    stakesNote,
    objections,
  };
}

function buildOpeningNode(setup) {
  const contextClause = extractContextClause(setup.context);
  const goalPhrase = lowercaseFirst(truncatePhrase(setup.goal, 110));
  const stakesTail = setup.stakesNote
    ? ` Especially since ${lowercaseFirst(truncatePhrase(setup.stakesNote, 80))}.`
    : (setup.stakes === 'high' || setup.stakes === 'critical')
      ? ' Getting this right matters for both of our priorities this cycle.'
      : '';

  const contextPart = contextClause
    ? ` Given ${lowercaseFirst(contextClause)},`
    : '';

  const prefix = tonePrefix(setup.tone, setup.counterpart);
  const line = setup.tone === 'friendly'
    ? `${prefix} ${goalPhrase}.${contextPart} I brought a couple of concrete options so we can shape this together.${stakesTail}`.replace(/\s+/g, ' ').trim()
    : `${prefix} ${goalPhrase}.${contextPart} Let us walk through the options and see what works best.${stakesTail}`.replace(/\s+/g, ' ').trim();

  return {
    label: 'Opening: Frame the Goal',
    line,
    reason: 'Sets a clear anchor around your goal while grounding the conversation in shared context.',
    tacticId: setup.tone === 'formal' ? safeTacticId('mutual_criteria') : safeTacticId('anchor'),
    likelihood: 'likely',
    riskLevel: 'low',
  };
}

function buildObjectionNode(setup, objection, index) {
  const kind = classifyObjection(objection);
  const shortObj = truncatePhrase(objection, 46);
  const goalShort = lowercaseFirst(truncatePhrase(setup.goal, 55));

  let line = '';
  let reason = '';
  let tacticId = 'mirror_label';

  if (kind === 'budget') {
    line = `"${cleanText(objection)}." Honestly, with current cost pressure, I do not see how we approve ${goalShort} as proposed.`;
    reason = 'Tests whether the constraint is a hard ceiling or a framing/timing issue you can trade around.';
    tacticId = 'mirror_label';
  } else if (kind === 'timing') {
    line = `"${cleanText(objection)}." Can we pause on ${goalShort} until the next cycle when things are calmer?`;
    reason = 'Pushes the decision into the future; requires surfacing the cost of waiting or proposing a small first step.';
    tacticId = 'calibrated_question';
  } else if (kind === 'authority') {
    line = `"${cleanText(objection)}." Even if I like the direction, getting sign-off without a clear precedent will be tough.`;
    reason = 'Signals internal or political risk that needs objective criteria and low-friction proof.';
    tacticId = 'acknowledge_pivot';
  } else {
    line = `"${cleanText(objection)}." I am not convinced this version of ${goalShort} solves our immediate priority.`;
    reason = 'Challenges perceived value; an opening to anchor on outcomes they already care about.';
    tacticId = 'reframe';
  }

  return {
    label: `Objection ${index + 1}: ${shortObj}`,
    line,
    reason,
    tacticId: safeTacticId(tacticId),
    likelihood: index === 0 ? 'likely' : 'neutral',
    riskLevel: (index === 0 || setup.stakes === 'high' || setup.stakes === 'critical') ? 'high' : 'medium',
  };
}

function buildCounterMoves(setup, objection) {
  const kind = classifyObjection(objection);
  const bridge = toneBridge(setup.tone);
  const goalShort = lowercaseFirst(truncatePhrase(setup.goal, 70));
  const objShort = lowercaseFirst(truncatePhrase(objection, 65));
  const contextClause = extractContextClause(setup.context);
  const contextRef = contextClause ? ` Considering ${lowercaseFirst(contextClause)},` : '';

  if (kind === 'budget') {
    return [
      {
        label: 'Reframe Value vs. Cost',
        line: `${bridge} if we focus on ${objShort} alone, it looks like pure cost.${contextRef} What if we measure this against the upside of ${goalShort}?`,
        reason: 'Shifts the conversation from sticker price to net return and measurable impact.',
        tacticId: safeTacticId('reframe'),
        likelihood: 'likely',
        riskLevel: 'low',
      },
      {
        label: 'Propose Conditional Trade',
        line: `${bridge} I hear the constraint around ${objShort}. If we structure a phased rollout toward ${goalShort}, could we lock in the core commitment today?`,
        reason: 'Protects your core goal by pairing flexibility on structure with a concrete commitment.',
        tacticId: safeTacticId('conditional_trade'),
        likelihood: 'neutral',
        riskLevel: 'medium',
      },
    ];
  }

  if (kind === 'timing') {
    return [
      {
        label: 'Calibrated Constraint Question',
        line: `${bridge} ${objShort} is a real factor.${contextRef} What would need to be true this month for a small first step toward ${goalShort} to feel safe?`,
        reason: 'Invites the counterpart to co-design a workable timeline instead of defaulting to a flat delay.',
        tacticId: safeTacticId('calibrated_question'),
        likelihood: 'likely',
        riskLevel: 'low',
      },
      {
        label: 'Offer Small Concession Pilot',
        line: `${bridge} rather than waiting a full cycle, what if we trim the initial scope and run a 30-day pilot toward ${goalShort}?`,
        reason: 'Lowers perceived urgency risk with a bounded trial while keeping momentum alive.',
        tacticId: safeTacticId('small_concession'),
        likelihood: 'neutral',
        riskLevel: 'medium',
      },
    ];
  }

  if (kind === 'authority') {
    return [
      {
        label: 'Acknowledge & Pivot to Criteria',
        line: `${bridge} protecting stakeholder alignment around ${objShort} makes sense.${contextRef} Can we agree on two objective criteria that would make ${goalShort} easy to defend?`,
        reason: 'Validates their political reality while steering toward shared, objective standards.',
        tacticId: safeTacticId('acknowledge_pivot'),
        likelihood: 'likely',
        riskLevel: 'low',
      },
      {
        label: 'Back with Concrete Evidence',
        line: `${bridge} to make the case easier internally, here is the specific track record supporting ${goalShort} despite ${objShort}.`,
        reason: 'Arms your counterpart with verifiable proof they can carry into their own approval room.',
        tacticId: safeTacticId('evidence'),
        likelihood: 'neutral',
        riskLevel: 'medium',
      },
    ];
  }

  return [
    {
      label: 'Label & Surface Real Priority',
      line: `${bridge} it sounds like ${objShort} is the main hurdle.${contextRef} Which part of ${goalShort} feels furthest from what you need right now?`,
      reason: 'Surfaces the exact sticking point without triggering defensiveness.',
      tacticId: safeTacticId('mirror_label'),
      likelihood: 'likely',
      riskLevel: 'low',
    },
    {
      label: 'Anchor on Mutual Criteria',
      line: `${bridge} let us step back and look at our shared benchmarks before deciding on ${goalShort} around ${objShort}.`,
      reason: 'Re-centers the debate on neutral standards rather than competing opinions.',
      tacticId: safeTacticId('mutual_criteria'),
      likelihood: 'neutral',
      riskLevel: 'medium',
    },
  ];
}

function buildFollowUps(setup, objection, counterMove) {
  const kind = classifyObjection(objection);
  const goalShort = lowercaseFirst(truncatePhrase(setup.goal, 60));
  const objShort = lowercaseFirst(truncatePhrase(objection, 55));

  const detailByKind = {
    budget: 'show how the numbers hold up within this quarter',
    timing: 'keep implementation light for our team this month',
    authority: 'give leadership a clean one-page justification',
    scope: 'prove this delivers on our top metric first',
  }[kind];

  return [
    {
      label: 'Cautious Openness',
      line: `That is fairer than I expected, ${setup.counterpart === 'Counterpart' ? 'though' : 'but'} I still need to see how we ${detailByKind} before I commit.`,
      reason: 'Signals willingness to deal if you make the next step concrete and low-friction.',
      tacticId: safeTacticId('calibrated_question'),
      likelihood: 'likely',
      riskLevel: 'low',
    },
    {
      label: 'Harder Pushback',
      line: `I hear your point on ${lowercaseFirst(truncatePhrase(counterMove.label, 36))}, but ${objShort} still makes ${goalShort} hard to sign off on today.`,
      reason: 'Tests your resolve; requires either a sharper trade-off or a calm boundary.',
      tacticId: safeTacticId('take_away'),
      likelihood: 'unlikely',
      riskLevel: 'high',
    },
  ];
}

function buildClosingMoves(setup, objection, followUpIndex) {
  const goalShort = lowercaseFirst(truncatePhrase(setup.goal, 65));
  const bridge = toneBridge(setup.tone);
  const boundaryNote = setup.stakesNote
    ? ` because ${lowercaseFirst(truncatePhrase(setup.stakesNote, 70))}`
    : '';

  if (followUpIndex === 0) {
    return [
      {
        label: 'Trial Close with Next Step',
        line: `${bridge} if I send a concise breakdown showing how we hit ${goalShort} cleanly, can we pencil in a decision by Thursday?`,
        reason: 'Converts cautious interest into a specific owner, deliverable, and decision date.',
        tacticId: safeTacticId('trial_close'),
        likelihood: 'likely',
        riskLevel: 'low',
      },
      {
        label: 'Conditional Trade-Off',
        line: `${bridge} I can adjust the pacing to ease ${lowercaseFirst(truncatePhrase(objection, 45))}, provided we confirm ${goalShort} as the target.`,
        reason: 'Trades a manageable concession for explicit alignment on your primary outcome.',
        tacticId: safeTacticId('conditional_trade'),
        likelihood: 'neutral',
        riskLevel: 'medium',
      },
    ];
  }

  return [
    {
      label: 'Principled Take-Away',
      line: `${bridge} if ${goalShort} is not realistic right now, I would rather pause cleanly than force a weak compromise${boundaryNote}.`,
      reason: 'Removes pressure and tests whether they value the deal enough to re-engage.',
      tacticId: safeTacticId('take_away'),
      likelihood: 'neutral',
      riskLevel: 'medium',
    },
    {
      label: 'Clear Walk-Away Boundary',
      line: `I respect your constraints, ${setup.counterpart}. Below this threshold I cannot move forward${boundaryNote}, so let us revisit only if the criteria shift.`,
      reason: 'Protects your floor calmly without burning the relationship.',
      tacticId: safeTacticId('walk_away'),
      likelihood: 'unlikely',
      riskLevel: 'high',
    },
  ];
}

function buildFinalOutcomes(setup, closingMove) {
  const goalShort = lowercaseFirst(truncatePhrase(setup.goal, 60));
  const isBoundary = closingMove.tacticId === 'graceful-boundary'
    || closingMove.tacticId === 'loss-aversion-pivot'
    || closingMove.tacticId === 'walk_away'
    || closingMove.tacticId === 'take_away';

  if (isBoundary) {
    return [
      {
        label: 'Re-engagement Counter',
        line: `Wait — before we table this, what is the smallest version of ${goalShort} that would still work on your side?`,
        reason: 'Calm boundaries often prompt the counterpart to reveal hidden flexibility.',
        tacticId: safeTacticId('calibrated_question'),
        likelihood: 'neutral',
        riskLevel: 'medium',
      },
      {
        label: 'Respectful Deferral',
        line: `Understood. Let us hold off for now and reconnect next month if our constraints open up.`,
        reason: 'Preserves goodwill and leaves the door open without conceding your floor.',
        tacticId: safeTacticId('walk_away'),
        likelihood: 'unlikely',
        riskLevel: 'high',
      },
    ];
  }

  return [
    {
      label: 'Agreement & Commitment',
      line: `That works. Send the summary over today and we will confirm ${goalShort} on Thursday.`,
      reason: 'Locks in mutual commitment with a clear handoff and timeline.',
      tacticId: safeTacticId('trial_close'),
      likelihood: 'likely',
      riskLevel: 'low',
    },
    {
      label: 'Conditional Review Window',
      line: `I cannot give a final yes right this minute, but send the brief and I will review it with the team by Friday.`,
      reason: 'Keeps momentum alive with a firm follow-up checkpoint instead of an open-ended stall.',
      tacticId: safeTacticId('mutual_criteria'),
      likelihood: 'neutral',
      riskLevel: 'medium',
    },
  ];
}

export function generateTreeFromSetup(rawSetup, opts = {}) {
  const setup = normalizeSetup(rawSetup);
  const now = new Date().toISOString();
  const planId = cleanText(opts.planId, '') || createId('plan');

  const nodes = {};

  function addNode(parentId, depth, speaker, spec) {
    const id = createId('node');
    const tactic = getTactic(spec.tacticId);
    const node = {
      id,
      parentId,
      depth,
      speaker,
      label: cleanText(spec.label, `Move ${depth + 1}`),
      line: cleanText(spec.line, 'State your position clearly.'),
      reason: cleanText(spec.reason, 'Advances the conversation constructively.'),
      tacticId: tactic ? tactic.id : safeTacticId(spec.tacticId),
      likelihood: spec.likelihood || 'neutral',
      riskLevel: spec.riskLevel || 'medium',
      collapsed: false,
      rehearsedCount: 0,
      childIds: [],
    };
    nodes[id] = node;
    if (parentId && nodes[parentId]) {
      nodes[parentId].childIds.push(id);
    }
    return node;
  }

  // Depth 0: My Opening Move
  const rootNode = addNode(null, 0, 'me', buildOpeningNode(setup));

  // Depth 1: Their Objections (one branch per objection, >= 2)
  setup.objections.forEach((objection, objIdx) => {
    const d1 = addNode(rootNode.id, 1, 'them', buildObjectionNode(setup, objection, objIdx));

    // Depth 2: My Counter-Moves (2 branches)
    const counterMoves = buildCounterMoves(setup, objection);
    counterMoves.forEach((counterSpec) => {
      const d2 = addNode(d1.id, 2, 'me', counterSpec);

      // Depth 3: Their Follow-Ups (2 branches)
      const followUps = buildFollowUps(setup, objection, counterSpec);
      followUps.forEach((followSpec, followIdx) => {
        const d3 = addNode(d2.id, 3, 'them', followSpec);

        // Depth 4: My Closing / Boundary Moves (2 branches)
        const closingMoves = buildClosingMoves(setup, objection, followIdx);
        closingMoves.forEach((closeSpec) => {
          const d4 = addNode(d3.id, 4, 'me', closeSpec);

          // Depth 5: Their Final Reactions / Outcomes (2 leaf branches)
          const outcomes = buildFinalOutcomes(setup, closeSpec);
          outcomes.forEach((outcomeSpec) => {
            addNode(d4.id, 5, 'them', outcomeSpec);
          });
        });
      });
    });
  });

  const plan = {
    id: planId,
    schemaVersion: SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    sharedFrom: null,
    setup,
    rootId: rootNode.id,
    nodes,
  };

  return migratePlan(plan);
}

export function generateSuggestedChildNode(plan, parentNode, tacticId) {
  const setup = normalizeSetup(plan?.setup || {});
  const tactic = getTactic(tacticId) || getTactic('reframe');
  const nextDepth = Math.min(5, (Number(parentNode?.depth) || 0) + 1);
  const nextSpeaker = parentNode?.speaker === 'me' ? 'them' : 'me';
  const goalShort = lowercaseFirst(truncatePhrase(setup.goal, 65));
  const parentSnippet = truncatePhrase(parentNode?.line || parentNode?.label || '', 55);
  const bridge = toneBridge(setup.tone);

  if (nextSpeaker === 'them') {
    return {
      parentId: parentNode?.id || null,
      depth: nextDepth,
      speaker: 'them',
      label: `${setup.counterpart}: ${tactic.name} Response`,
      line: `Following up on "${parentSnippet}", ${setup.counterpart === 'Counterpart' ? 'I' : 'we'} still need clarity on how ${goalShort} fits our constraints.`,
      reason: `Models a realistic counterpart reaction to test your ${tactic.name.toLowerCase()} move.`,
      tacticId: tactic.id,
      likelihood: 'neutral',
      riskLevel: 'medium',
    };
  }

  const stem = cleanText(tactic.exampleStem || tactic.exampleLine, '');
  const stemPart = stem ? ` ${stem}` : '';

  return {
    parentId: parentNode?.id || null,
    depth: nextDepth,
    speaker: 'me',
    label: `${tactic.name}: ${truncatePhrase(setup.goal, 32)}`,
    line: `${bridge} to move toward ${goalShort} after "${parentSnippet}",${stemPart || ' let us align on concrete next steps.'}`.replace(/\s+/g, ' ').trim(),
    reason: tactic.shortDesc || tactic.summary || `Applies ${tactic.name} to advance toward your goal.`,
    tacticId: tactic.id,
    likelihood: 'neutral',
    riskLevel: 'low',
  };
}
