<script setup>
import { computed, ref } from 'vue';
import AgentMark from '../components/AgentMark.vue';
import NwIcon from '../components/NwIcon.vue';
import { t } from '../core/i18n.js';
import { session } from '../core/session.js';
const query = ref('');
const activeOnly = ref(false);
const isBusy = (id) => (session.threads[id] || []).some((m) => m.status === 'streaming');
const activeCount = computed(() => session.agents.filter((a) => isBusy(a.id)).length);
const visibleAgents = computed(() => {
  const term = query.value.trim().toLowerCase();
  return session.agents.filter((a) => (!activeOnly.value || isBusy(a.id)) &&
    [a.name, a.model, a.provider, lastLine(a.id)].filter(Boolean).join(' ').toLowerCase().includes(term));
});

function lastLine(agentId) {
  const list = session.threads[agentId];
  const last = list && list[list.length - 1];
  return last ? last.text.replace(/\s+/g, ' ').slice(0, 60) : '';
}
const open = (a) => uni.navigateTo({ url: `/pages/chat/chat?id=${encodeURIComponent(a.id)}` });
</script>

<template>
  <view class="view">
    <view class="host">
      <NwIcon name="monitor" :size="18" color="#5F5B53" />
      <text class="host-name">{{ session.hostName || t('host') }}</text>
      <text v-if="session.deviceId" class="mono host-id">{{ session.deviceId }}</text>
    </view>

    <view v-if="session.agents.length" class="filters">
      <input v-model="query" class="input" :placeholder="t('searchAgents')" placeholder-class="ph" />
      <view class="filter-tabs">
        <view :class="{ selected: !activeOnly }" @tap="activeOnly = false">{{ t('allAgents') }} · {{ session.agents.length }}</view>
        <view :class="{ selected: activeOnly }" @tap="activeOnly = true">{{ t('activeAgents') }} · {{ activeCount }}</view>
      </view>
    </view>
    <view v-if="visibleAgents.length" class="list">
      <view v-for="(a, i) in visibleAgents" :key="a.id" class="row" :style="{ animationDelay: Math.min(i, 6) * 40 + 'ms' }" hover-class="row-hover" @tap="open(a)">
        <AgentMark :name="a.name" :provider="a.provider" :size="40" />
        <view class="main">
          <text class="name">{{ a.name }}</text>
          <text class="sub" :class="{ active: isBusy(a.id) }">{{ isBusy(a.id) ? t('activeAgents') : lastLine(a.id) || a.model || (a.capabilities || []).slice(0, 3).join(' · ') }}</text>
        </view>
        <NwIcon name="chevron-right" :size="18" color="#8A857B" />
      </view>
    </view>

    <view v-else-if="session.agents.length" class="empty"><text class="hint">{{ t('noMatches') }}</text></view>
    <view v-else class="empty">
      <text class="empty-title">{{ t('noAgents') }}</text>
      <text class="hint">{{ t('noAgentsHint') }}</text>
    </view>
  </view>
</template>

<style scoped>
.view {
  padding: 8px 16px 24px;
}
.filters { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.filter-tabs { display: flex; gap: 8px; font-size: 13px; color: var(--ink-2); }
.filter-tabs > view { padding: 7px 11px; border-radius: 8px; }
.filter-tabs .selected { background: var(--accent-soft); color: var(--accent-ink); font-weight: 600; }
.sub.active { color: var(--accent); }
.host {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 4px 14px;
}
.host-name {
  font-size: 15px;
  font-weight: 600;
}
.host-id {
  margin-left: auto;
  font-size: 12px;
  color: var(--ink-3);
}
.list {
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--line);
  overflow: hidden;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  animation: rise-in 360ms var(--ease-out) both;
  transition: background-color 140ms;
}
.row + .row {
  box-shadow: inset 0 1px 0 var(--line);
}
.row-hover {
  background: var(--paper-2);
}
.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.name {
  font-size: 16px;
  font-weight: 600;
}
.sub {
  font-size: 13px;
  color: var(--ink-2);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 24px 4px;
}
.empty-title {
  font-size: 18px;
  font-weight: 600;
}
</style>
