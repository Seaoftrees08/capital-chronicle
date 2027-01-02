# 基本設計

## 構成と責務

`Match` が季節精算、発動権、移動と勝敗を確定する。外部戦略はゲームを進める刻みから独立して実行し、返答を待って盤面を止めない。サーバーは各席のスナップショットから、匿名の戦況要約と提案候補を作る。外部AIは候補1件を選び、確定時にゲーム本体が改めて通常の入力検証を行う。怨霊研究は候補にでき、発動は人間またはルールベースAIが担当する。

通常の陥落、切断での退出、存命を席ごとに区別する。都を失った後も部隊を指揮できる既存状態に、研究済み効果の選択と残り発動数を加える。災害による収入や経路の変化は既存の戦場と年表で伝える。陣営の残高・脱走警告は味方の表示に追加し、非公開情報の公開範囲は既存の陣営ビューに従う。

## 主なフローと契約

| 接続種別 | 入力 | 確定側 |
| --- | --- | --- |
| ルールベース | 試合内の陣営ビュー | 既存のAI命令経路 |
| システム OpenRouter | 環境のキーと設定済みモデル | 専用ホストの Chat Completions |
| システム Google AI Studio | 環境のキーと設定済みモデル | 専用ホストの Gemini `generateContent` |
| 席別 OpenAI 互換 | ホストが選択する運営許可済みURL、モデル識別子、席専用キー | 許可URLの Chat Completions |

ブラウザからの秘密は HTTPS の書き込み経路で受け取り、設定状態を表示する際には「設定済み」と上限だけを返す。席専用キーをルーム・試合アーカイブへ書き込まない。現在のホストとロビー状態、席、ルーム担当世代を照合して設定する。ホスト移譲時に席別資格情報を無効化し、ルールベースへ戻す。プロセス再起動で失われた席別接続はロビーから設定し直せる。

```mermaid
flowchart LR
    View[可視戦況と候補] --> Budget[席と運営の上限を確認]
    Budget --> Adapter[接続先別アダプター]
    Adapter --> Queue[世代と期限付きの提案]
    Queue --> Commit[人間命令の後に通常検証]
    Commit --> Match[試合状態を確定]
    Queue -->|失敗・期限切れ| Rule[ルールベース]
    Rule --> Commit
```

[OpenRouter 認証](https://openrouter.ai/docs/api_reference/authentication)・[Gemini API の API キー](https://ai.google.dev/gemini-api/docs/api-key)・[OWASP の接続先検証](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
