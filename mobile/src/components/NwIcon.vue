<script setup>
/** Lucide icon rendered as an SVG data URI <image>, which every uni-app target supports. */
import { computed } from 'vue';
import { iconUri } from '../core/icon-uri.js';

const props = defineProps({
  name: { type: String, required: true },
  size: { type: Number, default: 20 },
  color: { type: String, default: '#1C1B18' },
  stroke: { type: Number, default: 1.75 },
});

const src = computed(() => iconUri(props.name, props.color, props.stroke));
</script>

<template>
  <image class="nw-icon" :src="src" :style="{ width: size + 'px', height: size + 'px' }" mode="aspectFit" />
</template>

<style scoped>
.nw-icon {
  display: block;
  flex: none;
}
</style>
