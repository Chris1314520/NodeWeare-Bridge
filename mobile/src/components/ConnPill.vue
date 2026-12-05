<script setup>
import { computed } from 'vue';
import { t } from '../core/i18n.js';
import { session } from '../core/session.js';

const state = computed(() => (session.demo ? 'demo' : session.conn));
</script>

<template>
  <view class="pill" :class="'is-' + state">
    <view class="dot" />
    <text>{{ t(state) }}</text>
  </view>
</template>

<style scoped>
.pill {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border-radius: 13px;
  background: var(--paper-2);
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-2);
  transition: background-color 240ms, color 240ms;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ink-3);
  transition: background-color 240ms;
}
.is-live {
  background: var(--ok-soft);
  color: var(--ok);
}
.is-live .dot {
  background: var(--ok);
}
.is-connecting .dot {
  background: var(--warn);
  animation: breathe 1.2s ease-in-out infinite;
}
.is-demo {
  background: var(--accent-soft);
  color: var(--accent-ink);
}
.is-demo .dot {
  background: var(--accent);
}
@keyframes breathe {
  50% {
    opacity: 0.25;
  }
}
</style>
