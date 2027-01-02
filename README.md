# Capital Chronicle

共有経済を軸に、仲間と連携しながら都を発展させるチーム戦 RTS です。ルールやゲームの流れは[企画書](draft/draft.md)にまとめています。

## 開発

人間向けの[開発ガイド](documents/ai-development.md)に、案件の始め方と最終マージの手順をまとめています。AI エージェントは [AGENTS.md](AGENTS.md) を入口にし、[design-docs/](design-docs/README.md) のマイルストーン、設計文書、ADR を参照します。

Node.js 24 で `npm ci`、`npm run dev` の順に実行し、`http://localhost:8080` を開きます。PC とスマートフォンの試遊、Firestore Emulator、本番リリースの手順は [M1 運用ガイド](documents/m1-operations.md) を参照してください。

## ライセンス

このリポジトリのプロジェクト成果物は、利用者の選択により、[MIT License](LICENSE-MIT) または [Apache License 2.0](LICENSE-APACHE) のいずれかで利用できます。

Copyright (c) 2027 Seaoftrees08

SPDX-License-Identifier: MIT OR Apache-2.0
