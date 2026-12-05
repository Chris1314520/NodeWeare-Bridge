<script setup>
import NwIcon from '../components/NwIcon.vue';
import { t } from '../core/i18n.js';
import { actions } from '../core/session.js';

const goPair = (scan) => uni.navigateTo({ url: `/pages/pair/pair${scan ? '?scan=1' : ''}` });
</script>

<template>
  <view class="welcome">
    <view class="mark">
      <view class="edge e1" />
      <view class="edge e2" />
      <view class="edge e3" />
      <view class="node n1" />
      <view class="node n2" />
      <view class="node n3" />
    </view>
    <text class="title">{{ t('welcomeTitle') }}</text>
    <text class="lead">{{ t('welcomeLead') }}</text>
    <view class="cta">
      <!-- #ifndef H5 -->
      <view class="btn btn-primary" hover-class="btn-hover" @tap="goPair(true)">
        <NwIcon name="scan-line" :size="18" color="#FFFFFF" :stroke="2" />
        <text>{{ t('scanToPair') }}</text>
      </view>
      <view class="btn btn-ghost" hover-class="btn-hover" @tap="goPair(false)">
        <NwIcon name="link" :size="17" />
        <text>{{ t('pasteLink') }}</text>
      </view>
      <!-- #endif -->
      <!-- #ifdef H5 -->
      <text class="hint camera-hint">{{ t('scanUnsupported') }}</text>
      <view class="btn btn-primary" hover-class="btn-hover" @tap="goPair(false)">
        <NwIcon name="link" :size="17" color="#FFFFFF" />
        <text>{{ t('pasteLink') }}</text>
      </view>
      <!-- #endif -->
      <view class="btn btn-quiet" hover-class="btn-hover" @tap="actions.enterDemo()">
        <NwIcon name="sparkles" :size="16" color="#5F5B53" />
        <text>{{ t('tryDemo') }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.welcome {
  display: flex;
  flex-direction: column;
  padding: 56px 28px 32px;
  animation: rise-in 420ms var(--ease-out);
}
/* The brand mark, drawn: three nodes linking up. */
.mark {
  position: relative;
  width: 72px;
  height: 64px;
  margin-bottom: 36px;
}
.node {
  position: absolute;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--ink);
  animation: node-in 500ms var(--ease-out) both;
}
.n1 {
  left: 0;
  top: 0;
}
.n2 {
  right: 0;
  top: 0;
  animation-delay: 80ms;
}
.n3 {
  left: 27px;
  bottom: 0;
  background: var(--accent);
  animation-delay: 160ms;
}
.edge {
  position: absolute;
  height: 3px;
  border-radius: 2px;
  background: var(--ink);
  transform-origin: left center;
  animation: edge-draw 520ms 260ms var(--ease-out) both;
}
.e1 {
  left: 9px;
  top: 7.5px;
  width: 54px;
}
.e2 {
  left: 9px;
  top: 7.5px;
  width: 53px;
  --r: 59.6deg;
}
.e3 {
  left: 63px;
  top: 7.5px;
  width: 53px;
  --r: 120.4deg;
}
.e2,
.e3 {
  animation-name: edge-draw-r;
}
@keyframes node-in {
  from {
    transform: scale(0.2);
    opacity: 0;
  }
}
@keyframes edge-draw {
  from {
    transform: scaleX(0);
  }
}
@keyframes edge-draw-r {
  from {
    transform: rotate(var(--r)) scaleX(0);
  }
  to {
    transform: rotate(var(--r)) scaleX(1);
  }
}
.title {
  text-wrap: balance;
  font-size: 26px;
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: -0.02em;
}
.lead {
  margin-top: 12px;
  font-size: 15px;
  line-height: 1.6;
  color: var(--ink-2);
}
.camera-hint {
  margin-bottom: 6px;
}
.cta {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 40px;
}
</style>
