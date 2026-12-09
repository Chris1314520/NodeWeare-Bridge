/**
 * v4.3 strings: undo instead of confirm, the command palette, the conversation context menu and
 * loading / failure states. Same shape as i18n-v42: one row per key, [中文, English, 日本語].
 */
export const V43 = {
  // ---------- Undo instead of confirm ----------
  undo: ['撤销', 'Undo', '元に戻す'],
  convDeletedUndo: ['已删除「{name}」', 'Deleted "{name}"', '「{name}」を削除しました'],
  settingsResetUndo: ['设置已恢复默认', 'Settings reset to defaults', '設定を既定に戻しました'],

  // ---------- Loading / failure ----------
  convLoading: ['正在读取对话…', 'Loading the conversation…', '会話を読み込み中…'],
  convLoadFailed: ['没读到这段对话，可能是连接断了。', 'Could not load this conversation. The connection may have dropped.', 'この会話を読み込めませんでした。接続が切れた可能性があります。'],

  // ---------- Command palette ----------
  paletteCmdPh: ['搜索对话、Agent，或输入要做的事…', 'Search chats and agents, or type what to do…', 'チャットや Agent を検索、またはやりたいことを入力…'],
  paletteHere: ['这段对话', 'This conversation', 'この会話'],
  paletteActions: ['操作', 'Actions', '操作'],
  paletteCmdHint: ['↑↓ 选择 · 回车执行 · 以 > 开头只看操作 · Esc 关闭', '↑↓ to move · Enter to run · start with > for actions only · Esc to close', '↑↓ で選択 · Enter で実行 · > で始めると操作のみ · Esc で閉じる'],
  cmdNewChat: ['新建对话', 'New conversation', '新しい会話'],
  cmdNewGroup: ['新建群聊', 'New group chat', '新しいグループ'],
  cmdSidebar: ['显示 / 隐藏侧栏', 'Show / hide sidebar', 'サイドバーの表示切替'],
  cmdSettings: ['打开设置', 'Open settings', '設定を開く'],
  cmdFind: ['在对话里搜索', 'Search in this conversation', 'この会話を検索'],
  cmdStop: ['停下 Agent', 'Stop the agent', 'Agent を停止'],
  cmdPanel: ['打开「{name}」面板', 'Open the {name} panel', '「{name}」パネルを開く'],

  // ---------- Network switch (was in the desktop menu bar) ----------
  lanOnHint: ['同一个 Wi-Fi 下的手机现在能连上这台电脑。', 'Phones on the same Wi-Fi can reach this computer now.', '同じ Wi-Fi のスマホからこのPCに接続できます。'],
  lanDisable: ['改回只有这台电脑能连', 'Back to this computer only', 'このPCのみに戻す'],

  // ---------- Shortcuts ----------
  scFind: ['在对话里搜索', 'Search in this conversation', 'この会話を検索'],
  scUndo: ['撤销刚才的删除 / 重置', 'Undo the last delete / reset', '直前の削除・リセットを元に戻す'],
  scMenu: ['侧栏对话：右键或 Shift+F10 打开菜单，F2 重命名', 'Sidebar chat: right-click or Shift+F10 for its menu, F2 to rename', 'サイドバーの会話：右クリック／Shift+F10 でメニュー、F2 で名前変更'],
} as const;

export type V43Key = keyof typeof V43;

export function v43Strings(index: 0 | 1 | 2): Record<V43Key, string> {
  return Object.fromEntries(Object.entries(V43).map(([k, v]) => [k, v[index]])) as Record<V43Key, string>;
}
