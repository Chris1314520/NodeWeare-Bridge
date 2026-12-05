<script setup>
/**
 * The redline card: a vermilion line draws across as it arrives; approving turns the line
 * green and folds the card away, rejecting folds it with the line held.
 */
import { computed, ref } from 'vue';
import NwIcon from './NwIcon.vue';
import { t, i18n } from '../core/i18n.js';

const props = defineProps({
  item: { type: Object, required: true },
  verdict: { type: String, default: '' }, // '' | 'approved' | 'rejected'
});
const emit = defineEmits(['decide']);

const note = ref('');
const showNote = ref(false);
const reasons = computed(() => (props.item.payload?.risk?.reasons || []).map((r) => (i18n.lang === 'zh' ? r.labelZh || r.label : r.label)));
const who = computed(() => [props.item.payload?.agentName, props.item.payload?.host].filter(Boolean).join(' · '));

function reject() {
  if (!showNote.value) {
    showNote.value = true;
    return;
  }
  emit('decide', { approved: false, note: note.value.trim() });
}
</script>

<template>
  <view class="card" :class="[verdict ? 'is-' + verdict : '', 'risk-' + (item.riskLevel || '').toLowerCase()]">
    <view class="line" />
    <view class="head">
      <text class="risk">{{ item.riskLevel }}</text>
      <text class="who">{{ who }}</text>
    </view>
    <text class="title">{{ item.title }}</text>
    <view v-if="item.payload && item.payload.command" class="cmd">
      <text class="mono cmd-text" :user-select="true">{{ item.payload.command }}</text>
    </view>
    <view v-if="reasons.length" class="reasons">
      <text v-for="(r, i) in reasons" :key="i" class="reason">{{ r }}</text>
    </view>

    <view v-if="verdict" class="verdict">
      <NwIcon :name="verdict === 'approved' ? 'shield-check' : 'x'" :size="16" :color="verdict === 'approved' ? '#2E7A4E' : '#A3301A'" :stroke="2" />
      <text>{{ verdict === 'approved' ? t('approved') : t('rejected') }}</text>
    </view>
    <template v-else>
      <text v-if="item.payload && item.payload.desktopOnly" class="hint">{{ t('desktopApproval') }}</text>
      <input
        v-if="showNote"
        v-model="note"
        class="input note"
        placeholder-class="ph"
        :placeholder="t('notePh')"
        confirm-type="done"
        :focus="showNote"
        @confirm="reject"
      />
      <view class="actions">
        <view class="btn btn-danger act" hover-class="btn-hover" @tap="reject">
          <NwIcon name="x" :size="16" color="#A3301A" :stroke="2" />
          <text>{{ t('reject') }}</text>
        </view>
        <view v-if="!(item.payload && item.payload.desktopOnly)" class="btn btn-ok act" hover-class="btn-hover" @tap="emit('decide', { approved: true, note: '' })">
          <NwIcon name="check" :size="16" color="#FFFFFF" :stroke="2.2" />
          <text>{{ t('approve') }}</text>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.card {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 16px 16px;
  border-radius: 16px;
  background: var(--redline-soft);
  animation: arrive 460ms var(--ease-out) both;
}
.line {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 3px;
  background: var(--redline);
  transform-origin: left center;
  transform: scaleX(0);
  animation: draw 560ms 140ms var(--ease-out) forwards;
  transition: background-color 220ms;
}
@keyframes arrive {
  from {
    opacity: 0;
    transform: translateY(calc(var(--rise) * -2));
  }
}
@keyframes draw {
  to {
    transform: scaleX(1);
  }
}
.card.is-approved {
  background: var(--ok-soft);
  animation: fold 420ms 180ms var(--ease-in) forwards;
}
.card.is-approved .line {
  background: var(--ok);
}
.card.is-rejected {
  animation: fold 420ms 180ms var(--ease-in) forwards;
}
@keyframes fold {
  to {
    opacity: 0;
    transform: scale(0.97) translateY(calc(var(--rise) * -1));
  }
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.risk {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--redline-ink);
}
.is-approved .risk {
  color: var(--ok);
}
.who {
  font-size: 13px;
  color: #7a5a50;
}
.title {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.4;
}
.cmd {
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.72);
}
.cmd-text {
  font-size: 13px;
  line-height: 1.55;
  word-break: break-all;
}
.reasons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.reason {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(196, 61, 34, 0.1);
  color: var(--redline-ink);
  font-size: 12px;
}
.note {
  background: rgba(255, 255, 255, 0.9);
  animation: rise-in 220ms var(--ease-out);
}
.actions {
  display: flex;
  gap: 10px;
  margin-top: 2px;
}
.act {
  flex: 1;
}
.verdict {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-2);
}
</style>
