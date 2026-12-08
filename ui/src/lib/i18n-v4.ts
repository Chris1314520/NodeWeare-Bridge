/**
 * v4.0 UI copy: the Claude Code / Codex-style shell — sidebar with a project tree, the new-chat home,
 * the conversation header, the search palette and the regrouped settings.
 * Same shape as i18n-v3: one row per key, [中文, English, 日本語].
 */
export const V4 = {
  // ---------- Sidebar ----------
  sbNewChat: ['新建对话', 'New chat', '新しいチャット'],
  sbSearch: ['搜索', 'Search', '検索'],
  sbAgents: ['Agent 与角色', 'Agents & roles', 'Agent とロール'],
  sbMore: ['更多', 'More', 'その他'],
  sbPinned: ['置顶', 'Pinned', 'ピン留め'],
  sbProjects: ['项目', 'Projects', 'プロジェクト'],
  sbGroups: ['群聊', 'Groups', 'グループ'],
  sbChats: ['本计算机', 'This computer', 'この PC'],
  sbNewInProject: ['在这个项目里新建对话', 'New chat in this project', 'このプロジェクトで新規チャット'],
  sbCollapse: ['收起侧栏', 'Hide sidebar', 'サイドバーを隠す'],
  sbExpand: ['展开侧栏', 'Show sidebar', 'サイドバーを表示'],
  sbPending: ['{n} 项等你批准', '{n} waiting for you', '{n} 件が承認待ち'],
  sbShowMore: ['再显示 {n} 个', 'Show {n} more', 'さらに {n} 件'],
  sbShowLess: ['收起', 'Show less', '折りたたむ'],
  sbEmpty: ['还没有对话。点上面的「新建对话」开始。', 'No chats yet. Start one with New chat.', 'まだチャットはありません。「新しいチャット」から始めましょう。'],
  sbQueued: ['等空位', 'Waiting', '待機中'],
  sbSchedule: ['调度总览', 'Run queue', '実行キュー'],
  sbApprovals: ['审批记录', 'Approvals', '承認の記録'],
  sbDevices: ['设备与手机', 'Devices & phone', 'デバイスとスマホ'],
  sbAccount: ['我的账号', 'Account', 'アカウント'],
  sbSettings: ['设置', 'Settings', '設定'],
  sbBack: ['返回', 'Back', '戻る'],
  sbThisPc: ['本机', 'This PC', 'この PC'],
  sbConnected: ['已连接', 'Connected', '接続中'],
  searchRolesPh: ['搜索 Agent 和角色', 'Search agents and roles', 'Agent とロールを検索'],

  // ---------- New-chat home ----------
  homeTitle: ['今天想做点什么？', 'What should we work on?', '今日は何をしますか？'],
  homeHint: ['选一个 Agent，默认在本计算机上干活；要改某个项目，就选那个项目文件夹。', 'Pick an agent. It works on this computer unless you pick a project folder.', 'Agent を選びます。プロジェクトのフォルダを選ばなければ、この PC 上で作業します。'],
  homeComputer: ['本计算机', 'This computer', 'この PC'],
  homeComputerHint: ['从你的用户文件夹开始，整台电脑都能用', 'Starts in your home folder; the whole computer is in reach', 'ホームフォルダから始め、PC 全体を使えます'],
  homePhComputer: ['在本计算机上，让 {name} 做点什么…', 'What should {name} do on this computer?', 'この PC で {name} に何をしてもらいますか…'],
  homePhChat: ['和 {name} 说点什么…', 'Message {name}…', '{name} にメッセージ…'],
  homePhTask: ['描述要在 {folder} 里做的事…', 'Describe what to do in {folder}…', '{folder} でやることを書いてください…'],
  homeAgent: ['Agent', 'Agent', 'Agent'],
  homeFolder: ['项目文件夹', 'Project folder', 'プロジェクトフォルダ'],
  homeNoFolder: ['不选（只聊天）', 'None (chat only)', 'なし（チャットのみ）'],
  homePickFolder: ['选择文件夹…', 'Choose folder…', 'フォルダを選択…'],
  homeFolderPh: ['粘贴文件夹路径，回车确定', 'Paste a folder path, then Enter', 'フォルダのパスを貼り付けて Enter'],
  homeChatOnlyAgent: ['{name} 只能聊天，不能在文件夹里干活', '{name} can chat but cannot work in a folder', '{name} はチャットのみで、フォルダでは作業できません'],
  homeWhere: ['在哪改', 'Where to work', '作業場所'],
  homeIsolated: ['独立工作区', 'Separate worktree', '独立ワークツリー'],
  homeIsolatedHint: ['新开一个分支副本，不碰你正在改的文件', 'A new branch copy; your working files stay untouched', '新しいブランチのコピーで作業し、手元のファイルには触れません'],
  homeInPlace: ['直接在文件夹里改', 'In the folder itself', 'フォルダで直接'],
  homeInPlaceHint: ['改动直接落在这个文件夹', 'Changes land straight in this folder', '変更はこのフォルダに直接入ります'],
  homeNeedsCommit: ['这个仓库还没有提交，只能直接在文件夹里改', 'This repository has no commits yet, so it works in the folder itself', 'まだコミットがないため、フォルダで直接作業します'],
  homeNotGit: ['不是 Git 仓库，只能直接在文件夹里改', 'Not a Git repository, so it works in the folder itself', 'Git リポジトリではないため、フォルダで直接作業します'],
  homeNoAgents: ['还没有能用的 Agent。去 设置 → Agent 装好并登录 Claude Code 或 Codex。', 'No agent is ready. Install and sign in to Claude Code or Codex in Settings → Agents.', '使える Agent がありません。設定 → Agent で Claude Code か Codex を用意してください。'],
  homeOrGroup: ['想让几个 Agent 一起讨论？', 'Want several agents to work together?', '複数の Agent で話し合いますか？'],
  homeRoles: ['角色', 'Roles', 'ロール'],

  // ---------- Conversation header ----------
  convOptions: ['对话选项', 'Chat options', 'チャットのオプション'],
  panelOpen: ['打开{name}', 'Open {name}', '{name}を開く'],

  // ---------- Search palette ----------
  palettePh: ['搜索对话、项目、Agent…', 'Search chats, projects, agents…', 'チャット・プロジェクト・Agent を検索…'],
  paletteChats: ['对话', 'Chats', 'チャット'],
  paletteAgents: ['Agent 与角色', 'Agents & roles', 'Agent とロール'],
  paletteGo: ['前往', 'Go to', '移動'],
  paletteHint: ['↑↓ 选择 · 回车打开 · Esc 关闭', '↑↓ to move · Enter to open · Esc to close', '↑↓ で選択 · Enter で開く · Esc で閉じる'],

  // ---------- Settings (T3 Code grouping) ----------
  secGeneral: ['通用', 'General', '一般'],
  secAgentsV4: ['Agent', 'Agents', 'Agent'],
  secSessions: ['会话', 'Threads', 'スレッド'],
  secDiffPr: ['差异与 PR', 'Diffs & pull requests', '差分と PR'],
  secDevices: ['设备与安全', 'Devices & security', 'デバイスとセキュリティ'],
  agentDefaultsTitle: ['新对话默认用', 'Defaults for new chats', '新しいチャットの既定'],
  installedAgentsTitle: ['本机装的 Agent', 'Agents on this PC', 'この PC の Agent'],

  // ---------- Shortcuts ----------
  scNewChat: ['新建对话', 'New chat', '新しいチャット'],
  scSidebar: ['收起 / 展开侧栏', 'Hide / show sidebar', 'サイドバーの表示切替'],
  scPalette: ['搜索对话和 Agent', 'Search chats and agents', 'チャットと Agent を検索'],
} as const;

export type V4Key = keyof typeof V4;

export function v4Strings(index: 0 | 1 | 2): Record<V4Key, string> {
  return Object.fromEntries(Object.entries(V4).map(([k, v]) => [k, v[index]])) as Record<V4Key, string>;
}
