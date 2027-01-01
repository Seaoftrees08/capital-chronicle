# AI エージェントの開発フロー

設計文書の配置と書式は [design-docs の案内](README.md) を使う。

## 開始と再開

リポジトリルートから、Git と認証済みの GitHub CLI を使える AI セッションに次を渡す。担当 AI は状態を引き継ぎ、最終マージ依頼か具体的なブロッカーまで進める。エージェントごとに操作を依頼し直す必要はない。

基盤整備中に直接反映が許可された変更は、手元で検証したうえで `main` に反映し、push 後の CI を確認する。設計を伴う通常開発は、以下の Issue と PR のフローで進める。

> Issue #123 を担当してください。AGENTS.md とこの開発フローを読み、Issue と関連 PR の状態を確認してください。初期合意があれば設計・実装・独立レビューを自律的に進め、main へのマージを人間に依頼してください。

初期合意が済んだ Issue は、同じ依頼を非対話のエージェントにも渡せる。たとえば、必要なネットワークと GitHub App の認証を用意した専用環境で、リポジトリルートから実行する。

```sh
codex exec --sandbox workspace-write "合意済みの Issue #123 を担当してください。AGENTS.md と開発フローに従い、main へのマージ依頼まで進めてください。"
```

Issue がない場合は担当 AI が公開可能な内容で作成する。初期ヒアリング、ブランチへの反映、レビューの往復は同じ担当 AI が進行する。レビュアーは読み取り専用の別セッションまたはサブエージェントとし、担当 AI が結果を PR に記録する。

| GitHub の状態 | 次の作業 |
| --- | --- |
| Issue に所有者との合意がない | 初期ヒアリング |
| 合意済み、設計 PR がない | 設計文書を作成し、設計 PR を開く |
| 設計 PR が開いている | CI、独立レビュー、修正、案件ブランチへのマージ |
| 設計 PR がマージ済み | マージされた設計を取得し、実装 PR を開く |
| 実装 PR が開いている | CI、独立レビュー、修正、最終マージ依頼 |
| 実装 PR がマージ済み | 完了 |

既存の Issue、PR、リモートブランチを再利用する。担当は同じ Issue ごとに一つのセッションに絞る。作業ツリーに他の変更があれば、メインクローンのルートから `git worktree add .worktrees/delivery/<issue番号> delivery/<issue番号>` で案件用 worktree を作り、設計と実装で使う。中断した場合は Issue に PR、対象 SHA、次の作業を残す。既存の人間の合意や検証結果は出典を確かめて引き継ぐ。

### 完了案件の整理

新しい案件の開始時と、再開時の最初に、メインクローンのルートで `python tools/cleanup_merged_work.py` を実行する。GitHub で同じリポジトリの `delivery/<issue番号>` → `main` がマージ済みで、ローカルのブランチ先端がマージされた PR のヘッドと一致する案件を整理する。同じ案件の設計ブランチも、対応する設計 PR のマージと先端の一致を確認して整理する。確認だけの場合は `--dry-run` を付ける。

GitHub は PR マージ後にリモートの元ブランチを自動削除する。ローカルでは、所定の場所にある案件用 worktree と確認済みの作業ブランチだけを削除する。ロックされた worktree、変更や未追跡・無視ファイルのある worktree、現在使用中の worktree、所定の場所以外の worktree は保持する。GitHub に接続できない場合は整理を保留し、次回に再確認する。

## 初期ヒアリング

企画書と関連する決定を読み、AI が判断できる点は初期案として提示する。人間への確認は、目的、対象ユーザー、範囲と対象外、制約、受け入れ条件、重要なトレードオフに絞ってまとめる。技術スタックや既存仕様への重大な変更など、案件に必要な判断だけを含める。

所有者が合意した内容と参照先を Issue に記録する。合意後の実装詳細、レビュー対応、通常の CI 復旧、競合解消は AI が進める。新しい判断が目的や受け入れ条件を変える場合に限り、初期合意を更新する。アクセス不可などのブロッカーは、試した復旧と再開条件を Issue に記録する。

## 設計

