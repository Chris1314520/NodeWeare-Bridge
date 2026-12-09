/**
 * One chat line, in the iOS app's WeChat-like shape: your messages are blue bubbles on the right,
 * agent replies are surface bubbles on the left under the agent's avatar, with the tool steps folded above.
 * Any finished message can be quoted; a quoted reply shows the original above your text.
 * Roundtable replies carry their round, and a "nothing to add" pass folds into one quiet line.
 * v4.1: your messages show their attachments, @files, command and plan-mode tags; agent replies show
 * their to-do list, sub-agents, compactions, quota stop, and — for the newest plan — approve buttons.
 */
import React from 'react';
import { Hourglass, Quote } from 'lucide-react';
import { format, type Dict, type Lang } from '../../lib/i18n';
import { Markdown } from '../../lib/markdown';
import { formatTime } from '../../state/settings';
import type { ChatMessage, ConversationMember, Settings } from '../../types';
import { AgentMark } from '../primitives';
import { ToolCapsule } from './ToolCapsule';
import { CheckpointAction, EditCards } from './message/EditActions';
import { MessageAttachments, MessageRefs } from './message/MessageAttachments';
import { PlanActions } from './message/PlanActions';
import { CompactNotices, SubagentList, TodoCard } from './message/TurnProgress';

function StatusTag({ msg, t }: { msg: ChatMessage; t: Dict }) {
  const map: Partial<Record<ChatMessage['status'], [string, string]>> = {
    awaiting_approval: [t.awaiting, 'tag-redline'],
    blocked: [t.blocked, 'tag-redline'],
    stopped: [t.stopped, 'tag-muted'],
    error: [t.error, 'tag-redline'],
  };
  // A quota stop is explained under the reply and in the banner, not as a red "error".
  if (msg.status === 'error' && msg.meta?.rateLimit?.status === 'rejected') return null;
  const hit = map[msg.status];
  return hit ? <span className={`tag ${hit[1]}`}>{hit[0]}</span> : null;
}

/** The message a human reply quotes, shown inside the bubble. */
function QuotedRef({ quoted, t }: { quoted: ChatMessage | null | undefined; t: Dict }) {
  return (
    <span className="quote-ref">
      {quoted ? (
        <>
          <strong>{quoted.senderName}</strong>
          <span>{quoted.content.replace(/\s+/g, ' ').slice(0, 120) || '…'}</span>
        </>
      ) : (
        <span>{t.quotedMissing}</span>
      )}
    </span>
  );
}

type QuoteAction = (conversationId: string, messageId: string) => void;

function QuoteButton({ msg, label, onQuote }: { msg: ChatMessage; label: string; onQuote: QuoteAction }) {
  if (msg.status === 'streaming' || msg.status === 'awaiting_approval' || !msg.content) return null;
  return (
    <button type="button" className="line-action" aria-label={label} title={label} onClick={() => onQuote(msg.conversationId, msg.id)}>
      <Quote size={12} strokeWidth={2} />
    </button>
  );
}

function Typing({ label }: { label: string }) {
  return (
    <div className="thinking" aria-label={label}>
      <span />
      <span />
      <span />
    </div>
  );
}

