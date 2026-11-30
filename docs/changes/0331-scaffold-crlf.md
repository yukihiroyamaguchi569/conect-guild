# #331 Windows で trial:scaffold が CRLF の文書を読めず失敗する（2026-11-30）

- Windows の Git（`core.autocrlf=true`）は `docs/orchestration.md` を CRLF で取り出す。`trialScaffold.ts` の `extractTemplates` は雛形のブロックを `\n` だけを見る正規表現で拾っていたため、ブロックが見つからず、`npm run trial:scaffold` が「雛形の形が変わっていて、埋められません」で終わっていた（外部の利用者の報告）
- `extractTemplates` の入口で `\r\n` を `\n` にそろえてから拾うようにした。読む側（`trialScaffoldMain.ts` の `readDoc`）ではなく純粋関数の側で直したのは、テストで守れるようにするため（実装時の判断）
- 書き出す CLAUDE.md と .gitignore は、文書が CRLF でも LF になる（LF の文書から作ったものと同じ中身）。Windows でも CRLF に直しては書かない
- 正式な対応環境は Mac のまま。Windows は報告をもらったら直す（社長の判断）。Windows の実機では確かめていない
- Issue #331 のバグ 2 件と文書を小さい PR 3 本に分けた 2 本目。DESIGN.md は変えていない
