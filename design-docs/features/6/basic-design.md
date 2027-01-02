# 基本設計

## 構成と責務

既存の React と Canvas を使い、Material 3 の明暗テーマを CSS カスタムプロパティで定義する。基調色は青緑とし、陣営色はその上で役割を持つ別の配色と形で示す。色、形状、文字、サーフェス、状態レイヤーを共通化する。ボタンは filled、tonal、outlined、text を操作の重要度に応じて使う。フォームはネイティブ入力、観戦設定はチェックボックスの意味を持つ操作を使う。

トップと招待はフォームに、ロビーは陣営とホスト操作に、戦場は盤面と命令に優先順を付ける。狭い画面は単一列と独立した盤面スクロールにする。広い画面は盤面と命令を並べる。結果と年表は試合画面で使ったカードと同じ体系にそろえる。

## 主なフローと契約

参加、ルーム設定、試合、結果は既存のサーバー状態と権限で切り替える。ポインターとキーボードは同じセル選択処理を通り、既存の命令を送る。接続状態とエラーは画面上の表示とライブ通知を持つ。設定や端末の色設定を変えてもサーバーに送るデータは同じとする。

[Material 3 の色の役割](https://m3.material.io/styles/color/the-color-system)・[ボタン](https://m3.material.io/components/buttons/)・[状態](https://m3.material.io/m3/pages/interaction-states)・[タイポグラフィ](https://m3.material.io/styles/typography/applying-type)