// Keep the memoized row independent of unrelated workspace updates.
export const MessageBubble = React.memo(function MessageBubble({
  msg,
  member,
  me,
  t,
  lang,
  timeFormat,
  hideUntilDone,
  onQuote,
  quoted,
  latest = false,
}: {
  msg: ChatMessage;
  member?: ConversationMember;
  me: string;
  t: Dict;
  lang: Lang;
  timeFormat: Settings['chat.timeFormat'];
  hideUntilDone: boolean;
  onQuote: QuoteAction;
  /** For human replies: the message being quoted (null = no longer loaded / deleted). */
  quoted?: ChatMessage | null;
  /** The newest message of the conversation (plan approval only shows there). */
  latest?: boolean;
}) {
  const time = formatTime(msg.createdAt, timeFormat, lang);

  if (msg.senderType === 'system') {
    return (
      <div className="line line-system">
        <span>{msg.content}</span>
      </div>
    );
  }

  if (msg.senderType === 'human') {
    const meta = msg.meta || {};
    return (
      <div className="line line-human">
        <div className="line-col">
          {meta.attachments?.length ? <MessageAttachments items={meta.attachments} /> : null}
          <div className="bubble bubble-human">
            {msg.replyToId && <QuotedRef quoted={quoted} t={t} />}
            {msg.content}
          </div>
          {meta.refs?.length ? <MessageRefs refs={meta.refs} /> : null}
          <span className="line-foot">
            {meta.plan && <span className="tag tag-plan">{t.planSentTag}</span>}
            {meta.command && <span className="tag tag-muted">{format(t.commandTag, { name: meta.command })}</span>}
            {meta.auto && <span className="tag tag-muted">{t.autoSentTag}</span>}
            <QuoteButton msg={msg} label={t.quote} onQuote={onQuote} />
            <span className="line-time">{time}</span>
          </span>
        </div>
        <span className="me-avatar is-optional-avatar" aria-hidden>
          {(me || t.navMe).trim().slice(0, 1).toUpperCase()}
        </span>
      </div>
    );
  }

  const fallbackAgent = member || { provider: 'simulator', name: msg.senderName, origin: 'local' as const };
  if (msg.meta?.passed) {
    return (
      <div className="line line-pass">
        <AgentMark agent={fallbackAgent} size={20} optional />
        <span>{format(t.passedLine, { name: member?.name || msg.senderName })}</span>
        {msg.meta.round ? <span className="tag tag-muted">{format(t.roundTag, { n: msg.meta.round })}</span> : null}
      </div>
    );
  }

  const streaming = msg.status === 'streaming';
  const tools = msg.meta?.tools || [];
  const todos = msg.meta?.todos || [];
  const subagents = msg.meta?.subagents || [];
  const quotaStop = msg.meta?.rateLimit?.status === 'rejected' && msg.status === 'error';
  const isPlan = Boolean(msg.meta?.plan) && msg.status === 'done';
  return (
    <div className={`line line-agent status-${msg.status}`}>
      <AgentMark agent={fallbackAgent} size={34} status={streaming ? 'busy' : null} optional />
      <div className="line-col">
        <div className="line-meta">
          <span className="line-name">{member?.name || msg.senderName}</span>
          {member?.origin === 'remote' && <span className="line-host">{member.hostName}</span>}
          {msg.meta?.round ? (
            <span className="tag tag-muted">{format(t.roundTag, { n: msg.meta.round })}</span>
          ) : msg.hopCount > 0 ? (
            <span className="tag tag-muted">{format(t.hop, { n: msg.hopCount })}</span>
          ) : null}
          <StatusTag msg={msg} t={t} />
          <span className="line-time">{time}</span>
          <QuoteButton msg={msg} label={t.quote} onQuote={onQuote} />
        </div>
        {todos.length > 0 && <TodoCard todos={todos} live={streaming} />}
        {subagents.length > 0 && <SubagentList runs={subagents} />}
        {tools.length > 0 && <ToolCapsule tools={tools} conversationId={msg.conversationId} />}
        {msg.meta?.compactions?.length ? <CompactNotices items={msg.meta.compactions} /> : null}
        {msg.content && !hideUntilDone ? (
          <div className={`bubble bubble-agent ${streaming ? 'is-streaming' : ''} ${isPlan ? 'is-plan' : ''}`}>
            {isPlan && <span className="plan-badge">{t.planCardTitle}</span>}
            {msg.status === 'awaiting_approval' || msg.status === 'blocked' ? <p>{msg.content}</p> : <Markdown text={msg.content} />}
          </div>
        ) : streaming ? (
          <div className="bubble bubble-agent is-typing">
            <Typing label={t.working} />
          </div>
        ) : null}
        {quotaStop && (
          <div className="quota-inline">
            <Hourglass size={13} strokeWidth={2} />
            {t.quotaInline}
          </div>
        )}
        {tools.length > 0 && <EditCards msg={msg} />}
        {msg.meta?.checkpoint && <CheckpointAction msg={msg} />}
        {isPlan && latest && <PlanActions conversationId={msg.conversationId} />}
      </div>
    </div>
  );
});
