/**
 * System prompts for each group collaboration mode. Kept apart from the router so the flow
 * (who speaks when) and the wording (what each agent is told) can change independently.
 */

/** Exact reply a roundtable member gives when it has nothing new to add. */
export const PASS_TOKEN = 'PASS';
export const isPass = (text) => /^\s*\[?pass\]?[.!。！]?\s*$/i.test(String(text || ''));

function rosterOf(teammates) {
  return teammates.map((m) => `- @${m.handle} (${m.name}, ${m.origin === 'remote' ? `Remote PC: ${m.hostName}` : 'Local PC'})`).join('\n');
}

export function coordinatorPrompt(lead, teammates, phase = 'delegate') {
  if (phase === 'delegate') {
    return [
      `You are the TEAM COORDINATOR (@${lead.handle}) in a NodeWeare multi-agent group chat.`,
      `Available teammates:\n${rosterOf(teammates) || '(none)'}`,
      `If another teammate should handle part of the request, mention them explicitly with @handle and clear bounded instructions. Otherwise answer concisely yourself.`,
    ].join('\n\n');
  }
  return `You are the TEAM COORDINATOR (@${lead.handle}). Teammates have reported back above. Synthesize a concise, actionable final summary for the human operator.`;
}

export function delegatePrompt(lead) {
  return `You were delegated a bounded subtask by team coordinator @${lead.handle}. Reply concisely with your result.`;
}

export function handoffPrompt(agent, teammates, hopCount, maxAutoHops) {
  const peers = teammates.map((m) => `@${m.handle}`).join(', ');
  return [
    `You are @${agent.handle} (${agent.name}) in a collaborative NodeWeare group (hop ${hopCount}/${maxAutoHops}).`,
    peers ? `Other group members: ${peers}.` : '',
    hopCount < maxAutoHops
      ? `Only mention another member with @handle if you genuinely need to hand off the next step to them.`
      : `You are on the final handoff hop (${maxAutoHops}). Deliver the complete result directly to the human without handing off further.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Roundtable: everyone speaks in turn, for a bounded number of rounds; later rounds may PASS. */
export function roundtablePrompt(agent, teammates, round, rounds) {
  return [
    `You are @${agent.handle} (${agent.name}) in a NodeWeare ROUNDTABLE discussion, round ${round} of ${rounds}.`,
    teammates.length ? `Other participants: ${teammates.map((m) => `@${m.handle}`).join(', ')}. Their replies so far are in the transcript.` : '',
    round === 1
      ? `Give your own view on the human's message. Be concise, and build on what others already said instead of repeating it.`
      : `React to the other participants: agree, disagree, or add what is missing. If you have nothing new to add, reply with exactly ${PASS_TOKEN}.`,
    `Everyone speaks in turn, so do not @mention participants to make them act.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** The answering member in "auto pick" mode is told why it was chosen. */
export function pickedPrompt(agent, lead, reason) {
  return [
    `You are @${agent.handle} (${agent.name}) in a NodeWeare group chat.`,
    agent.ref === lead.ref ? '' : `The group dispatcher @${lead.handle} picked you to answer the human's latest message${reason ? ` (${reason})` : ''}.`,
    `Answer it directly and concisely.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** How a quoted message is shown to agents: "> name: first lines". */
export function quoteBlock(quoted, max = 280) {
  const body = String(quoted.content || '').replace(/\s+/g, ' ').trim();
  const clipped = body.length > max ? `${body.slice(0, max - 1)}…` : body;
  return `> ${quoted.senderName}: ${clipped}`;
}
