<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import AgentMark from '../../components/AgentMark.vue';
import ChatBubble from '../../components/ChatBubble.vue';
import ConnPill from '../../components/ConnPill.vue';
import NwIcon from '../../components/NwIcon.vue';
import { t } from '../../core/i18n.js';
import { actions, pendingApprovals, session } from '../../core/session.js';

const statusBar = uni.getSystemInfoSync().statusBarHeight || 0;
const agentId = ref('');
const draft = ref('');
const anchor = ref('');

onLoad((q) => (agentId.value = decodeURIComponent(q.id || '')));

const agent = computed(() => session.agents.find((a) => a.id === agentId.value) || { id: agentId.value, name: agentId.value, provider: '' });
const thread = computed(() => session.threads[agentId.value] || []);
const busy = computed(() => thread.value.some((m) => m.status === 'streaming'));
// Risky turns wait at the host's redline; surface that here instead of an endless spinner.
const pending = computed(() => pendingApprovals().length);

// Follow the conversation as it grows / streams.
watch(
  () => [thread.value.length, thread.value[thread.value.length - 1]?.text.length],
  async () => {
    anchor.value = '';
    await nextTick();
    anchor.value = 'bottom';
  },
  { immediate: true },
);

function send() {
  if (busy.value) return;
  if (actions.chat(agentId.value, draft.value)) draft.value = '';
}
function copyChat() {
  const data = thread.value.map((m) => `${m.role === 'me' ? 'You' : agent.value.name}:\n${m.text}`).join('\n\n');
  if (data) uni.setClipboardData({ data });
}
function clearChat() {
  if (busy.value) return;
  uni.showModal({ content: t('confirmClear'), success: (r) => r.confirm && actions.clearChat(agentId.value) });
}
const back = () => (getCurrentPages().length > 1 ? uni.navigateBack() : uni.reLaunch({ url: '/pages/index/index' }));
</script>

<template>
  <view class="page" :style="{ paddingTop: statusBar + 'px' }">
    <view class="nav">
      <view class="nav-btn" hover-class="nav-hover" @tap="back">
        <NwIcon name="chevron-left" :size="22" />
      </view>
      <AgentMark :name="agent.name" :provider="agent.provider" :size="30" />
      <view class="nav-main">
        <text class="nav-title">{{ agent.name }}</text>
        <text class="nav-sub">{{ session.hostName }}</text>
      </view>
      <ConnPill />
    </view>

    <view v-if="pending" class="redline-strip" hover-class="strip-hover" @tap="back">
      <view class="strip-line" />
      <NwIcon name="shield-alert" :size="16" color="#A3301A" :stroke="2" />
      <text class="strip-text">{{ t('pendingStrip', { n: pending }) }}</text>
      <NwIcon name="chevron-right" :size="16" color="#A3301A" />
    </view>

    <scroll-view scroll-y class="feed" :scroll-into-view="anchor" :scroll-with-animation="true" :show-scrollbar="false">
      <view class="feed-inner">
        <view v-if="!thread.length" class="empty">
          <NwIcon name="key-round" :size="18" color="#8A857B" />
          <text class="hint">{{ t('chatEmpty') }}</text>
        </view>
        <ChatBubble v-for="m in thread" :key="m.id" :msg="m" />
        <view v-if="thread.length" class="history-actions">
          <view class="clear" hover-class="nav-hover" @tap="copyChat"><text>{{ t('copyChat') }}</text></view>
          <view v-if="!busy" class="clear" hover-class="nav-hover" @tap="clearChat"><text>{{ t('clearChat') }}</text></view>
        </view>
        <view id="bottom" class="bottom" />
      </view>
    </scroll-view>

    <view class="composer">
      <view class="box">
        <textarea
          v-model="draft"
          class="ta"
          placeholder-class="ph"
          :placeholder="t('chatPh')"
          :auto-height="true"
          :maxlength="4000"
          :show-confirm-bar="false"
          :cursor-spacing="16"
          :adjust-position="true"
          confirm-type="send"
          @confirm="send"
        />
        <view v-if="busy" class="send is-stop" hover-class="send-hover" @tap="actions.stopChat(agentId)">
          <NwIcon name="square" :size="14" color="#FFFFFF" :stroke="2.5" />
        </view>
        <view v-else class="send" :class="{ 'is-off': !draft.trim() || (!session.demo && session.conn !== 'live') }" hover-class="send-hover" @tap="send">
          <NwIcon name="arrow-up" :size="18" color="#FFFFFF" :stroke="2.4" />
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  box-sizing: border-box;
  background: var(--paper);
}
.history-actions { display: flex; justify-content: center; gap: 16px; }
.nav {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 56px;
  padding: 0 14px 0 6px;
  box-shadow: 0 1px 0 var(--line);
  flex: none;
}
.nav-btn {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.nav-hover {
  background: var(--paper-3);
}
.nav-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}
.nav-title {
  font-size: 16px;
  font-weight: 600;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.nav-sub {
  font-size: 12px;
  color: var(--ink-2);
}
.redline-strip {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  background: var(--redline-soft);
  color: var(--redline-ink);
  overflow: hidden;
  animation: rise-in 300ms var(--ease-out);
  flex: none;
}
.strip-line {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 2px;
  background: var(--redline);
  transform-origin: left center;
  animation: strip-draw 520ms var(--ease-out) both;
}
@keyframes strip-draw {
  from {
    transform: scaleX(0);
  }
}
.strip-text {
  flex: 1;
  font-size: 14px;
  font-weight: 500;
}
.strip-hover {
  opacity: 0.8;
}
.feed {
  flex: 1;
  min-height: 0;
}
.feed-inner {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 18px 16px 8px;
}
.empty {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 14px;
  border-radius: 14px;
  background: var(--paper-2);
}
.clear {
  align-self: center;
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 12px;
  color: var(--ink-3);
}
.bottom {
  height: 1px;
}
.composer {
  padding: 8px 12px calc(10px + env(safe-area-inset-bottom));
  flex: none;
}
.box {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 7px 7px 7px 16px;
  border-radius: 22px;
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--line-strong), 0 6px 18px -14px rgba(28, 27, 24, 0.35);
}
.ta {
  flex: 1;
  min-height: 24px;
  max-height: 140px;
  padding: 7px 0;
  font-size: 15px;
  line-height: 1.5;
  color: var(--ink);
}
.send {
  width: 36px;
  height: 36px;
  border-radius: 18px;
  background: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  transition: background-color 160ms, transform 160ms var(--ease-out);
  animation: morph 220ms var(--ease-out);
}
.send.is-off {
  background: var(--line-strong);
}
.send.is-stop {
  background: var(--ink);
}
.send-hover {
  transform: scale(0.9);
}
@keyframes morph {
  from {
    transform: scale(0.75) rotate(-14deg);
    opacity: 0.4;
  }
}
</style>
