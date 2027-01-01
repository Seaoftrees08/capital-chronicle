# AI エージェント向け設計文書

ここを設計の参照元とする。GitHub Issue は初期合意と進行状況、PR はレビューと検証結果、コードとテストは実際の挙動を確認するために使う。人間向けの概要、利用手順、運用ガイドは [documents/](../documents/) に置き、詳しい設計が必要ならこのフォルダへのリンクを添える。

```text
design-docs/
├── README.md
├── workflow.md
├── milestones/
│   ├── _template.md
│   └── M001-<slug>.md
├── features/
│   ├── _template/
│   └── <issue番号>/
│       ├── spec.md
│       ├── basic-design.md
│       ├── detailed-design.md
│       └── tasks.md
└── adr/
    ├── _template.md
    └── 0001-<slug>.md
```

番号付きのパスは命名例。ファイル名の `slug` は英小文字・数字・ハイフンを使う。ワークフローの手順は [workflow.md](workflow.md) を参照する。

計画中のマイルストーンは [共通ゲームトップと既存ゲームの統合](milestones/M001-game-platform-integration.md) を参照する。

| 文書 | 記録する内容 |
| --- | --- |
| [マイルストーン](milestones/_template.md) | 到達時に実現していること、対象 Issue、依存関係、完了条件。進捗は紐づく GitHub Milestone や Issue で確認する。 |
| [機能仕様](features/_template/spec.md) | 目的、対象内外、初期合意、観測可能な要求と受け入れ条件。受け入れ条件に `AC-01` などの識別子を付け、テストや PR から参照できるようにする。 |
| [基本設計](features/_template/basic-design.md) | システム境界、責務、主なデータや状態の流れ、外部との契約。機能の全体像を把握する段階で読む。 |
| [詳細設計](features/_template/detailed-design.md) | 型やデータ構造、状態遷移、処理順序、エラー・境界条件、テスト観点。実装時に判断がぶれやすい箇所を具体化する。 |
| [作業計画](features/_template/tasks.md) | 実装と検証の順序、タスク間の依存関係、対応する受け入れ条件。実行順の引き継ぎに使う。 |
| [ADR](adr/_template.md) | 複数機能に影響する設計判断を一件ずつ、背景・選択肢・決定・影響とともに記録する。例として、永続化方式やゲーム状態をどこで確定するかが該当する。 |

## 設計文書を作る

1. Issue の初期合意を読み、関連するマイルストーン、既存の設計、適用対象の ADR を確認する。関係する資料を `spec.md` からリンクする。
2. `features/<issue番号>/` に `spec.md` と `tasks.md` を作る。基本設計と詳細設計は、境界や契約、データ、状態遷移、例外処理を決める案件で追加する。小さな修正で判断が少ない場合は、`spec.md` に必要な設計と検証を短く記し、別ファイルを省いた理由を添える。
3. 技術スタック、依存方向、永続化、公開契約など、将来の案件にも効く判断を変更する場合は ADR を作る。既存 ADR を置き換える場合は、新しい記録を追加し、古い記録の状態と参照先を更新する。結論に至った当時の背景と影響は履歴として残す。
4. 設計 PR では、当該 Issue の文書と、案件に関係するマイルストーン・ADR をレビューする。受け入れ条件が検証できるか、基本設計と詳細設計が矛盾しないか、タスク順序が依存関係に合うかを確認する。設計マージ後は、そのコミットを起点に実装する。

要件や受け入れ条件を変える場合は初期合意を更新する。実装中に技術的な設計変更が必要になった場合は設計 PR を改訂する。実行した検証と結果は実装 PR に記録する。

## 参照した実践

- 機能ごとの要求、技術設計、実装タスクを順に具体化する。複数のエージェントから読めるよう、リポジトリ内の Markdown を使う。 [GitHub Spec Kit](https://github.github.com/spec-kit/quickstart)・[Kiro Feature Specs](https://kiro.dev/docs/specs/feature-specs/)・[OpenAI Harness engineering](https://openai.com/index/harness-engineering/)
- 基本設計ではシステム境界、構成要素、実行時の流れを扱い、詳細設計では実装と検証に必要な内容まで掘り下げる。 [arc42 テンプレート](https://arc42.org/overview/)
- 設計判断の根拠は番号付き ADR として管理し、置き換えの履歴を残す。 [Michael Nygard の ADR](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)・[MADR](https://adr.github.io/madr/)
- マイルストーン文書に完了条件を記し、進捗集計には Issue と PR の紐付けを使う。 [GitHub Milestones](https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/about-milestones)

## 本編の横断資料

[ロードマップ](roadmap.md) は本編の複数案件を横断する計画、[研究ツリー](research-tree.md) は研究ルールの正本、[試合ルール案](match-rules.md) と [基本設計・プレイテスト準備](design-and-playtest-plan.md) は設計の入力と検証計画。案件の合意・基本設計・詳細設計は `features/<issue>/`、技術判断は `adr/`、既存作品の移行計画は `milestones/` に置く。試合で操作する単位は「部隊」、収入施設は「農地」、研究の設備は「研究施設」と記す。
