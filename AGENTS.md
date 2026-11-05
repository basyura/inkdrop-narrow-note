# リポジトリのガイドライン

## 計画

- 修正を始める前に計画をマークダウンファイルで .plans フォルダ配下に日本語で生成してください。
- 計画のファイル名は連番とし、1つ目を 001 始まりとして修正にあった適切なファイル名としてください。
- 計画ファイルでは対応状況が分かるようにチェックボックス形式を使用してください。
- 具体的なファイル編集をする前に、修正案を提示すること。
- API に関しては https://github.com/inkdropapp/api-docs/ サイトを確認すること。特に、inkdrop v5 から v6 への plugin アップデートに関しては https://github.com/inkdropapp/api-docs/blob/main/src/app/appendix/plugin-migration-from-v5-to-v6/page.mdx を参照すること。

## プロジェクト構成

`lib/` にはプラグインの実行コードを配置します。`lib/plugin.js` は `package.json` に登録されたエントリーポイント、`lib/narrow-note-dialog.js` はモーダル検索 UI、`lib/dropdown.js` は検索候補のカスタム描画を実装しています。スタイルは `styles/narrow-note.less`、スクリーンショットやドキュメント用の画像は `images/`、自動テストとその初期設定は `test/` に配置します。

## ビルド・テスト・開発用コマンド

依存関係のインストール、自動チェック、手動確認用のプラグインのインストールには、次のコマンドを使用します。

```sh
npm install
npm test
npm run typecheck
ipm install
```

`npm install` はローカルの依存関係をインストールします。`npm test` は `--runInBand` を指定して Jest を逐次実行します。`npm run typecheck` は TypeScript の `checkJs` と `noEmit` を使用して `lib/**/*.js` を型チェックします。`ipm install` は手動確認用にプラグインを Inkdrop へインストールします。変更後は Inkdrop を再読み込みし、`narrow-note:open` と `narrow-note:openOnlyInBook` の動作を確認してください。タイトル変更を確認する際は、保守用コマンド `cmd.rebuild` でノートのキャッシュを再構築してください。

## コーディングスタイルと命名規則

ソースコードは ES モジュールと React コンポーネントを使用し、インデントは半角空白 2 文字とします。`.prettierrc` の既存の Prettier 設定に従い、セミコロン、ダブルクォート、ES5 互換の位置での末尾カンマを使用し、`printWidth: 100` とします。ファイル名は `narrow-note-dialog.js` のように、小文字の単語をハイフンで区切ってください。コマンド、設定キー、CSS クラスの命名は、このリポジトリの既存コードに合わせてください。

## テスト方針

自動テストには Jest、jsdom、React Testing Library を使用します。設定は `jest.config.cjs`、共通の初期設定は `test/setup.js` にあります。プラグイン登録、検索候補の描画、ダイアログの表示、ノートの絞り込み、完了済みノートの並び順、キャッシュの再利用、Enter キーによる選択をテストしています。意味のある分岐を含むロジックを変更する場合は、`test/` のテストを更新または追加してください。Inkdrop 上でも、モーダルの開閉、キーボード操作、ノートの絞り込み、Migemo 辞書の読み込み、完了済みノートの表示を中心に手動確認してください。

## コミットとプルリクエストの方針

最近の履歴では、短い命令形のコミットメッセージを使用しており、`fix(content): sort merged notes by updatedAt desc` や `perf(lib): cache lowercased note titles` のような Conventional Commit 形式がよく使われています。コミットは変更範囲を絞り、内容が分かるメッセージにしてください。プルリクエストには、ユーザーに見える影響、手動確認の手順、関連する Issue があればそのリンクを含めてください。UI を変更した場合は、更新したスクリーンショットを `images/` または PR 本文に含めてください。

## 設定上の注意

対応するホストは Inkdrop 6.2.0 以降の 6.x です。`package.json` の `engines.inkdrop: "^6.2.0"` で指定しています。Migemo 対応を変更する場合は、実際の辞書ファイルを使って `narrow-note.migemoDictPath` の設定を確認し、失敗時にも操作を妨げないことを確認してください。

このプロジェクトでは、Inkdrop v6 のエディターに CodeMirror 6 を使用します。`inkdrop.getActiveEditor()` は `CodeMirror#EditorView` を返すため、`editor.cm` プロパティがあると仮定したり、`markText` などの CodeMirror 5 の API を使用したりしないでください。
