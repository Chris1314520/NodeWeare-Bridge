/**
 * The settings page content as data: sections → rows. Each row knows its own title / hint, so the
 * search box can filter across every section, and each section knows which settings group it resets.
 */
import React from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  BellRing,
  Bot,
  Brain,
  Clock,
  Coffee,
  Columns2,
  Contrast,
  CornerDownLeft,
  Cpu,
  Eraser,
  FileDiff,
  FolderOpen,
  FolderTree,
  FoldVertical,
  GitBranch,
  Globe,
  Hourglass,
  Info,
  Keyboard,
  Layers,
  ListTree,
  LockKeyhole,
  MessageCircle,
  MessageSquareDot,
  Paintbrush,
  Palette,
  PanelRightOpen,
  Play,
  QrCode,
  Radio,
  RotateCcw,
  Scale,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  SunMoon,
  Tag,
  Trash2,
  Type,
  Volume2,
  Smartphone,
  Wind,
  Zap,
} from 'lucide-react';
import { format, type Dict } from '../../lib/i18n';
import { nativeOpenDataDir, SESSION_PROVIDERS, useStore } from '../../state/store';
import { notify } from '../../state/notify';
import { Row, type BadgeColor } from '../../components/ios';
import { Button, Switch } from '../../components/primitives';
import { connectionScope } from '../DevicesPage';
import { SHORTCUTS } from '../../shell/useShortcuts';
import { BoolSetting, ChoiceSetting, SelectSetting, StepperSetting, TextSetting } from './controls';
import { LocalAgents } from './LocalAgents';

export type SectionId = 'general' | 'appearance' | 'chat' | 'threads' | 'agents' | 'diff' | 'workspace' | 'notifications' | 'shortcuts' | 'security' | 'about';

/** Section order, following T3 Code's settings: general first, maintenance last. */
const ORDER: SectionId[] = ['general', 'appearance', 'chat', 'threads', 'agents', 'diff', 'workspace', 'notifications', 'shortcuts', 'security', 'about'];

export interface SettingItem {
  key: string;
  title: string;
  hint?: string;
  node: React.ReactNode;
}

export interface Section {
  id: SectionId;
  title: string;
  icon: LucideIcon;
  color: BadgeColor;
  /** Settings group restored by "reset this group" (none for info-only sections). */
  resetScope?: string;
  items: SettingItem[];
  /** Free-form content after the rows (agent list, rule list…). Hidden while searching. */
  extra?: React.ReactNode;
}

const item = (key: string, title: string, hint: string | undefined, node: React.ReactNode): SettingItem => ({ key, title, hint, node });

