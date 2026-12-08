/**
 * v3.1 UI copy: agent profile cards and roles, group members, the new group modes and quote replies.
 * Same shape as i18n-v3: one row per key, [中文, English, 日本語].
 */
export const V31 = {
  // ---------- Agents page ----------
  filterContacts: ['联系人', 'Contacts', '連絡先'],
  sectionRoles: ['我的角色', 'My roles', 'マイロール'],
  sectionEngines: ['已装的 Agent', 'Installed agents', 'インストール済み Agent'],
  newRole: ['新建角色', 'New role', 'ロールを作成'],
  tapForProfile: ['点开看资料卡', 'Open profile', 'プロフィールを開く'],
  rolesEmpty: ['还没有角色。基于 Claude、Codex 等建一个：起名字、写长期指令，同一个引擎可以建好几个不同角色。', 'No roles yet. Build one on Claude, Codex and others: give it a name and standing instructions. One engine can back several roles.', 'ロールはまだありません。Claude や Codex をもとに、名前と常設の指示を決めて作れます。'],

  // ---------- Profile card ----------
  profileTitle: ['资料卡', 'Profile', 'プロフィール'],
  roleBadge: ['角色', 'Role', 'ロール'],
  runsOn: ['基于 {name}', 'Runs on {name}', '{name} ベース'],
  sendMessage: ['发消息', 'Message', 'メッセージ'],
  newTaskWith: ['让它干活', 'Put it to work', '作業を頼む'],
  editRole: ['编辑', 'Edit', '編集'],
  deleteRole: ['删除角色', 'Delete role', 'ロールを削除'],
  confirmDeleteRole: ['删除角色「{name}」？和它的单聊会一起删掉；群聊和任务里它会显示为不可用。', 'Delete the role "{name}"? Its one-to-one chat goes too; groups and tasks will show it as unavailable.', 'ロール「{name}」を削除しますか？個別チャットも削除され、グループやタスクでは利用不可と表示されます。'],
  makeRoleFrom: ['基于它新建角色', 'New role based on it', 'これを元にロール作成'],
  instructionsLabel: ['长期指令', 'Standing instructions', '常設の指示'],
  instructionsPh: ['比如：你是严格的代码审查员，只指出问题和风险，不直接改代码。', 'e.g. You are a strict code reviewer: point out problems and risks, never edit code yourself.', '例：あなたは厳格なコードレビュアーです。問題とリスクだけを指摘し、コードは直接編集しません。'],
  instructionsHint: ['每次对话都会带上，像给同事的岗位说明', 'Sent with every turn, like a job description', '毎回送られる、職務記述書のようなもの'],
  noInstructions: ['还没写长期指令', 'No standing instructions yet', 'まだ常設の指示はありません'],
  engineLabel: ['引擎', 'Engine', 'エンジン'],
  statusLabel: ['状态', 'Status', '状態'],
  statusReady: ['可以用', 'Ready', '利用可能'],
  whereLabel: ['所在电脑', 'Computer', 'PC'],
  skillsLabel: ['能力', 'Skills', '能力'],
  folderLabel: ['工作文件夹', 'Working folder', '作業フォルダ'],
  folderNone: ['不指定（只聊天）', 'None (chat only)', 'なし（チャットのみ）'],
  folderRoleHint: ['指定后，单聊和群聊里它也会在这个文件夹里动手干活', 'With a folder it also works there in chats and groups', '指定すると、チャットやグループでもこのフォルダで作業します'],
  maxAtOnce: ['同时最多跑', 'At most at once', '同時実行の上限'],
  maxAtOnceHint: ['只管这个角色；全局上限在 设置 → 线程', 'This role only; the overall cap is in Settings → Threads', 'このロールのみ。全体の上限は 設定 → スレッド'],
  followGlobal: ['不单独限制', 'No own limit', '個別制限なし'],
  nAtOnce: ['{n} 个', '{n}', '{n} 件'],
  fallbackLabel: ['备用模型', 'Backup model', '予備モデル'],
  fallbackHint: ['主模型额度用完或出错时换用（仅 Claude）', 'Used when the main model is out of quota (Claude only)', 'メインモデルが使えないときに使用（Claude のみ）'],
  nameLabel: ['名字', 'Name', '名前'],
  namePh: ['比如：审稿人', 'e.g. Reviewer', '例：レビュアー'],
  handleLabel: ['群里 @ 它用', '@handle in groups', 'グループでの @'],
  handleHint: ['留空会按名字自动起；重名会自动加数字', 'Leave empty to derive from the name; clashes get a number', '空欄なら名前から自動。重複時は番号付き'],
  avatarLabel: ['头像', 'Avatar', 'アバター'],
  emojiLabel: ['表情（可不填）', 'Emoji (optional)', '絵文字（任意）'],
  identityLabel: ['身份', 'Identity', 'アイデンティティ'],
  brainLabel: ['用什么想', 'Engine & model', 'エンジンとモデル'],
  workLabel: ['怎么干活', 'How it works', '作業のしかた'],
  roleSaved: ['角色已保存', 'Role saved', 'ロールを保存しました'],
  roleDeleted: ['角色已删除', 'Role deleted', 'ロールを削除しました'],
  createRole: ['创建角色', 'Create role', 'ロールを作成'],
  editRoleTitle: ['编辑角色', 'Edit role', 'ロールを編集'],
  noEngines: ['没有能用的引擎。先在 设置 → 本机 Agent 里装好并登录 Claude Code 或 Codex。', 'No engine available. Install and sign in to Claude Code or Codex in Settings → Local agents first.', '利用できるエンジンがありません。設定 → ローカル Agent で Claude Code か Codex を用意してください。'],
  localOnlyNote: ['角色只在这台电脑上，不会共享给手机或其他电脑', 'Roles stay on this computer and are never shared to phones or other PCs', 'ロールはこの PC だけにあり、他の端末には共有されません'],
  engineMissing: ['引擎没装或没登录', 'Engine missing or signed out', 'エンジン未導入または未ログイン'],

  // ---------- Side panel: profile / members ----------
  panelProfile: ['资料', 'Profile', 'プロフィール'],
  panelMembers: ['成员', 'Members', 'メンバー'],
  addMember: ['添加成员', 'Add member', 'メンバーを追加'],
  removeMember: ['移出群聊', 'Remove from group', 'グループから外す'],
  leadBadge: ['组长', 'Lead', 'リーダー'],
  setLead: ['设为组长', 'Make lead', 'リーダーにする'],
  unavailable: ['不可用', 'Unavailable', '利用不可'],
  back: ['返回', 'Back', '戻る'],
  membersCount: ['{n} 位成员', '{n} members', '{n} 人'],
  noMoreAgents: ['能加的 Agent 都在群里了', 'Every available agent is already here', '追加できる Agent はすべて参加済みです'],
  memberLeadHint: ['组长：拆单、自动选人时由它判断；轮流讨论时它先说', 'Lead: splits work and picks who answers; speaks first in roundtables', 'リーダー：分担や指名を判断し、順番議論では最初に話します'],

  // ---------- Group modes ----------
  modeRoundtable: ['轮流讨论', 'Roundtable', '順番に議論'],
  modeRoundtableHint: ['每人按顺序发言，最多 3 轮；都没新内容就提前结束', 'Everyone speaks in turn, up to 3 rounds; ends early when nobody adds anything', '全員が順番に発言（最大 3 ラウンド）。追加がなければ早めに終了'],
  modeAuto: ['自动选人', 'Auto pick', '自動指名'],
  modeAutoHint: ['组长判断谁最合适，只让那一位回答', 'The lead picks the best-suited member; only they answer', 'リーダーが最適なメンバーを選び、その人だけが答えます'],
  roundsLabel: ['轮数', 'Rounds', 'ラウンド数'],
  roundsN: ['{n} 轮', '{n} rounds', '{n} ラウンド'],
  hopsLabel: ['接力上限', 'Max handoffs', '最大リレー'],
  hopsN: ['最多 {n} 棒', 'Up to {n} hops', '最大 {n} 回'],
  leadChip: ['组长 {name}', 'Lead {name}', 'リーダー {name}'],
  roundTag: ['第 {n} 轮', 'Round {n}', '第 {n} ラウンド'],
  passedLine: ['{name} 没有新的补充', '{name} has nothing to add', '{name} は追加なし'],

  // ---------- Quote replies ----------
  quote: ['引用', 'Quote', '引用'],
  quoting: ['引用 {name}', 'Replying to {name}', '{name} に返信'],
  cancelQuote: ['取消引用', 'Cancel quote', '引用を取り消す'],
  quotedMissing: ['引用的消息已不在', 'Quoted message unavailable', '引用元はありません'],
} as const;

export type V31Key = keyof typeof V31;

export function v31Strings(index: 0 | 1 | 2): Record<V31Key, string> {
  return Object.fromEntries(Object.entries(V31).map(([k, v]) => [k, v[index]])) as Record<V31Key, string>;
}
