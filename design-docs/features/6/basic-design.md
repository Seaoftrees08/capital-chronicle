# 基本設計

## 構成と責務

既存の React と Canvas を使い、Material 3 の明暗テーマを CSS カスタムプロパティで定義する。基調色は青緑とし、陣営色はその上で役割を持つ別の配色と形で示す。色、形状、文字、サーフェス、状態レイヤーを共通化する。ボタンは filled、tonal、outlined、text を操作の重要度に応じて使う。フォームはネイティブ入力、観戦設定はチェックボックスの意味を持つ操作を使う。

トップと招待はフォームに、ロビーは陣営とホスト操作に、戦場は盤面と命令に優先順を付ける。狭い画面は単一列と独立した盤面スクロールにする。広い画面は盤面と命令を並べる。結果と年表は試合画面で使ったカードと同じ体系にそろえる。

| 役割 | 明 | 暗 | 用途 |
| --- | --- | --- | --- |
| Primary / On primary | `#006b5e` / `#ffffff` | `#83d5c3` / `#00382f` | 主操作 |
| Secondary container / On secondary container | `#cfe8e1` / `#0b201b` | `#354b45` / `#cfe8e1` | 補助操作、試合の状態 |
| Surface / On surface | `#f5fbf7` / `#171d1b` | `#101513` / `#dfe4e0` | 背景、本文 |
| Surface container / Outline | `#e9efeb` / `#6f7974` | `#1d2320` / `#89938e` | カード、入力の境界 |
| Error container / On error container | `#ffdad6` / `#410002` | `#93000a` / `#ffdad6` | エラー通知 |

見出しは headline 32/40 px と title 22/28 px、本文は body 16/24 px、ボタンは label 14/20 px を目安にする。ホバーと押下に現在のラベル色を使った状態レイヤーを重ね、キーボードフォーカスには2 px以上の輪郭を出す。無効状態は操作できないことが見た目とネイティブの属性で分かるようにする。本文と通常ラベルは原則4.5:1以上、操作の境界やフォーカスは3:1以上を確認する。

## 主なフローと契約

参加、ルーム設定、試合、結果は既存のサーバー状態と権限で切り替える。ポインターとキーボードは同じセル選択処理を通り、既存の命令を送る。接続状態とエラーは画面上の表示とライブ通知を持つ。設定や端末の色設定を変えてもサーバーに送るデータは同じとする。

[Material 3 の色の役割](https://m3.material.io/styles/color/the-color-system)・[ボタン](https://m3.material.io/components/buttons/)・[状態](https://m3.material.io/m3/pages/interaction-states)・[タイポグラフィ](https://m3.material.io/styles/typography/applying-type)