function RedlineRules({ t }: { t: Dict }) {
  const rules = [t.rule1, t.rule2, t.rule3, t.rule4, t.rule5, t.rule6, t.rule7, t.rule8];
  return (
    <div className="rule-card">
      <div className="rule-head">
        <ShieldAlert size={16} strokeWidth={2} />
        <span>{t.redlineRules}</span>
      </div>
      <p className="hint">{t.redlineRulesHint}</p>
      <ol className="rule-list">
        {rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ol>
    </div>
  );
}

function ShortcutTable({ t }: { t: Dict }) {
  return (
    <div className="shortcut-table">
      {SHORTCUTS.map((s) => (
        <div key={s.label} className="shortcut-row">
          <span>{t[s.label]}</span>
          <span className="kbd-group">
            {s.keys.split(' / ').map((combo) => (
              <kbd key={combo}>{combo}</kbd>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

export function useSections(): Section[] {
  const { state, t, settings, actions } = useStore();
  const sessionAgents = state.localAgents.filter((a) => a.installed && SESSION_PROVIDERS.has(a.provider));
  const effortOptions: Array<[string, string]> = [
    ['', t.effortDefault],
    ['low', t.effortLow],
    ['medium', t.effortMedium],
    ['high', t.effortHigh],
    ['xhigh', t.effortXhigh],
    ['max', t.effortMax],
  ];
  const prefix = settings['workspace.branchPrefix'];
  const branchExample = `${prefix && !/[/-]$/.test(prefix) ? `${prefix}/` : prefix}fix-login-k3x9`;
  const d = state.device;
  const openDataDir = nativeOpenDataDir();

  const testNotification = async () => {
    const ok = await notify('NodeWeare', t.notifyTestBody, { sound: settings['notifications.sound'] });
    if (!ok) actions.toast(t.notifyBlocked, 'error');
  };

  const sections: Section[] = [
    {
      id: 'general',
      title: t.secGeneral,
      icon: Globe,
      color: 'blue',
      items: [
        item('lang', t.languageLabel, undefined, <ChoiceSetting k="appearance.language" icon={Globe} color="blue" title={t.languageLabel} options={[['auto', t.langAuto], ['zh', '中文'], ['en', 'English'], ['ja', '日本語']]} />),
        item('time', t.timeFormat, undefined, <ChoiceSetting k="chat.timeFormat" icon={Clock} color="gray" title={t.timeFormat} options={[['system', t.timeSystem], ['12h', t.time12], ['24h', t.time24]]} />),
        item('send', t.sendShortcut, undefined, <ChoiceSetting k="chat.sendShortcut" icon={CornerDownLeft} color="blue" title={t.sendShortcut} options={[['enter', t.sendEnter], ['mod-enter', t.sendModEnter]]} />),
      ],
    },
    {
      id: 'appearance',
      title: t.secAppearance,
      icon: Palette,
      color: 'purple',
      resetScope: 'appearance',
      items: [
        item('theme', t.appearance, undefined, <ChoiceSetting k="appearance.theme" icon={SunMoon} color="indigo" title={t.appearance} options={[['system', t.themeSystem], ['light', t.themeLight], ['dark', t.themeDark]]} />),
        item('size', t.textSize, undefined, <ChoiceSetting k="appearance.textSize" icon={Type} color="slate" title={t.textSize} options={[['small', t.sizeSmall], ['medium', t.sizeMedium], ['large', t.sizeLarge]]} />),
        item('contrast', t.contrast, undefined, <ChoiceSetting k="appearance.contrast" icon={Contrast} color="gray" title={t.contrast} options={[['standard', t.contrastStandard], ['high', t.contrastHigh]]} />),
        item('icons', t.showAgentIcons, t.showAgentIconsHint, <BoolSetting k="appearance.showAgentIcons" icon={Bot} color="teal" title={t.showAgentIcons} hint={t.showAgentIconsHint} />),
        item('splash', t.launchSplash, t.launchSplashHint, <BoolSetting k="appearance.splash" icon={Sparkles} color="purple" title={t.launchSplash} hint={t.launchSplashHint} />),
        item('preview', t.previewSplash, undefined, <Row icon={Play} color="green" title={t.previewSplash} onClick={actions.replaySplash} />),
        item('motion', t.reduceMotion, t.reduceMotionHint, <BoolSetting k="appearance.reduceMotion" icon={Wind} color="orange" title={t.reduceMotion} hint={t.reduceMotionHint} />),
      ],
    },
    {
      id: 'chat',
      title: t.secChat,
      icon: MessageCircle,
      color: 'blue',
      resetScope: 'chat',
      items: [
        item('follow', t.followUp, t.followUpHint, <ChoiceSetting k="chat.followUp" icon={Send} color="indigo" title={t.followUp} hint={t.followUpHint} options={[['queue', t.followQueue], ['steer', t.followSteer]]} />),
        item('tools', t.toolDisplay, undefined, <ChoiceSetting k="chat.toolDisplay" icon={ListTree} color="teal" title={t.toolDisplay} options={[['collapsed', t.toolCollapsed], ['expanded', t.toolExpanded]]} />),
        item('stream', t.streaming, t.streamingHint, <BoolSetting k="chat.streaming" icon={Zap} color="orange" title={t.streaming} hint={t.streamingHint} />),
        item('width', t.chatWidth, undefined, <ChoiceSetting k="chat.width" icon={Columns2} color="slate" title={t.chatWidth} options={[['standard', t.widthStandard], ['wide', t.widthWide]]} />),
      ],
    },
    {
      id: 'agents',
      title: t.secAgentsV4,
      icon: Bot,
      color: 'indigo',
      resetScope: 'agents',
      extra: <LocalAgents />,
      items: [
        item('agent', t.defaultAgent, undefined, <SelectSetting k="agents.defaultAgent" icon={Bot} color="indigo" title={t.defaultAgent} options={[['', t.firstReady], ...sessionAgents.map((a) => [a.ref, a.name] as [string, string])]} />),
        item('claude', t.claudeModel, t.modelDefaultPh, <TextSetting k="agents.claudeModel" icon={Cpu} color="orange" title={t.claudeModel} placeholder={t.modelDefaultPh} />),
        item('codex', t.codexModel, t.modelDefaultPh, <TextSetting k="agents.codexModel" icon={Cpu} color="slate" title={t.codexModel} placeholder={t.modelDefaultPh} />),
        item('effort', t.defaultEffort, undefined, <SelectSetting k="agents.defaultEffort" icon={Brain} color="pink" title={t.defaultEffort} options={effortOptions} />),
        item('perm', t.defaultPermission, undefined, <ChoiceSetting k="agents.defaultPermission" icon={Shield} color="green" title={t.defaultPermission} options={[['supervised', t.permSupervised], ['edits', t.permEdits], ['full', t.permFull]]} />),
        item('fallback', t.fallbackModel, t.fallbackHint, <TextSetting k="agents.fallbackModel" icon={RotateCcw} color="gray" title={t.fallbackModel} hint={t.fallbackHint} placeholder="claude-sonnet-5-5" />),
        item('title', t.autoTitle, t.autoTitleHint, <BoolSetting k="agents.autoTitle" icon={Tag} color="teal" title={t.autoTitle} hint={t.autoTitleHint} />),
      ],
    },
    {
      id: 'threads',
      title: t.secSessions,
      icon: Layers,
      color: 'orange',
      resetScope: 'threads',
      items: [
        item('max', t.maxConcurrent, t.maxConcurrentHint, <StepperSetting k="threads.maxConcurrent" min={1} max={8} icon={Layers} color="orange" title={t.maxConcurrent} hint={t.maxConcurrentHint} render={(n) => format(t.nAtOnce, { n })} />),
        item('awake', t.keepAwake, t.keepAwakeHint, <BoolSetting k="threads.keepAwake" icon={Coffee} color="pink" title={t.keepAwake} hint={t.keepAwakeHint} />),
        item('resume', t.resumeAfterLimit, t.resumeAfterLimitHint, <BoolSetting k="threads.resumeAfterLimit" icon={Hourglass} color="teal" title={t.resumeAfterLimit} hint={t.resumeAfterLimitHint} />),
      ],
    },
    {
      id: 'workspace',
      title: t.secWorkspace,
      icon: FolderTree,
      color: 'green',
      resetScope: 'workspace',
      items: [
        item('isolate', t.isolateByDefault, t.isolateByDefaultHint, <BoolSetting k="workspace.isolateByDefault" icon={GitBranch} color="green" title={t.isolateByDefault} hint={t.isolateByDefaultHint} />),
        item('dir', t.worktreeDir, undefined, <TextSetting k="workspace.worktreeDir" folder icon={FolderTree} color="teal" title={t.worktreeDir} placeholder={t.worktreeDirDefault} />),
        item('prefix', t.branchPrefix, undefined, <TextSetting k="workspace.branchPrefix" icon={GitBranch} color="indigo" title={t.branchPrefix} hint={format(t.branchPrefixHint, { example: branchExample })} />),
        item('cleanup', t.cleanupOnDelete, t.cleanupOnDeleteHint, <BoolSetting k="workspace.cleanupOnDelete" icon={Trash2} color="red" title={t.cleanupOnDelete} hint={t.cleanupOnDeleteHint} />),
      ],
    },
    {
      id: 'diff',
      title: t.secDiffPr,
      icon: FileDiff,
      color: 'pink',
      resetScope: 'diff',
      items: [
        item('layout', t.diffLayout, undefined, <ChoiceSetting k="diff.layout" icon={Columns2} color="blue" title={t.diffLayout} options={[['stacked', t.diffStacked], ['split', t.diffSplit]]} />),
        item('colors', t.diffColors, t.diffColorsHint, <ChoiceSetting k="diff.colors" icon={Paintbrush} color="pink" title={t.diffColors} hint={t.diffColorsHint} options={[['red-green', t.colorsRedGreen], ['blue-orange', t.colorsBlueOrange]]} />),
        item('ws', t.ignoreWhitespace, undefined, <BoolSetting k="diff.ignoreWhitespace" icon={Eraser} color="gray" title={t.ignoreWhitespace} />),
        item('collapse', t.collapseFiles, undefined, <BoolSetting k="diff.collapseFiles" icon={FoldVertical} color="slate" title={t.collapseFiles} />),
        item('open', t.openOnFinish, undefined, <BoolSetting k="diff.openOnFinish" icon={PanelRightOpen} color="green" title={t.openOnFinish} />),
      ],
    },
    {
      id: 'notifications',
      title: t.secNotifications,
      icon: Bell,
      color: 'red',
      resetScope: 'notifications',
      items: [
        item('done', t.notifyDone, undefined, <BoolSetting k="notifications.onDone" icon={BellRing} color="red" title={t.notifyDone} />),
        item('approval', t.notifyApproval, undefined, <BoolSetting k="notifications.onApproval" icon={ShieldAlert} color="orange" title={t.notifyApproval} />),
        item('sound', t.notifySound, undefined, <BoolSetting k="notifications.sound" icon={Volume2} color="pink" title={t.notifySound} />),
        item('toasts', t.notifyToasts, t.notifyToastsHint, <BoolSetting k="notifications.toasts" icon={MessageSquareDot} color="blue" title={t.notifyToasts} hint={t.notifyToastsHint} />),
        item('test', t.testNotification, undefined, <Row icon={Play} color="green" title={t.testNotification} onClick={testNotification} />),
      ],
    },
    {
      id: 'security',
      title: t.secDevices,
      icon: Shield,
      color: 'slate',
      items: d
        ? [
            item('away', t.awayMode, t.awayModeHint, (
              <Row icon={LockKeyhole} color="red" title={t.awayMode} hint={t.awayModeHint}>
                <Switch label={t.awayMode} checked={d.awayMode} onChange={(v) => actions.setAway(v)} />
              </Row>
            )),
            item('scope', t.connectionMode, undefined, <Row icon={Radio} color="blue" title={t.connectionMode} hint={t.connectionHint} value={connectionScope(d.publicOrigin, d.tunnel, t)} />),
            item('relay', t.relayAddress, undefined, <Row icon={Globe} color="teal" title={t.relayAddress} value={<span className="mono">{d.publicOrigin}</span>} />),
            item('pair', t.goPair, undefined, <Row icon={QrCode} color="green" title={t.pairPhone} onClick={() => actions.setNav('devices')} />),
            item('live', t.phoneLiveView, t.phoneLiveViewHint, <BoolSetting k="devices.phoneLiveView" icon={Smartphone} color="purple" title={t.phoneLiveView} hint={t.phoneLiveViewHint} />),
          ]
        : [],
      extra: <RedlineRules t={t} />,
    },
    {
      id: 'shortcuts',
      title: t.secShortcuts,
      icon: Keyboard,
      color: 'gray',
      items: [],
      extra: <ShortcutTable t={t} />,
    },
    {
      id: 'about',
      title: t.secAbout,
      icon: Info,
      color: 'gray',
      items: [
        item('version', t.version, undefined, <Row icon={Info} color="blue" title={t.version} value={<span className="mono">{state.app?.version || '—'}</span>} />),
        item('data', t.dataDir, undefined, (
          <Row icon={FolderOpen} color="teal" title={t.dataDir} hint={<span className="mono">{state.app?.dataDir || '—'}</span>}>
            {openDataDir ? (
              <Button size="sm" onClick={() => openDataDir()}>
                {t.openFolder}
              </Button>
            ) : null}
          </Row>
        )),
        item('license', t.license, undefined, <Row icon={Scale} color="gray" title={t.license} value="MIT" />),
        item('reset', t.resetAllSettings, undefined, <Row icon={RotateCcw} color="red" danger title={t.resetAllSettings} onClick={() => window.confirm(t.resetAllConfirm) && actions.resetSettings(null)} />),
      ],
    },
  ];
  return ORDER.map((id) => sections.find((sec) => sec.id === id)).filter((sec): sec is Section => Boolean(sec));
}
