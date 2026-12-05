<script setup>
import { computed } from 'vue';

const props = defineProps({
  name: { type: String, default: '?' },
  provider: { type: String, default: '' },
  size: { type: Number, default: 36 },
});

const TINT = {
  claude: '#B8643F',
  codex: '#1C1B18',
  gemini: '#2B4FD8',
  cursor: '#3D3A35',
  pi: '#6A4FB3',
  opencode: '#2E6F6A',
  ollama: '#5F5B53',
  'openai-compat': '#2E7A4E',
  simulator: '#8A857B',
};

const tint = computed(() => TINT[props.provider] || '#5F5B53');
const letter = computed(() => (props.name || '?').replace(/[^A-Za-z0-9一-龥]/g, '').slice(0, 1).toUpperCase() || '?');
</script>

<template>
  <view
    class="mark"
    :style="{
      width: size + 'px',
      height: size + 'px',
      borderRadius: size * 0.3 + 'px',
      fontSize: size * 0.44 + 'px',
      color: tint,
      backgroundColor: tint + '1F',
      boxShadow: 'inset 0 0 0 1px ' + tint + '2E',
    }"
  >
    <text>{{ letter }}</text>
  </view>
</template>

<style scoped>
.mark {
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  flex: none;
}
</style>
