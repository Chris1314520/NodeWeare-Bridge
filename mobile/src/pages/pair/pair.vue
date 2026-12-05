<script setup>
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import NwIcon from '../../components/NwIcon.vue';
import { t } from '../../core/i18n.js';
import { actions } from '../../core/session.js';

const statusBar = uni.getSystemInfoSync().statusBarHeight || 0;
const link = ref('');
const error = ref('');
// #ifdef H5
const canScan = false;
// #endif
// #ifndef H5
const canScan = true;
// #endif

function submit(value = link.value) {
  error.value = '';
  if (!actions.pair(value)) {
    error.value = t('badLink');
    return;
  }
  uni.showToast({ title: t('paired'), icon: 'none' });
  uni.reLaunch({ url: '/pages/index/index' });
}

function scan() {
  if (!canScan) {
    error.value = t('scanUnsupported');
    return;
  }
  uni.scanCode({
    scanType: ['qrCode'],
    onlyFromCamera: false,
    success: (res) => submit(res.result),
  });
}

function paste() {
  uni.getClipboardData({
    success: (res) => {
      if (res.data) link.value = res.data.trim();
    },
  });
}

onLoad((q) => {
  if (q.scan && canScan) setTimeout(scan, 250);
});

const back = () => (getCurrentPages().length > 1 ? uni.navigateBack() : uni.reLaunch({ url: '/pages/index/index' }));
</script>

<template>
  <view class="page" :style="{ paddingTop: statusBar + 'px' }">
    <view class="nav">
      <view class="nav-btn" hover-class="nav-hover" @tap="back">
        <NwIcon name="chevron-left" :size="22" />
      </view>
    </view>
    <view class="content">
      <text class="title">{{ t('pairTitle') }}</text>
      <text class="lead">{{ t('pairLead') }}</text>

      <view v-if="canScan" class="btn btn-primary" hover-class="btn-hover" @tap="scan">
        <NwIcon name="scan-line" :size="18" color="#FFFFFF" :stroke="2" />
        <text>{{ t('scan') }}</text>
      </view>

      <view class="field">
        <textarea
          v-model="link"
          class="input link"
          placeholder-class="ph"
          :placeholder="t('linkPh')"
          :auto-height="true"
          :maxlength="600"
          :show-confirm-bar="false"
        />
        <view class="row">
          <view class="btn btn-ghost grow" hover-class="btn-hover" @tap="paste">
            <NwIcon name="copy" :size="16" />
            <text>{{ t('pasteLink') }}</text>
          </view>
          <view class="btn btn-primary grow" :class="{ 'is-disabled': !link.trim() }" hover-class="btn-hover" @tap="link.trim() && submit()">
            <text>{{ t('connect') }}</text>
          </view>
        </view>
        <text v-if="error" class="error">{{ error }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  box-sizing: border-box;
  background: var(--paper);
}
.nav {
  height: 52px;
  display: flex;
  align-items: center;
  padding: 0 6px;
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
.content {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 12px 24px 32px;
  animation: rise-in 360ms var(--ease-out);
}
.title {
  font-size: 26px;
  font-weight: 650;
  letter-spacing: -0.02em;
}
.lead {
  font-size: 15px;
  line-height: 1.6;
  color: var(--ink-2);
  margin-bottom: 12px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.link {
  width: auto;
  height: auto;
  min-height: 72px;
  padding: 12px 14px;
  font-family: 'JetBrains Mono', Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.5;
  word-break: break-all;
}
.row {
  display: flex;
  gap: 10px;
}
.grow {
  flex: 1;
}
.error {
  font-size: 13px;
  color: var(--redline-ink);
  animation: rise-in 220ms var(--ease-out);
}
</style>
