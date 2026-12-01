# #331 trial:check renew が CRLF の CLAUDE.md をお試しの会社と判断しない（2026-11-30）

- `trialCheck.ts` の `folderFacts` は、お試しの会社の司令塔の `CLAUDE.md` を `\n` で行に分け、行が `TRIAL_NOTE` とちょうど同じかで数えていた。CLAUDE.md が CRLF だと行末に `\r` が残って 0 件になり、`npm run trial:check -- renew` が `note-count` で断る
- 行を `\r\n` でも分けるようにした（`split(/\r?\n/)`）。CRLF の CLAUDE.md でも、LF のときと同じにお試しの会社と判断する
- 影響があったのは renew だけ。cleanup は印（`TRIAL_MARK`）を含む行があるかだけを見て、renewing は CLAUDE.md を読むが行を数えた結果を判断に使わないので、どちらももともと CRLF でも同じ結果だった
- #334（trial:scaffold の CRLF）の作業中に同じ種類の弱点として見つかり、社長が直すと決めた。報告には無い現象で、先回りの直し。Windows の実機では確かめていない
- 正式な対応環境は Mac のまま（社長の判断）。DESIGN.md は変えていない
