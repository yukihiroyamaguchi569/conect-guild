# #331 Windows で手元の設定 guild.settings.local.json が画面に効かない（2026-11-30）

- Windows で `guild.settings.local.json` を置いて開発サーバーを起動しても、画面が `guild.settings.json` を読み、collector の snapshot と合わずに「収集の対象と設定が違います」で止まっていた（外部の利用者からの報告、Issue #331 の 1 件目）
- 原因は `apps/web/vite-plugin-settings.ts` の `resolveId` の比べ方。Vite が解決した id は `/` 区切り（`C:/…/guild.settings.json`）、置き換え元は `realpathSync` の結果で Windows では `\` 区切り（`C:\…\guild.settings.json`）。文字列が一致せず、手元の設定への置き換えが起きなかった
- 比べる部分を純粋関数 `redirectedId` に切り出し、両方の `\` を `/` にそろえてから比べるようにした。Vite の `normalizePath` は、動かしている OS が Windows のときだけ `\` を置き換える。Mac のテストでは確かめられないため、置き換えは自前の小さな関数にした（実装時の判断）
- 置き換え先（`redirect.to`）の形は変えていない。Vite はプラグインが返した id を自分で `normalizePath` にかける
- Mac・Linux のふるまいは変えていない。`/` で始まるパス（Mac・Linux の絶対パス）は置き換えずにそのまま比べる。Mac・Linux では `\` がファイル名に使える文字で、置き換えると別のファイルを同じものと見てしまうため（codex レビューの指摘）
- ドライブ文字の大文字・小文字が食い違う場合と、ネットワークの共有を割り当てたドライブで開いた場合は、この PR では扱っていない。報告にあった現象ではなく、Windows の実機で確かめられないため
- 正式な対応環境は Mac のまま。Windows は報告をもらったら直す（社長の判断、2026-11-30）。Windows の実機では確かめていない
- DESIGN.md は変えていない（4.1 の設定ファイルの選び方はそのまま）
