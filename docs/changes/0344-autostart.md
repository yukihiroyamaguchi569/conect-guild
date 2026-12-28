# #344 Mac にログインしたら collector と画面が自動で動くようにする（launchd）（2026-12-04）

- 2026-12-01 と 12-04 に掲示板が更新されなくなった。collector を Claude Code のセッションの中で動かしていて、セッションを閉じると止まるため。社長の判断（2026-12-04）で、launchd に任せて自動で動かすことにした
- `npm run autostart -- install | uninstall | status` を足した。`npm run dev:all` を LaunchAgent（`llc.conect.guild.dev-all`）として、ログインで起動（`RunAtLoad`）、止まったら起き直す（`KeepAlive`）。起動の間は 30 秒以上あける（`ThrottleInterval`）
- plist は純粋関数で組み、値は XML のエスケープをしてから入れる。label と作業ディレクトリ（コードの位置から決めるリポジトリ直下）は、引数や環境変数で変えられない。`launchctl` は `/bin/launchctl` を引数の配列で呼び、シェルを通さない
- npm は、入れるときの PATH で npm と node が並んでいるフォルダから選ぶ（実装時の判断）。`process.execPath` は Homebrew では版ごとのフォルダ（`/opt/homebrew/Cellar/node/<版>/bin`）を指し、node を更新すると消えて起動できなくなるため。PATH にはそのフォルダと `/opt/homebrew/bin`（gh）を足す
- 入れ直すときは、新しい plist を先に横へ書いてから前のものを外し、`rename` で置き換える。書けなかったときは動いているものに触らない。launchctl が「入っていない」以外の理由で外すのに失敗したときは、plist を書き換えず・消さずに止まる（どちらも codex レビューの指摘）。パスに制御文字など XML に書けない文字があるときは plist を書かない
- ログは `~/Library/Logs/conect-guild/`。待ち受けは今までと同じ（Vite の開発サーバーが `127.0.0.1` だけ）
- 入れ方・外し方・状態の見方・止まったときの動きは `docs/setup.md` の 2-5 に書いた。DESIGN.md は変えていない
