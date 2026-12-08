/**
 * Plan mode: the agent investigates and writes a plan, but changes nothing. The plan comes back as
 * its reply; the user approves it in chat ("Start on this plan") and the next turn runs normally.
 *
 *   Claude  SDK permissionMode 'plan' + our policy denies edits / non-trivial commands; ExitPlanMode
 *           is answered with "stop and present the plan" so the plan lands in the chat, not a dialog.
 *   Codex   read-only sandbox + the instructions below at the top of the prompt.
 *   Others  the instructions below as system prompt.
 */

export const PLAN_INSTRUCTIONS = [
  'PLAN MODE. The user wants a plan before any change is made.',
  'Investigate as needed (reading files and read-only commands are fine), but do NOT edit files, run commands that change anything, or start the work.',
  'Reply with a concise, concrete plan: the goal, the steps in order, the files you expect to touch, and anything you need the user to decide.',
  'End your turn after the plan. The user will approve it in the chat.',
].join('\n');

/** What Claude is told when it calls ExitPlanMode (we keep plan approval in the chat). */
export const EXIT_PLAN_REPLY =
  'The user reviews plans in the chat, not in a dialog. Do not call ExitPlanMode again. End your turn now with the complete plan as your reply.';
