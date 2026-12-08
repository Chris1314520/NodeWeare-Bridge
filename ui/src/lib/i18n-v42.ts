/**
 * v4.2 UI copy: terminal, files and browser panels, undoing an edit, going back to before a turn,
 * branches / push / pull requests, and "this computer".
 * Same shape as i18n-v3: one row per key, [中文, English, 日本語].
 */
export const V42 = {
  // ---------- Panel tabs ----------
  panelTerminal: ['终端', 'Terminal', 'ターミナル'],
  panelFiles: ['文件', 'Files', 'ファイル'],
  panelBrowser: ['浏览器', 'Browser', 'ブラウザ'],

  // ---------- Terminal ----------
  termPlaceholder: ['输入命令，回车运行（在 {folder} 里）', 'Type a command and press Enter (in {folder})', 'コマンドを入力して Enter（{folder} で実行）'],
  termEmpty: ['这里是这个对话自己的终端，命令在对话的文件夹里运行。', 'This conversation\'s own terminal; commands run in its folder.', 'この会話専用のターミナルです。会話のフォルダで実行されます。'],
  termStop: ['停止', 'Stop', '停止'],
  termStopHint: ['停掉正在运行的命令（会重开一个终端）', 'Stop what is running (restarts the shell)', '実行中のコマンドを止めます（シェルを再起動）'],
  termClear: ['清屏', 'Clear', 'クリア'],
  termClose: ['关闭终端', 'Close terminal', 'ターミナルを閉じる'],
  termNote: ['不支持需要全屏交互的程序（比如 vim）', 'Full-screen interactive programs (like vim) are not supported', '全画面の対話プログラム（vim など）は使えません'],
  termOpenUrl: ['在浏览器面板打开', 'Open in the browser panel', 'ブラウザパネルで開く'],

  // ---------- Files ----------
  filesRoot: ['根目录', 'Root', 'ルート'],
  filesEmpty: ['这个文件夹是空的', 'This folder is empty', 'このフォルダは空です'],
  filesTruncated: ['只显示了前 500 项', 'Showing the first 500 items', '最初の 500 件のみ表示'],
  filesBinary: ['这是二进制文件，没法在这里显示', 'Binary file; it cannot be shown here', 'バイナリファイルのため表示できません'],
  filesTooBig: ['文件太大，只显示了开头 512 KB', 'Large file: showing the first 512 KB', '大きいファイルのため先頭 512 KB のみ表示'],
  filesMention: ['在输入框里引用', 'Mention in the message', 'メッセージで参照'],
  filesBack: ['返回列表', 'Back to the list', '一覧に戻る'],
  filesLines: ['{n} 行', '{n} lines', '{n} 行'],

  // ---------- Browser ----------
  browserPh: ['本机网页地址，比如 http://localhost:5173', 'A local page, e.g. http://localhost:5173', 'ローカルのページ（例 http://localhost:5173）'],
  browserGo: ['打开', 'Open', '開く'],
  browserReload: ['刷新', 'Reload', '再読み込み'],
  browserExternal: ['用系统浏览器打开', 'Open in the system browser', 'システムのブラウザで開く'],
  browserEmpty: ['在终端里跑起开发服务器（比如 npm run dev），地址会出现在这里；也可以直接输入本机地址。', 'Start a dev server in the terminal (e.g. npm run dev) and its address shows up here, or type a local address.', 'ターミナルで開発サーバー（npm run dev など）を起動するとアドレスがここに出ます。ローカルのアドレスを直接入力しても構いません。'],
  browserFound: ['终端里发现的地址', 'Found in the terminal', 'ターミナルで見つかったアドレス'],
  browserLocalOnly: ['只能预览本机地址（localhost / 127.0.0.1）', 'Only local addresses (localhost / 127.0.0.1) can be previewed', 'プレビューできるのはローカルのアドレスのみです'],

  // ---------- Undo one edit ----------
  editUndo: ['撤销', 'Undo', '元に戻す'],
  editUndone: ['已撤销', 'Undone', '取り消し済み'],
  editUndoHint: ['把这个文件恢复成这次修改之前的样子', 'Put this file back as it was before this edit', 'このファイルを編集前の状態に戻します'],
  editUndoConflict: ['这个文件之后又被改过了。仍然撤销会丢掉后来的修改，确定吗？', 'This file changed after the edit. Undoing anyway throws those later changes away. Continue?', 'この後にファイルが変更されています。それでも戻すと後の変更は失われます。続けますか？'],
  editUndoDone: ['已恢复 {file}', 'Restored {file}', '{file} を元に戻しました'],
  editUndoDeleted: ['已删掉这次新建的 {file}', 'Removed {file}, which this edit had created', 'この編集で作られた {file} を削除しました'],
  editsTitle: ['改了 {n} 个文件', 'Changed {n} files', '{n} 個のファイルを変更'],

  // ---------- Checkpoints ----------
  cpRestore: ['回到这一轮之前', 'Go back to before this turn', 'このターンの前に戻す'],
  cpRestoreTitle: ['把文件夹恢复成这一轮开始前的样子？', 'Put the folder back as it was before this turn?', 'フォルダをこのターン開始前の状態に戻しますか？'],
  cpRestoreBody: ['会改动下面这些文件。被 .gitignore 忽略的文件不受影响。', 'These files will change. Files ignored by .gitignore are not touched.', '次のファイルが変わります。.gitignore で無視されるファイルは対象外です。'],
  cpNothing: ['文件夹和这一轮开始前一样，不用恢复。', 'The folder is the same as before this turn; nothing to restore.', 'フォルダはこのターン開始前と同じです。戻す必要はありません。'],
  cpConfirm: ['恢复', 'Restore', '戻す'],
  cpDone: ['已恢复：{n} 个文件', 'Restored {n} files', '{n} 個のファイルを戻しました'],
  cpRestoredTag: ['已回到这一轮之前', 'Went back to before this turn', 'このターンの前に戻しました'],
  cpAdded: ['会删掉', 'removed', '削除'],
  cpDeleted: ['会恢复', 'brought back', '復元'],
  cpModified: ['会还原', 'reverted', '元に戻す'],

  // ---------- Branches, push, PR ----------
  gitBranch: ['分支', 'Branch', 'ブランチ'],
  gitSwitch: ['切换到这个分支', 'Switch to this branch', 'このブランチに切り替え'],
  gitNewBranch: ['新分支名，回车创建并切换', 'New branch name, Enter to create and switch', '新しいブランチ名（Enter で作成して切り替え）'],
  gitSwitched: ['已切换到 {b}', 'Switched to {b}', '{b} に切り替えました'],
  gitPush: ['推送', 'Push', 'プッシュ'],
  gitPushed: ['已推送到 {remote}', 'Pushed to {remote}', '{remote} にプッシュしました'],
  gitAhead: ['还有 {n} 个提交没推送', '{n} commits not pushed yet', '未プッシュのコミットが {n} 件'],
  gitNoRemote: ['这个仓库没有远程地址，没法推送', 'This repository has no remote to push to', 'リモートがないためプッシュできません'],
  gitCreatePr: ['创建 PR', 'Create PR', 'PR を作成'],
  gitPrTitlePh: ['PR 标题（不填就用提交说明）', 'PR title (blank uses the commit messages)', 'PR のタイトル（空欄ならコミットから）'],
  gitPrDraft: ['草稿', 'Draft', '下書き'],
  gitPrOpen: ['PR #{n}', 'PR #{n}', 'PR #{n}'],
  gitPrCreated: ['已创建 PR #{n}', 'Created PR #{n}', 'PR #{n} を作成しました'],
  gitNeedGh: ['建 PR 需要先在终端里运行 gh auth login 登录 GitHub', 'To open a PR, sign in with gh auth login in the terminal first', 'PR を作るには先にターミナルで gh auth login を実行してください'],
  gitNoGh: ['没装 GitHub CLI（gh），没法建 PR', 'GitHub CLI (gh) is not installed', 'GitHub CLI（gh）がありません'],
} as const;

export type V42Key = keyof typeof V42;

export function v42Strings(index: 0 | 1 | 2): Record<V42Key, string> {
  return Object.fromEntries(Object.entries(V42).map(([k, v]) => [k, v[index]])) as Record<V42Key, string>;
}
