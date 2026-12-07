/**
 * One chat line, in the iOS app's WeChat-like shape: your messages are blue bubbles on the right,
 * agent replies are surface bubbles on the left under the agent's avatar, with the tool steps folded above.
 * Any finished message can be quoted; a quoted reply shows the original above your text.
 * Roundtable replies carry their round, and a "nothing to add" pass folds into one quiet line.
 */
import React from 'react';
import { Quote } from 'lucide-react';
import { format } from '../../lib/i18n';
import { Markdown } from '../../lib/markdown';
import { useStore } from '../../state/store';
import { formatTime } from '../../state/settings';
import type { ChatMessage, ConversationMember } from '../../types';
import { AgentMark } from '../primitives';
import { ToolCapsule } from './ToolCapsule';

function StatusTag({ msg }: { msg: ChatMessage }) {
  const { t } = useStore();
  const map: Partial<Record<ChatMessage['status'], [string, string]>> = {
    awaiting_approval: [t.awaiting, 'tag-redline'],
    blocked: [t.blocked, 'tag-redline'],
    stopped: [t.stopped, 'tag-muted'],
    error: [t.error, 'tag-redline'],
  };
  const hit = map[msg.status];
  return hit ? <span className={`tag ${hit[1]}`}>{hit[0]}</span> : null;
}

/** The message a human reply quotes, shown inside the bubble. */
function QuotedRef({ quoted }: { quoted: ChatMessage | null | undefined }) {
  const { t } = useStore();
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

function QuoteButton({ msg }: { msg: ChatMessage }) {
  const { t, actions } = useStore();
  if (msg.status === 'streaming' || msg.status === 'awaiting_approval' || !msg.content) return null;
  return (
    <button type="button" className="line-action" aria-label={t.quote} title={t.quote} onClick={() => actions.setQuote(msg.conversationId, msg.id)}>
      <Quote size={12} strokeWidth={2} />
    </button>
  );
}

function Typing() {
  const { t } = useStore();
  return (
    <div className="thinking" aria-label={t.working}>
      <span />
      <span />
      <span />
    </div>
  );
}

export const MessageBubble = React.memo(function MessageBubble({
  msg,
  member,
  me,
  quoted,
}: {
  msg: ChatMessage;
  member?: ConversationMember;
  me: string;
  /** For human replies: the message being quoted (null = no longer loaded / deleted). */
  quoted?: ChatMessage | null;
}) {
  const { t, lang, settings } = useStore();
  const time = formatTime(msg.createdAt, settings['chat.timeFormat'], lang);

  if (msg.senderType === 'system') {
    return (
      <div className="line line-system">
        <span>{msg.content}</span>
      </div>
    );
  }

  if (msg.senderType === 'human') {
    return (
      <div className="line line-human">
        <div className="line-col">
          <div className="bubble bubble-human">
            {msg.replyToId && <QuotedRef quoted={quoted} />}
            {msg.content}
          </div>
          <span className="line-foot">
            <QuoteButton msg={msg} />
            <span className="line-time">{time}</span>
          </span>
        </div>
        <span className="me-avatar is-optional-avatar" aria-hidden>
          {(me || '我').trim().slice(0, 1).toUpperCase()}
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
  const hideUntilDone = streaming && !settings['chat.streaming'];
  const tools = msg.meta?.tools || [];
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
          <StatusTag msg={msg} />
          <span className="line-time">{time}</span>
          <QuoteButton msg={msg} />
        </div>
        {tools.length > 0 && <ToolCapsule tools={tools} />}
        {msg.content && !hideUntilDone ? (
          <div className={`bubble bubble-agent ${streaming ? 'is-streaming' : ''}`}>
            {msg.status === 'awaiting_approval' || msg.status === 'blocked' ? <p>{msg.content}</p> : <Markdown text={msg.content} />}
          </div>
        ) : streaming ? (
          <div className="bubble bubble-agent is-typing">
            <Typing />
          </div>
        ) : null}
      </div>
    </div>
  );
});
