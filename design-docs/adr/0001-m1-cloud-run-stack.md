# ADR 草案　マイルストーン1の技術スタックと公開運用

## 状態

提案。適用対象は [Issue #3](https://github.com/Seaoftrees08/capital-chronicle/issues/3)。

## 決定

- TypeScript、React、Vite、Canvas 2D、Node.js LTS、HTTP / WebSocket、Firestore を設計案とする。Vitest と Playwright で固定刻みのルール、複数席と再接続を検証し、タッチ操作は実機でも確認する。
- 本番は Cloud Run、予定 GCP プロジェクト ID は `capital-chronicle-prod`。開発は Emulator、クラウド検証が必要なときも既存ゲームが稼働する環境を使わない。既存ゲームとの本番プロジェクトの共用は統合案件で再評価する。
- サーバーを失った試合の復旧は、同じルームで再戦できることを優先する。実行中の状態はメモリ、開始印・終局・年表・席は Firestore に置く。M1 では全命令を永続化して試合を再現する復旧を実装しない。

## 背景と選択肢

ブラウザを確定主体とする P2P では、ルームホストの離脱、隠し情報、試合状態の移管が M1 の課題になる。Firestore のリスナーで盤面を直接同期すると、状態閲覧の分離と細かな書き込みコストが課題になる。単一 VM では常時稼働費と VM の保守が発生する。選んだ構成では Cloud Run の接続切れと担当の交代を別々に扱う。

## 影響

### リリース

初回は `main` をリリース元とする案。PR の CI と本番リリースを分ける。公開環境の準備が完了するまでは本番リリースを無効にし、その後は `main` の CI 成功を受けて GitHub Actions が Cloud Build を起動する。Actions から Google Cloud へは OIDC / Workload Identity Federation を使い、対象リポジトリと `main` に絞る。Cloud Build がコンテナを作り、Artifact Registry に格納し、対象 SHA を追えるコンテナダイジェストで Cloud Run にリリースする。ビルド用、デプロイ用、実行用の権限を分ける。

実行時の環境変数は人間が Cloud Run の設定画面で入力する。初期化時に必須項目を確認し、GitHub Actions や Cloud Build は環境変数を設定・上書きしない。コミットには名前と設定例のみを置く。値・トークンはビルド引数、PR、ログに含めない。リリース前に新規試合の受付を止め、進行中の試合と復帰猶予がなくなってから、タグを公開せず単一の新リビジョンへ全トラフィックを切り替える。デプロイ失敗時は前の稼働リビジョンに戻せることを検証する。

[GitHub Actions から Google Cloud への認証](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)・[Cloud Build から Cloud Run へのデプロイ](https://docs.cloud.google.com/build/docs/deploying-builds/deploy-cloud-run)・[Cloud Run の環境変数](https://docs.cloud.google.com/run/docs/configuring/services/environment-variables)

### 公開と費用

- M1 の公開は招待制。案として、運営者がルーム作成を許可したホストだけが作成できる。参加者は許可済みホストが共有したルーム ID または招待 URL と表示名で入れる。試験公開は同時1ルームから始め、人数上限と観戦上限を実測後に設定する。
- 月額1,000円の目標に対し、Cloud Run、Firestore、Artifact Registry、ログ、ネットワークを含むプロジェクト全体の予算監視を設定する。条件を満たす課金アカウントでは Cloud Run 単体の月間支出上限も一段低く設定する。初期案は、プロジェクト見込み500円で通知、700円を停止の判定目安とし、公開前の測定で余裕幅を調整する。新規作成・試合開始は運営側の受付フラグで遮断できるようにし、進行中の試合と完了済み年表の閲覧に使う余裕を見積もる。
- 予約した試遊時間だけ手動スケール1・インスタンス課金とし、全員切断中の復帰猶予も稼働時間に含める。人間がいない間は配信とゲーム時計を止め、リース更新と期限処理だけを行う。猶予が残らない状態で試遊時間が終わったら、同じサービスを最小0・最大1の自動スケールに戻して年表の読取を提供する。新規ルームと試合開始は閉じる。この設定変更では新しいリビジョンを作らず、次の試遊前に手動1に戻す。年表の起動・稼働・スケールダウンまでの費用も予算に含める。試合の刻みごとの Firestore 保存は行わない。ログ量と年表の保持、未使用のイメージ数に上限を置く。上限到達の予測、見積もり不足、必要な監視を設定できない場合は公開を保留する。
- Cloud Run の月間支出上限は対象サービス単位で、Firestore などの別料金は含まれない。支出上限の反映遅れと処理中のリクエストの料金があるため、1,000円は早めに受付停止する運用予算として扱う。

[Cloud Run の WebSocket と課金](https://docs.cloud.google.com/run/docs/triggering/websockets)・[Google Cloud の支出上限](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps)・[Cloud Run 料金](https://cloud.google.com/run/pricing)・[Firestore 料金](https://firebase.google.com/docs/firestore/pricing)
