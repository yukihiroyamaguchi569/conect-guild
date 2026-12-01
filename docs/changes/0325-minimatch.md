# #325 lint の道具を上げて、Dependabot alert #8（minimatch）を閉じる（2026-12-02）

- Dependabot alert #8（`minimatch` 10.2.6 の DoS、重大度は中）を閉じるため、`eslint-plugin-sonarjs` を 4.2.2 → 4.2.3、`typescript-eslint` を 8.72.2 → 8.74.0 に上げた。どちらも開発用の lint の道具で、画面にも collector にも入らない
- `minimatch` は 11.0.9 だけになった（`npm ls minimatch`）
- `eslint-plugin-sonarjs` 4.2.3 は 2026-11-25T10:20Z 公開で、入れた時点では 7 日に 15 時間ほど足りなかった。社長が入れてよいと判断した（2026-12-02）。一緒に上がる `@eslint-community/regexpp` は、公開から 5 日の 4.12.4 を避け、4.12.3（2026-11-08 公開）にした（`--before=2026-11-26`）
- 推移依存に `preinstall`・`install`・`postinstall` のスクリプトは無い（前と同じ）
