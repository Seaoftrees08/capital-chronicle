# M1 の試遊と公開

## ローカル試遊

1. Node.js 24 で `npm ci` を実行する。
2. `npm run dev` を実行し、`http://localhost:8080` を開く。スマートフォンでは同じネットワーク上でホスト PC の LAN アドレスを開く。
3. 表示名を入れてルームを作成する。別ブラウザか別端末で招待URLを開くか、トップでルーム ID と表示名を入力する。
4. ロビーで陣営、AI、季節の長さを設定する。人間全員が準備完了にしたらホストが試合を始める。盤面では操作する部隊を選び、次に移動先などのセルを選ぶ。キーボードでは Tab で盤面に移動し、矢印でセルに移動、Enter または Space で選択、Esc で部隊選択や命令を解除する。「座標でセルを選ぶ」では、左上を1列・1行としてフォームから同じ操作ができる。

既定ではルーム情報と年表を `var/rooms.json` に保存する。Firestore を検証する場合は Java と Firebase CLI を用意し、別のターミナルで `firebase emulators:start --only firestore --project demo-capital-chronicle` を実行する。`.env.example` の Firestore Emulator 用の設定を `.env` に反映してサーバーを起動する。

## ブラウザテストプレイ

ローカルと CI は、既存の Playwright を共通の入口にする。初回に `npx playwright install chromium` を実行する。`npm run build` の後で `npm run test:browser` を実行すると、テスト用サーバーが起動する。ローカルのファイルストアを使うため、`.env` や本番サービスへの接続は不要。通常の型検査とゲームルールの検証には `npm run check` と `npm test` を使う。 [Playwright のブラウザ設定](https://playwright.dev/docs/browsers)

| 検証 | 方法と確認項目 |
| --- | --- |
| 回帰テスト | デスクトップと Pixel 7 相当のタッチ環境を独立したブラウザコンテキストで起動する。招待URLとルーム ID の両方で参加し、陣営・研究・建築・編成・移動・再接続・降参・年表・観戦許可の変更を確認する。 |
| 探索テスト | `npm run test:browser -- --ui` で操作の途中状態とスクリーンショットを確認する。ルールや画面の変更があれば、異なる端末幅・操作順・役割で試し、再現する問題は既存テストへ追加する。Vercel の agent-browser はアクセシビリティツリーを使った画面探索の補助が必要になった時点で試す。 |
| スマートフォン実機 | スクロール中の誤タップ、盤面の操作、アプリ切り替え後の席復帰を実機で確認する。エミュレーションの結果と実機の結果は区別して記録する。 |

失敗時はトレース、該当画面、再現手順を保存する。PR には実行したコマンド、端末条件、検証結果と残件を書く。 [Playwright の端末エミュレーション](https://playwright.dev/docs/emulation)・[Vercel Labs の agent-browser](https://github.com/vercel-labs/agent-browser)

## Material Design 3 の確認

- トップ、ロビー、戦場、結果・年表の順に適用する。各画面の主要操作に適切な強調を与え、ボタン、入力、表面、通知に共通の Material 3 コンポーネントと状態を使う。色の役割は `primary` / `on-primary`、`surface` / `on-surface` などの組で定義する。日本語の本文、見出し、ラベルはタイプスケールへ割り当てる。 [Material 3 の色](https://m3.material.io/styles/color/the-color-system)・[タイポグラフィ](https://m3.material.io/styles/typography/applying-type)
- 幅の狭い画面でも主要操作へ到達でき、盤面のスクロールと命令選択が干渉しないことを確認する。操作対象には原則として48 CSS px 四方のタッチ領域を確保する。フォーカス表示、キーボード順序、コントラスト、エラーと状態変更の読み上げも検査する。盤面の陣営と選択は、色に加えて形状やラベルで識別できるようにする。 [Material 3 のアクセシビリティ](https://m3.material.io/foundations/designing/overview)

## 公開前の検証

既存ゲームと `capital-chronicle-prod` から分けた GCP プロジェクトを使用する。12席と観戦を接続し、WebSocket 接続時間、全員不在時の復帰猶予、年表参照の再起動を含む Cloud Run の課金時間、Firestore の読み書き・保存容量、ログ・ネットワーク量を測る。料金表に測定量と試遊回数を当てはめ、ビルドとイメージ保管を含めて月額を見積もる。500円で通知、700円を受付停止の初期目安とし、1,000円までの余裕に終了処理と料金反映の遅れを含める。測定、監視設定、受付停止・復旧の確認がそろった時点で公開を判断する。 [Cloud Run の料金](https://cloud.google.com/run/pricing)・[Firestore の料金](https://firebase.google.com/docs/firestore/pricing)・[Google Cloud の予算](https://cloud.google.com/billing/docs/how-to/budgets)

## 本番設定とリリース

1. `asia-northeast1` に Firestore、Artifact Registry の `capital-chronicle` リポジトリ、Cloud Run の `capital-chronicle` サービスを準備する。初回イメージの起動とヘルスチェックは管理者が行う。実行アカウントには Firestore、ビルドアカウントにはイメージ書き込みとサービス更新に必要な権限を設定する。
2. GitHub の `production` 環境を `main` に限定する。Workload Identity Federation を対象リポジトリと `main` に絞り、`CC_WIF_PROVIDER`、`CC_BUILD_SUBMITTER`、`CC_CLOUD_BUILD_ACCOUNT` を環境の変数に設定する。 [デプロイパイプラインの認証](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)
3. Cloud Run の設定画面で `CC_PUBLIC=true`、`CC_STORE=firestore`、`GOOGLE_CLOUD_PROJECT=capital-chronicle-prod`、`CC_ACCEPT_MATCHES=false` を設定する。`CC_HOST_CODE` には16文字以上のランダムな値を設定し、作成を許可するホストにだけ渡す。
4. 公開前検証が通ったら `CC_DEPLOY_ENABLED=true` を GitHub のリポジトリ変数に設定する。`main` への push で M1 CI が成功したとき、GitHub Actions が Cloud Build を起動する。Cloud Build は受付停止と試合の終了を確認してから、イメージのダイジェストでリリースする。環境変数の値は Cloud Run で管理する。
5. 試遊枠の前に Cloud Run を手動スケール1、インスタンス課金にし、WebSocket のリクエストタイムアウトを60分に設定する。`CC_ACCEPT_MATCHES=true` と、受付終了予定の ISO 8601 時刻を `CC_OPEN_UNTIL` に設定する。受付終了時刻を超えるとルーム作成・新規参加・新規試合を停止する。既存試合の終了後に参加者が退出し、復帰猶予が切れて `/api/release-status` が HTTP 200 を返したら、最小0・最大1の自動スケールに戻す。年表は終局時点の権限で24時間参照できる。 [Cloud Run の WebSocket](https://cloud.google.com/run/docs/triggering/websockets)
6. リリース失敗時は Cloud Run のリビジョン画面で前の正常なリビジョンに全トラフィックを戻す。`/api/health` と、受付が閉じている間の `/api/release-status` を確認する。設定変更を伴うリビジョン切り替えは試合の終了と復帰猶予の解消を待ってから行う。 [Cloud Run のトラフィック切り替え](https://cloud.google.com/sdk/gcloud/reference/run/services/update-traffic)

Firestore のコレクショングループ `matches` と `timeline` で `deleteAt` を TTL フィールドに設定する。アプリでも時刻と当時の閲覧資格を照合する。Artifact Registry には稼働リビジョンとロールバック先を残すクリーンアップポリシーを設定する。 [Firestore の TTL](https://cloud.google.com/firestore/docs/ttl)・[Artifact Registry のクリーンアップ](https://cloud.google.com/artifact-registry/docs/repositories/cleanup-policy)
