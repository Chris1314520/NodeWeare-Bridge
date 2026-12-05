<script setup>
import { computed, reactive } from 'vue';
import RedlineCard from '../components/RedlineCard.vue';
import NwIcon from '../components/NwIcon.vue';
import { t } from '../core/i18n.js';
import { actions, handledItems, pendingApprovals, session } from '../core/session.js';

/** Decided cards stay mounted briefly so they can fold away instead of vanishing. */
const leaving = reactive({});
const FOLD_MS = 640;

const cards = computed(() => {
  const list = pendingApprovals().map((item) => ({ item, verdict: '' }));
  for (const [id, entry] of Object.entries(leaving)) {
    if (!list.some((c) => c.item.id === id)) list.push(entry);
  }
  return list.sort((a, b) => (a.item.createdAt || 0) - (b.item.createdAt || 0));
});
const history = computed(() => handledItems(15).filter((i) => !leaving[i.id]));

function decide(item, { approved, note }) {
  if (!actions.decide(item.id, approved, note)) {
    uni.showToast({ title: t('notConnected'), icon: 'none' });
    return;
  }
  if (!session.demo) {
    uni.showToast({ title: t('waitingForHost'), icon: 'none' });
    return;
  }
  leaving[item.id] = { item: { ...item }, verdict: approved ? 'approved' : 'rejected' };
  setTimeout(() => delete leaving[item.id], FOLD_MS);
}

const STATE_TONE = { approved: 'ok', completed: 'ok', rejected: 'red', failed: 'red', canceled: 'mute', running: 'accent', pending: 'mute' };

function ago(ts) {
  if (!ts) return '';
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 1) return t('justNow');
  if (min < 60) return t('minAgo', { n: min });
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
</script>

<template>
  <view class="view">
    <view v-if="cards.length" class="block">
      <text class="section-title">{{ t('pendingTitle') }}</text>
      <view class="cards">
        <RedlineCard v-for="c in cards" :key="c.item.id" :item="c.item" :verdict="c.verdict" @decide="(d) => decide(c.item, d)" />
      </view>
    </view>

    <view v-else class="quiet">
      <view class="quiet-line" />
      <text class="quiet-title">{{ t('noPending') }}</text>
      <text class="hint quiet-hint">{{ t('noPendingHint') }}</text>
    </view>

    <view v-if="history.length" class="block">
      <text class="section-title">{{ t('history') }}</text>
      <view class="history">
        <view v-for="item in history" :key="item.id" class="h-row">
          <view class="h-main">
            <text class="h-title">{{ item.title }}</text>
            <text class="h-sub">{{ (item.payload && item.payload.agentName) || session.hostName }} · {{ ago(item.updatedAt || item.createdAt) }}</text>
          </view>
          <text class="h-state" :class="'tone-' + (STATE_TONE[item.state] || 'mute')">{{ t(item.state) }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.view {
  display: flex;
  flex-direction: column;
  gap: 28px;
  padding: 8px 16px 24px;
}
.block {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.cards {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.quiet {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 28px 0 8px;
  animation: fade-in 300ms var(--ease-out);
}
/* The empty redline: a calm hairline where a red one would be. */
.quiet-line {
  width: 56px;
  height: 3px;
  border-radius: 2px;
  background: var(--line-strong);
  margin-bottom: 18px;
}
.quiet-title {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.quiet-hint {
  margin-top: 6px;
}
.history {
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--line);
}
.h-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
}
.h-row + .h-row {
  box-shadow: inset 0 1px 0 var(--line);
}
.h-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.h-title {
  font-size: 14px;
  font-weight: 500;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.h-sub {
  font-size: 12px;
  color: var(--ink-2);
}
.h-state {
  font-size: 12px;
  font-weight: 600;
  flex: none;
}
.tone-ok {
  color: var(--ok);
}
.tone-red {
  color: var(--redline-ink);
}
.tone-accent {
  color: var(--accent);
}
.tone-mute {
  color: var(--ink-3);
}
</style>
