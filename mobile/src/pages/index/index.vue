<script setup>
/** App shell: header, three tab views (kept mounted for instant switching), animated tab bar. */
import { computed, ref, watch } from 'vue';
import TabBar from '../../components/TabBar.vue';
import ConnPill from '../../components/ConnPill.vue';
import WelcomeView from '../../views/WelcomeView.vue';
import RedlineView from '../../views/RedlineView.vue';
import AgentsView from '../../views/AgentsView.vue';
import DeviceView from '../../views/DeviceView.vue';
import { t } from '../../core/i18n.js';
import { pendingApprovals, session } from '../../core/session.js';

const statusBar = uni.getSystemInfoSync().statusBarHeight || 0;
const tab = ref('redline');
const paired = computed(() => Boolean(session.pair) || session.demo);
const pending = computed(() => pendingApprovals().length);

const tabs = computed(() => [
  { key: 'redline', label: t('tabRedline'), icon: 'shield-alert', badge: pending.value },
  { key: 'agents', label: t('tabAgents'), icon: 'message-circle', badge: 0 },
  { key: 'device', label: t('tabDevice'), icon: 'smartphone', badge: 0 },
]);
const titles = computed(() => ({ redline: t('tabRedline'), agents: t('tabAgents'), device: t('tabDevice') }));

// A new approval pulls you to the redline tab.
watch(
  () => session.lastNewApprovalAt,
  (v) => v && (tab.value = 'redline'),
);
</script>

<template>
  <view class="shell" :style="{ paddingTop: statusBar + 'px' }">
    <template v-if="paired">
      <view class="header">
        <text class="title" :key="tab">{{ titles[tab] }}</text>
        <ConnPill />
      </view>
      <scroll-view scroll-y class="body" :enhanced="true" :show-scrollbar="false">
        <view v-show="tab === 'redline'" class="pane"><RedlineView /></view>
        <view v-show="tab === 'agents'" class="pane"><AgentsView /></view>
        <view v-show="tab === 'device'" class="pane"><DeviceView /></view>
      </scroll-view>
      <TabBar :tabs="tabs" :active="tab" @change="(k) => (tab = k)" />
    </template>
    <scroll-view v-else scroll-y class="body">
      <WelcomeView />
    </scroll-view>
  </view>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  box-sizing: border-box;
  background: var(--paper);
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 56px;
  padding: 0 20px;
  flex: none;
}
.title {
  font-size: 24px;
  font-weight: 650;
  letter-spacing: -0.02em;
  animation: rise-in 260ms var(--ease-out);
}
.body {
  flex: 1;
  min-height: 0;
}
.pane {
  animation: fade-in 220ms var(--ease-out);
}
</style>
