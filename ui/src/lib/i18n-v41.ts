/**
 * v4.1 UI copy: attachments, @files, the / menu, plan mode, the agent's to-do list, sub-agents,
 * compaction notices and the quota banner.
 * Same shape as i18n-v3: one row per key, [中文, English, 日本語].
 */
export const V41 = {
  // ---------- Attachments ----------
  attachAdd: ['添加图片或文件', 'Add images or files', '画像やファイルを追加'],
  attachRemove: ['移除 {name}', 'Remove {name}', '{name} を外す'],
  attachUploading: ['正在上传…', 'Uploading…', 'アップロード中…'],
  attachFailed: ['{name} 上传失败：{error}', 'Could not attach {name}: {error}', '{name} を添付できません：{error}'],
  attachTooBig: ['{name} 太大了（单个文件最大 15 MB）', '{name} is too large (15 MB per file)', '{name} は大きすぎます（1 ファイル 15 MB まで）'],
  attachTooMany: ['一条消息最多带 10 个文件', 'At most 10 files per message', '1 メッセージ 10 ファイルまで'],
  attachDrop: ['松开就能添加', 'Drop to attach', 'ドロップして添付'],
  attachWait: ['等附件传完再发', 'Wait for the attachments to finish', '添付の完了を待ってください'],
  attachOpen: ['打开 {name}', 'Open {name}', '{name} を開く'],

  // ---------- @ and / menus ----------
  suggestFiles: ['项目里的文件', 'Files in this project', 'プロジェクトのファイル'],
  suggestMembers: ['群成员', 'Members', 'メンバー'],
  suggestNoFolder: ['这个对话没有项目文件夹，@ 只能点名成员', 'This chat has no project folder', 'このチャットにはプロジェクトフォルダがありません'],
  suggestNone: ['没有匹配的', 'No matches', '一致なし'],
  suggestHint: ['↑↓ 选择 · Tab / 回车 填入 · Esc 关闭', '↑↓ to move · Tab / Enter to insert · Esc to close', '↑↓ で選択 · Tab / Enter で挿入 · Esc で閉じる'],
  slashBuiltin: ['常用', 'Built-in', '標準'],
  slashCommands: ['命令', 'Commands', 'コマンド'],
  slashSkills: ['技能', 'Skills', 'スキル'],
  slashPrompts: ['提示词', 'Prompts', 'プロンプト'],
  slashProject: ['本项目', 'Project', 'プロジェクト'],
  cmdNew: ['新建对话', 'Start a new chat', '新しいチャット'],
  cmdPlan: ['切换计划模式：先出方案，批了再动手', 'Toggle plan mode: plan first, act after you approve', '計画モードの切替：先に計画、承認後に作業'],
  cmdCompact: ['压缩上下文，给后面的对话腾地方', 'Compact the context to free up room', 'コンテキストを圧縮して余裕を作る'],
  cmdClear: ['换新会话：Agent 忘掉之前聊的', 'New session: the agent forgets this chat so far', '新しいセッション：これまでの内容を忘れる'],

  // ---------- Plan mode ----------
  planMode: ['计划模式', 'Plan mode', '計画モード'],
  planModeHint: ['先让 Agent 出方案，不改任何文件；你批准后再动手（Shift+Tab 切换）', 'The agent writes a plan and changes nothing until you approve it (Shift+Tab)', 'Agent は計画だけを書き、承認するまで何も変えません（Shift+Tab）'],
  planOn: ['计划模式已打开', 'Plan mode on', '計画モード オン'],
  planOff: ['计划模式已关闭', 'Plan mode off', '計画モード オフ'],
  planPlaceholder: ['描述要做的事，Agent 会先给方案…', 'Describe the work; the agent will plan it first…', 'やることを書くと、Agent がまず計画します…'],
  planCardTitle: ['方案', 'Plan', '計画'],
  planApprove: ['按这个方案开始做', 'Start on this plan', 'この計画で始める'],
  planApproveText: ['方案可以，按这个方案开始做。', 'The plan looks good. Go ahead and implement it.', 'この計画で進めてください。'],
  planRevise: ['再改改', 'Revise', '修正する'],
  planSentTag: ['计划', 'Plan', '計画'],

  // ---------- To-dos, sub-agents, compaction ----------
  todosTitle: ['任务清单', 'To-dos', 'ToDo'],
  todosProgress: ['{done} / {total} 完成', '{done} of {total} done', '{done} / {total} 完了'],
  todosEmpty: ['Agent 列了待办清单会显示在这里。', 'The agent’s to-do list shows up here.', 'Agent の ToDo リストがここに表示されます。'],
  subagentsTitle: ['子 Agent', 'Sub-agents', 'サブエージェント'],
  subagentStarted: ['子 Agent 开工：{what}', 'Sub-agent started: {what}', 'サブエージェント開始：{what}'],
  subagentTools: ['{n} 步', '{n} steps', '{n} ステップ'],
  subagentDone: ['已完成', 'Done', '完了'],
  subagentFailed: ['出错', 'Failed', '失敗'],
  subagentStopped: ['已停止', 'Stopped', '停止'],
  compactedAuto: ['上下文快满了，已自动压缩（{before} → {after}）', 'Context was full and was compacted automatically ({before} → {after})', 'コンテキストを自動で圧縮しました（{before} → {after}）'],
  compactedManual: ['上下文已压缩（{before} → {after}）', 'Context compacted ({before} → {after})', 'コンテキストを圧縮しました（{before} → {after}）'],
  tokensK: ['{n}k 词元', '{n}k tokens', '{n}k トークン'],

  // ---------- Quota ----------
  quotaHit: ['{agent} 的额度用完了', '{agent} is out of quota', '{agent} の使用枠が上限に達しました'],
  quotaBack: ['大约 {time} 恢复', 'Back around {time}', '{time} ごろ回復'],
  quotaUnknown: ['恢复时间不确定，晚点再试', 'No reset time given; try again later', '回復時刻は不明です。後で試してください'],
  quotaAuto: ['恢复后会自动接着做', 'It will continue by itself when the quota is back', '回復したら自動で続けます'],
  quotaAutoAt: ['{time} 自动接着做', 'Continues by itself at {time}', '{time} に自動で続行'],
  quotaContinue: ['现在继续', 'Continue now', '今すぐ続ける'],
  quotaContinueText: ['继续', 'Continue', '続けて'],
  quotaWarn: ['{agent} 的额度快用完了{pct}', '{agent} is close to its quota{pct}', '{agent} の使用枠が残りわずかです{pct}'],
  quotaPct: ['（已用 {n}%）', ' ({n}% used)', '（{n}% 使用）'],
  quotaInline: ['额度用完，停在这里', 'Stopped here: out of quota', '使用枠の上限で停止'],
  autoSentTag: ['自动发送', 'Sent automatically', '自動送信'],
  lanHintButton: ['现在只有这台电脑自己能连。手机和电脑连同一个 Wi-Fi，点下面的按钮，NodeWeare 会重启一次，之后手机扫码就能连上。', 'Only this computer can connect right now. Put the phone on the same Wi-Fi, press the button below, and NodeWeare restarts once; then scan the code with the phone.', '今はこの PC からしか接続できません。スマホを同じ Wi-Fi につなぎ、下のボタンを押すと NodeWeare が一度再起動し、スマホでコードを読み取れば接続できます。'],
  lanEnable: ['让手机能连上这台电脑', 'Let my phone connect', 'スマホから接続できるようにする'],
  phoneLiveView: ['手机可以实时看 Agent 干活', 'Phone can watch agents work live', 'スマホで Agent の作業をリアルタイムに見る'],
  phoneLiveViewHint: ['配对的手机能看到每个对话的进度、步骤和回复，也能让它停下；不能派活、不能批准', 'The paired phone sees each conversation\'s progress, steps and replies and can stop it; it cannot send work or approve', 'ペアリングしたスマホは進捗・手順・返信を見て停止できます。作業の依頼や承認はできません'],
  resumeAfterLimit: ['额度恢复后自动继续', 'Continue when quota is back', '使用枠が戻ったら自動で続行'],
  resumeAfterLimitHint: ['Claude / Codex 额度用完时，等恢复后自动发一句「继续」', 'When Claude / Codex run out of quota, send “continue” once it resets', '使用枠が尽きたら、回復後に「続けて」を自動送信します'],

  // ---------- Commands sent ----------
  commandTag: ['命令 /{name}', 'Command /{name}', 'コマンド /{name}'],
} as const;

export type V41Key = keyof typeof V41;

export function v41Strings(index: 0 | 1 | 2): Record<V41Key, string> {
  return Object.fromEntries(Object.entries(V41).map(([k, v]) => [k, v[index]])) as Record<V41Key, string>;
}
