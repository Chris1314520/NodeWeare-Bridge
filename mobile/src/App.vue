<script setup>
import { onLaunch, onShow } from '@dcloudio/uni-app';
import { actions } from './core/session.js';

onLaunch((options) => {
  const demo = Boolean(options?.query?.demo) || (typeof location !== 'undefined' && /[?&]demo=1/.test(location.search));
  actions.boot({ demo });
});

onShow(() => actions.resume());
</script>

<style>
/* Tokens mirror DESIGN.md (shared with the desktop UI). */
page {
  --paper: #faf8f4;
  --paper-2: #f3f0e9;
  --paper-3: #ece7de;
  --line: #e4ded3;
  --line-strong: #d6cfc2;
  --ink: #1c1b18;
  --ink-2: #5f5b53;
  --ink-3: #8a857b;
  --accent: #2b4fd8;
  --accent-ink: #1f3cb0;
  --accent-soft: #e8edfc;
  --redline: #c43d22;
  --redline-ink: #a3301a;
  --redline-soft: #fbeae4;
  --ok: #2e7a4e;
  --ok-soft: #e3f1e8;
  --warn: #a86a12;
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-in: cubic-bezier(0.5, 0, 0.75, 0);
  --rise: 6px;

  background: var(--paper);
  color: var(--ink);
  font-family: system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', sans-serif;
  font-size: 15px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
}

@media (prefers-reduced-motion: reduce) {
  page {
    --rise: 0px;
  }
}

/* ---- shared atoms ---- */
.btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 46px;
  padding: 0 18px;
  border-radius: 12px;
  font-size: 15px;
  font-weight: 500;
  transition: transform 140ms var(--ease-out), background-color 140ms, opacity 140ms;
}
.btn-hover {
  transform: scale(0.97);
  opacity: 0.9;
}
.btn-primary {
  background: var(--accent);
  color: #fff;
}
.btn-ghost {
  background: #fff;
  color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--line-strong);
}
.btn-quiet {
  color: var(--ink-2);
}
.btn-ok {
  background: var(--ok);
  color: #fff;
}
.btn-danger {
  background: #fff;
  color: var(--redline-ink);
  box-shadow: inset 0 0 0 1px rgba(196, 61, 34, 0.35);
}
.btn[disabled],
.btn.is-disabled {
  opacity: 0.45;
}

.input {
  height: 44px;
  padding: 0 14px;
  border-radius: 12px;
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--line-strong);
  font-size: 15px;
  color: var(--ink);
}
.ph {
  color: var(--ink-3);
}

.mono {
  font-family: 'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.hint {
  font-size: 13px;
  line-height: 1.5;
  color: var(--ink-2);
}
.section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-2);
}

@keyframes fade-in {
  from {
    opacity: 0;
  }
}
@keyframes rise-in {
  from {
    opacity: 0;
    transform: translateY(var(--rise));
  }
}
</style>
