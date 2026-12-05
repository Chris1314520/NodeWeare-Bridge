<script setup>
import { computed } from 'vue';
import { parseBlocks } from '../core/md-lite.js';
import { t } from '../core/i18n.js';

const props = defineProps({ msg: { type: Object, required: true } });
const blocks = computed(() => (props.msg.role === 'agent' ? parseBlocks(props.msg.text) : []));
</script>

<template>
  <view class="msg" :class="'from-' + msg.role">
    <view v-if="msg.role === 'me'" class="bubble-me">
      <text :user-select="true">{{ msg.text }}</text>
    </view>

    <view v-else class="agent" :class="'status-' + msg.status">
      <view v-if="!msg.text && msg.status === 'streaming'" class="thinking">
        <view class="d" /><view class="d" /><view class="d" />
      </view>
      <template v-for="(b, i) in blocks" :key="i">
        <view v-if="b.type === 'code'" class="code">
          <text class="mono code-text" :user-select="true">{{ b.text }}</text>
        </view>
        <view v-else class="para">
          <view v-for="(ln, j) in b.lines" :key="j" class="line" :class="{ heading: ln.heading, bulleted: ln.bullet }">
            <text v-if="ln.bullet" class="bullet">{{ ln.bullet }}</text>
            <text class="line-text" :user-select="true"
              ><text v-for="(s, k) in ln.spans" :key="k" :class="{ b: s.b, c: s.c }">{{ s.t }}</text></text
            >
          </view>
        </view>
      </template>
      <view v-if="msg.status === 'streaming' && msg.text" class="caret" />
      <text v-if="msg.status === 'stopped'" class="note">{{ t('stopped') }}</text>
    </view>
  </view>
</template>

<style scoped>
.msg {
  display: flex;
  animation: rise-in 260ms var(--ease-out);
}
.from-me {
  justify-content: flex-end;
}
.bubble-me {
  max-width: 80%;
  padding: 10px 14px;
  border-radius: 18px 18px 6px 18px;
  background: var(--ink);
  color: var(--paper);
  font-size: 15px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.agent {
  max-width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 15px;
  line-height: 1.6;
}
.status-error {
  color: var(--redline-ink);
}
.status-stopped {
  color: var(--ink-2);
}
.para {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.line {
  display: flex;
  gap: 6px;
}
.line-text {
  flex: 1;
  white-space: pre-wrap;
  word-break: break-word;
}
.heading {
  font-weight: 600;
  margin-top: 4px;
}
.bullet {
  color: var(--ink-3);
  min-width: 12px;
}
.b {
  font-weight: 600;
}
.c {
  font-family: 'JetBrains Mono', Menlo, Consolas, monospace;
  font-size: 13px;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--paper-3);
}
.code {
  padding: 10px 12px;
  border-radius: 10px;
  background: #f1ede5;
  box-shadow: inset 0 0 0 1px var(--line);
  overflow-x: auto;
}
.code-text {
  font-size: 12.5px;
  line-height: 1.55;
  white-space: pre;
}
.caret {
  width: 2px;
  height: 16px;
  margin-top: -6px;
  background: var(--accent);
  animation: blink 1s steps(2, jump-none) infinite;
}
@keyframes blink {
  50% {
    opacity: 0;
  }
}
.note {
  font-size: 12px;
  color: var(--ink-3);
}
.thinking {
  display: flex;
  gap: 5px;
  padding: 8px 0;
}
.d {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-3);
  animation: think 1.2s var(--ease-out) infinite;
}
.d:nth-child(2) {
  animation-delay: 0.15s;
}
.d:nth-child(3) {
  animation-delay: 0.3s;
}
@keyframes think {
  0%,
  60%,
  100% {
    opacity: 0.3;
    transform: translateY(0);
  }
  30% {
    opacity: 1;
    transform: translateY(-3px);
  }
}
</style>
