<script setup>
/** Bottom tab bar with a sliding ink bar under the active tab and a redline badge. */
import NwIcon from './NwIcon.vue';

const props = defineProps({
  tabs: { type: Array, required: true }, // [{ key, label, icon, badge }]
  active: { type: String, required: true },
});
const emit = defineEmits(['change']);
</script>

<template>
  <view class="bar">
    <view class="ink" :style="{ width: 100 / tabs.length + '%', transform: 'translateX(' + tabs.findIndex((x) => x.key === active) * 100 + '%)' }">
      <view class="ink-mark" />
    </view>
    <view v-for="tab in tabs" :key="tab.key" class="tab" :class="{ 'is-active': tab.key === active }" @tap="emit('change', tab.key)">
      <view class="icon-wrap">
        <NwIcon :name="tab.icon" :size="22" :color="tab.key === active ? '#1C1B18' : '#8A857B'" :stroke="tab.key === active ? 2 : 1.75" />
        <view v-if="tab.badge" class="badge">
          <text>{{ tab.badge > 9 ? '9+' : tab.badge }}</text>
        </view>
      </view>
      <text class="label">{{ tab.label }}</text>
    </view>
  </view>
</template>

<style scoped>
.bar {
  position: relative;
  display: flex;
  padding: 6px 0 calc(6px + env(safe-area-inset-bottom));
  background: rgba(250, 248, 244, 0.96);
  box-shadow: 0 -1px 0 var(--line);
}
.ink {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  justify-content: center;
  transition: transform 280ms var(--ease-out);
}
.ink-mark {
  width: 28px;
  height: 2px;
  border-radius: 2px;
  background: var(--ink);
}
.tab {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding-top: 4px;
}
.icon-wrap {
  position: relative;
  transition: transform 220ms var(--ease-out);
}
.tab.is-active .icon-wrap {
  transform: translateY(-1px);
}
.label {
  font-size: 11px;
  color: var(--ink-3);
  transition: color 180ms;
}
.tab.is-active .label {
  color: var(--ink);
  font-weight: 600;
}
.badge {
  position: absolute;
  top: -4px;
  right: -10px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 9px;
  background: var(--redline);
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 0 0 2px var(--paper);
  animation: pop 320ms var(--ease-out);
}
@keyframes pop {
  from {
    transform: scale(0.4);
    opacity: 0;
  }
}
</style>