1. 最新の `origin/main` から `delivery/<issue番号>` を作成し、リモートに公開する。そこから `design/<issue番号>` を作る。設計をマージした後に改訂する場合は、最新の案件ブランチから `design/<issue番号>-r2` のように改訂回数を付けて作る。
2. [設計文書の案内](README.md#設計文書を作る)に従って `features/<issue番号>/` に合意・設計・作業順序を記録する。設計 PR の差分は、この案件の文書と、参照するマイルストーンや ADR の追加・更新に収める。
3. `.github/PULL_REQUEST_TEMPLATE/design.md` を参考に本文を作り、`design/<issue番号>` → `delivery/<issue番号>` に PR を開く。Issue と初期合意をリンクする。
4. [独立レビュー](#独立レビューと修正)と CI を通す。最新のベースとヘッドが結果と一致していることを確認し、担当 AI が `gh pr merge <設計PR番号> --squash --match-head-commit <レビュー済みヘッドSHA>` でマージする。直前にベースが案件ブランチであることを再確認する。マージ済み状態とマージコミットを取得して Issue に記録する。

## 実装

1. `origin/delivery/<issue番号>` を取得し、マージされた設計を含むことを確かめる。設計と ADR を読み、`tasks.md` の依存順に実装し、`spec.md` の受け入れ条件ごとに検証する。修正の過程で設計の変更が必要になったら、同じ案件ブランチ上の設計 PR に戻す。既に実装 PR がある場合は、設計レビューとマージ後に実装 PR 全体を再検証する。
2. `.github/PULL_REQUEST_TEMPLATE/implementation.md` を参考に本文を作り、`delivery/<issue番号>` → `main` の実装 PR を開く。Issue 番号、設計 PR とマージコミット、受け入れ条件ごとの確認結果を記録する。作業中は draft にできる。
3. [独立レビュー](#独立レビューと修正)と CI を通す。競合や未解決の指摘を解消し、ベースまたはヘッドが変われば再検証する。
4. 最終 SHA のレビューが `PASS`、CI が成功、受け入れ条件がすべて検証済みであれば、`gh pr ready <実装PR番号>` で draft を解除する。PR 本文に確認結果と残る制約をまとめ、担当する共同開発者に PR リンクと確認してほしい項目を添えてマージを依頼する。追加修正があれば、修正後の SHA でも同じ確認を行う。

PR は `gh pr create --base <base> --head <head> --title <title> --body-file <path>` で作成できる。現在の状態の確認には `gh pr view <番号> --json baseRefName,baseRefOid,headRefName,headRefOid,isDraft,mergeStateStatus,state,url` と `gh pr checks <番号> --watch` を使う。必要なチェックがまだ登録されていない場合は、Actions の実行一覧で起動を確認する。PR のファイルを使って公開本文を書く場合は、公開してよい内容を確認する。

## 独立レビューと修正

- 担当 AI は、合意へのリンク、設計 PR の URL、レビュー対象 PR の URL、ローカルで取得したベースとヘッドの SHA をレビュアーに渡す。差分は `git diff <base>...<head>` で取得する。レビュー規則は確認済みのベースから読む。レビュアーには担当 AI が先に下した判定を渡さない。
- レビュアーは [AGENTS.md のレビュー規則](../AGENTS.md#code-review-rules)に沿って判定する。独立レビューには読み取り権限に制限したサブエージェントか、CLI の読み取り専用セッションを使う。たとえば、書き込み用のトークンや資格情報へのアクセスがない環境で `codex exec --ephemeral --sandbox read-only "<対象とレビュー依頼>"` を別プロセスで実行できる。
- 担当 AI が判定、対象 SHA、エージェント名、指摘と対応を GitHub に記録する。同じ GitHub 認証で運用する場合は、PR 本文またはコメントに判定を残す。担当 AI 自身の GitHub 承認として扱わない。
- `CHANGES_REQUESTED` と CI 失敗は、現象を確認して修正する。修正後は最新のベースとヘッドでレビュアーを再起動し、CI を再確認する。差分に影響する新しい変更が入れば、以前の `PASS` は失効する。レビュアーが精査できない場合や CI がインフラ障害で完走しない場合は、判定を保留して復旧を試す。
- 修正を PR に反映し、指摘への対応を確認できた行コメントは、GitHub のレビュースレッドを `Resolved` にする。未対応の指摘は未解決のまま残し、取得し直したスレッド一覧で状態を確認する。

## エージェントの読み込み

| ツール | 読み込みと位置付け |
| --- | --- |
| Codex | ルートの `AGENTS.md` を自動で読む。CLI の非対話実行や別セッションを使える。 [リポジトリ指示](https://learn.chatgpt.com/docs/agent-configuration/agents-md)・[非対話モード](https://learn.chatgpt.com/docs/non-interactive-mode) |
| Claude Code | `CLAUDE.md` の `@AGENTS.md` で共通指示を読み込む。新しいワークスペースでは信頼設定と読み込まれたファイルを確認する。 [プロジェクトメモリ](https://code.claude.com/docs/en/memory) |
| Antigravity | ワークスペースルートの `AGENTS.md` を自動で読む。必要な実行権限を持つセッションは担当 AI にもなれる。 [Rules](https://antigravity.google/docs/rules/)・[Headless mode](https://antigravity.google/docs/cli/headless/) |
| Grok Build | ルートの `AGENTS.md` を自動で読む。 [製品ドキュメント](https://x.ai/build)・[Grok Build 実装ドキュメント](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-shell/README.md) |
| GitHub Copilot | `.github/copilot-instructions.md` から共通指示を参照する。`.github/instructions/` は対象パス向けの案内。IDE では担当やレビューに使える。GitHub のクラウドエージェントは PR を自ら ready にしたりマージしたりできないため、設計からマージ依頼までの担当は書き込み権限のある別のエージェントが務める。 [カスタム指示](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/add-custom-instructions/add-repository-instructions)・[クラウドエージェントの制限](https://docs.github.com/en/copilot/concepts/security-governance-and-network-settings/risks-and-mitigations) |

作業開始時にリポジトリルートを開く。ルールの自動読み込みがないクライアントでは [AGENTS.md](../AGENTS.md) を明示して開く。各製品向けのファイルは読み込み経路として使い、共通方針は [AGENTS.md](../AGENTS.md) とこの手順で管理する。

### ゲーム開発スキル

案件の進行、ゲーム設計、プレイテストのスキルは [AGENTS.md の一覧](../AGENTS.md#skills)から開く。`.agents/skills/` を読む Codex、Antigravity、Copilot では自動検出を使う。Claude Code や Grok Build で一覧に出ない場合はリンク先の `SKILL.md` を開く。定義は Agent Skills の形式で一か所に置く。 [Agent Skills](https://agentskills.io/specification)・[Codex](https://learn.chatgpt.com/docs/build-skills)・[Antigravity](https://antigravity.google/docs/customization-discovery/)・[Copilot](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills)

外部の [game-mechanics-skill](https://github.com/luisMDev/game-mechanics-skill) は事例の参照先。上流では再配布ライセンスを確認できず、原著者の投稿を逐語転載した資料が含まれるため、ローカルの写しは Git の除外対象に置く。

## GitHub の認証と保護

- AI 用には、このリポジトリだけにインストールした GitHub App の短期インストールトークンを使う。通常は Contents、Issues、Pull requests を Write、Actions と Checks を Read にする。CI ファイルの変更を合意に含む作業だけ Workflows の Write を別途認める。管理権限とルールのバイパスは付与しない。エージェント側で `GH_TOKEN` を使えるようにし、Git push も同じ App の認証を使う。トークンの取得と更新は、管理者が設定した認証元から行う。 [GitHub App の権限](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app)・[インストール認証](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation)
- GitHub の `main` のルールは、ブランチの削除と強制 push を禁止する。書き込み権限を持つ共同開発者は PR をマージできる。基盤整備中の直接反映に対応するため、PR と CI の確認は運用手順で扱う。 [リポジトリのルール](https://github.com/Seaoftrees08/capital-chronicle/rules)
- セッションを開始する実行環境に必要な権限を設定しておく。公開 Issue や PR のコメントから書き込み可能な AI セッションを自動起動する設定は置かない。進行には、所有者の初期合意を確認した担当 AI セッションを一度起動する。セッションが終了した場合は、同じ Issue を指定して再開できる。

### 初回の認証設定

アカウント設定で自分のアカウントにのみインストールできる GitHub App を登録し、上記のリポジトリ権限を指定する。担当 AI をセッションから起動する運用では Webhook とユーザー OAuth の設定は不要。インストール対象は `capital-chronicle` だけを選ぶ。App の秘密鍵は認証元のシークレット管理に保存し、担当 AI には実行時に必要なインストールトークンを渡す。有効期限が来たら認証元で更新する。セットアップ後は、人間の GitHub 認証にアクセスできない環境で、Issue の読み取り、作業ブランチへの push、設計 PR の作成とマージを確認する。 [GitHub App の登録](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app)・[トークンの発行](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)

### 通常開発の最終マージ

書き込み権限を持つ共同開発者が、最新コミットのレビュー記録と `repository-checks` の成功を確認し、PR から `main` にマージする。AI はマージ依頼までを担当する。

## CI

GitHub Actions の `repository-checks` は `main` への push と、`main` または `delivery/*` 向けの PR で共通指示ファイルの読み込み経路を検査する。PR では Git の空白も検査する。案件ブランチへの設計 PR では、ブランチと Issue 番号の対応、差分のパス、必須文書・見出しを検査する。文書間の整合性、リンク先と合意内容、実現性は独立レビューで判断する。

アプリの開発スタックを決める設計で、ロックファイルによる依存関係の再現、フォーマット、静的解析、テスト、ビルドのローカルコマンドと CI を決める。
