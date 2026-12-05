<script setup>
import { computed, ref } from 'vue';
import NwIcon from '../components/NwIcon.vue';
import { i18n, t, toggleLang } from '../core/i18n.js';
import { actions, session } from '../core/session.js';

const armed = ref(false);
let armTimer = null;
const syncLabel = computed(() => session.lastSyncAt ? new Date(session.lastSyncAt).toLocaleTimeString() : t('neverSynced'));
function refresh() {
  if (!actions.refresh()) actions.reconnect();
  else uni.showToast({ title: t('waitingForHost'), icon: 'none' });
}
function enableAway(e) {
  if (!actions.setAway(e.detail.value)) uni.showToast({ title: t('notConnected'), icon: 'none' });
}

function unpair() {
  if (!armed.value) {
    armed.value = true;
    clearTimeout(armTimer);
    armTimer = setTimeout(() => (armed.value = false), 3000);
    return;
  }
  armed.value = false;
  actions.unpair();
  uni.showToast({ title: t('unpaired'), icon: 'none' });
}
</script>

<template>
  <view class="view">
    <view class="panel">
      <view class="panel-head">
        <NwIcon name="monitor" :size="20" />
        <view class="head-main">
          <text class="host">{{ session.hostName || t('host') }}</text>
          <text class="hint">{{ session.pair ? session.pair.origin : t('demo') }}</text>
        </view>
      </view>
      <view v-if="session.pair" class="fact">
        <text class="fact-label">{{ t('fingerprint') }}</text>
        <text class="mono fact-value">{{ session.pair.fingerprint }}</text>
        <text class="hint">{{ t('fingerprintHint') }}</text>
      </view>
      <view class="setting">
        <text class="setting-title setting-main">{{ t('lastSync') }}</text>
        <text class="value">{{ syncLabel }}</text>
      </view>
      <view class="setting" hover-class="row-hover" @tap="refresh">
        <text class="setting-title setting-main">{{ t('refreshStatus') }}</text>
        <NwIcon name="refresh-cw" :size="17" color="#2B4FD8" />
      </view>
    </view>

    <view class="panel">
      <view class="setting">
        <view class="setting-main">
          <text class="setting-title">{{ t('awayMode') }}</text>
          <text class="hint">{{ session.demo ? t('awayModeHint') : t('localOnlyAway') }}</text>
        </view>
        <switch :checked="session.awayMode" :disabled="!session.demo && (session.awayMode || session.conn !== 'live')" color="#2B4FD8" @change="enableAway" />
      </view>
      <view class="setting" hover-class="row-hover" @tap="toggleLang">
        <text class="setting-title setting-main">{{ t('languageLabel') }}</text>
        <text class="value">{{ i18n.lang === 'zh' ? '中文' : 'English' }}</text>
      </view>
      <view v-if="session.pair && session.conn !== 'live'" class="setting" hover-class="row-hover" @tap="actions.reconnect()">
        <text class="setting-title setting-main">{{ t('reconnect') }}</text>
        <NwIcon name="refresh-cw" :size="17" color="#2B4FD8" />
      </view>
    </view>

    <view v-if="session.demo" class="btn btn-ghost" hover-class="btn-hover" @tap="actions.exitDemo()">
      <text>{{ t('exitDemo') }}</text>
    </view>
    <view v-else-if="session.pair" class="btn danger-link" :class="{ armed }" hover-class="btn-hover" @tap="unpair">
      <NwIcon name="log-out" :size="16" :color="armed ? '#FFFFFF' : '#A3301A'" />
      <text>{{ armed ? t('unpairConfirm') : t('unpair') }}</text>
    </view>
  </view>
</template>

<style scoped>
.view {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 8px 16px 24px;
}
.panel {
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--line);
  overflow: hidden;
}
.panel-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
}
.head-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.host {
  font-size: 17px;
  font-weight: 600;
}
.fact {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 14px 16px 16px;
  box-shadow: inset 0 1px 0 var(--line);
}
.fact-label {
  font-size: 12px;
  color: var(--ink-2);
}
.fact-value {
  font-size: 18px;
  letter-spacing: 0.02em;
  margin-bottom: 4px;
}
.setting {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 52px;
  padding: 12px 16px;
  transition: background-color 140ms;
}
.setting + .setting {
  box-shadow: inset 0 1px 0 var(--line);
}
.row-hover {
  background: var(--paper-2);
}
.setting-main {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.setting-title {
  font-size: 15px;
  font-weight: 500;
}
.value {
  font-size: 14px;
  color: var(--ink-2);
}
.danger-link {
  color: var(--redline-ink);
  font-size: 14px;
  transition: background-color 200ms, color 200ms;
}
.danger-link.armed {
  background: var(--redline);
  color: #fff;
}
</style>
