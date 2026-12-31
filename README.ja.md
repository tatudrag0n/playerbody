# PlayerBody

**エージェントにチートメニューではなく「身体」を。**

PlayerBody は、Minecraft Java Edition のエージェントに**ネイティブな身体**を与えるオープンソースの基盤です。エージェントはプレイヤーが見える範囲の観測を受け取り、プレイヤーと同じ入力――視線、前後左右、ジャンプ、スプリント、スニーク、攻撃、使用、ホットバー選択――で動きます。テレポート、noclip、サーバープラグイン、ワールド改変は使いません。身体は Fabric クライアント mod、頭脳はゲームの外にあり、ループバック HTTP の **BodyLink v0** で話します。

> **状態: v0.4.0 開発者プレビュー（Minecraft Java 26.4.1）。** 敵対モブの当たり判定・敵対性・速度を観測し、接近・照準・攻撃クールダウンに合わせたクリックを行う **`CombatFollower`** を追加しました。パルクール移動と相互作用レイヤーも含みます。プレイヤー並みのプレイへの土台であり、「もう人間と同じように遊べる」という主張ではありません。

## 特徴

- **ネイティブ操作。** Fabric クライアント内で `VirtualInput`（`KeyboardInput` のサブクラス）をローカルプレイヤーに差し込みます。物理・当たり判定・通常のクライアント→サーバーパケットはバニラの `LocalPlayer` がそのまま処理します。
- **プレイヤーに許された操作だけ。** 位置や速度、ブロック、ゲームモードを直接書き換えません。視線は yaw/pitch を設定（マウス操作と同等）、移動はキー入力のみです。
- **相互作用もバニラ経路。** `attack` と `use` は、人間のマウスと同じ `KeyMapping` の状態とクリックイベントを駆動します。クールダウン、ブロック破壊、設置、アイテム使用と離す処理はバニラのままです。ホットバー選択はインベントリの選択スロット、画面を閉じる操作はクライアント UI を使います。
- **知覚はローカルかつ限定。** 周囲のブロック・エンティティはクライアント側で取得し、クライアント自身のレイキャストで視線を遮られていないものだけに絞ります。エンティティはクライアントに見える当たり判定寸法、Enemy 判定、観測速度だけを含みます。体力、装備、隠れたエンティティは公開しません。サーバーへの問い合わせ、鉱石マップ、チェストの中身もありません。
- **リース制御。** 入力コマンドはすべて期限付きです。エージェントが止まれば、バニラのキーボード操作へ自動的に戻ります。明示的な停止 API もあります。
- **移動の物差し。** 平地スプリント、6ゲートのスラローム、1ブロックの段差、180° の向き直り、1/2/3ブロックの穴ジャンプ、混合パルクールコース、シード付きの未見パルクールを測るベンチマークを含みます。速度や1tickあたりの移動量も検査します。
- **戦闘の物差し。** Combat Benchmark v0.1 は、通常 AI のゾンビ・ハスク・スパイダー・スケルトン、2体組、3体の群れを鉄装備の閉鎖アリーナで戦わせ、勝利・被ダメージ・攻撃クリック・死亡を計測します。

既存プロジェクトとの関係は [docs/prior-art.md](docs/prior-art.md) を参照してください。小さくプレイヤーに許された移動・相互作用用の身体 API、短いリース、再現可能な移動・戦闘ベンチマークの組み合わせが、このプロジェクトの狙いです。

## 現在の検証結果

2026-12-31 の v0.3.0 ビルド（Minecraft 26.4.1、バニラ 26.4.1 サーバー、Fabric Loader 0.20.1）は、固定8シナリオ **8/8**、開発シード30件 **30/30**、未見の最終ホールドアウト（シード301–320）**20/20** を達成しました。最終セットはコントローラ凍結後に1回だけ実行しています。全実行でリース切れ0、体力損失0、`stayed_on_course=true`、すべての安全検査が合格でした。ホールドアウトは時間4.50–9.00秒、平均速度4.50–5.45 m/s（スプリントの0.802–0.971倍）、最大速度9.628 m/s、最大ステップ0.385 blocks/tickでした。

| シナリオ | 結果 | 時間 | 平均速度 | 補足 |
| --- | --- | ---: | ---: | --- |
| 1 / 2 / 3ブロックの穴ジャンプ | PASS | 4.50 / 4.40 / 5.10 秒 | 4.30 / 4.49 / 4.34 m/s | 向こう側の足場に着地し、y=201 に接地 |
| 混合パルクール足場 | PASS | 6.60 秒 | 5.06 m/s | 斜め・直線の穴を含む4ウェイポイント |
| 平地 / スラローム / 段差 / 向き直り | PASS | 9.80 / 30.41 / 4.70 / 3.50 秒 | 5.06 / 4.23 / 3.83 / 3.10 m/s | 元の v0.1 シナリオも 4/4 |

生データ: [固定スイート](benchmarks/results/m1-fixed-all-v0.3.0-final.json)、[最終ホールドアウト](benchmarks/results/m1-heldout-301-320-final.json)、[30シード開発実行](benchmarks/results/m1-dev12-trigger07-1-30.json)。詳細は [検証ノート](docs/validation.md)、[ベンチマーク定義](docs/benchmark.md) を参照してください。単一マシンでの開発者プレビュー計測であり、人間ベースライン研究ではありません。

同じ v0.4.0 ビルドで、**Combat Benchmark v0.1 は21/21試行に勝利**しました（7シナリオ×3回、通常難易度、鉄の剣＋鉄装備、閉鎖アリーナ）。死亡0、リース切れ0、全検査合格です。最も難しい3体の群れは7.92–9.52秒、被ダメージ4.44–8.16、残り体力11.84でした。全試行の最大速度は9.89 m/s（ノックバックを含む）、最大ステップは0.469 blocks/tickです。

| 戦闘シナリオ | 試行 | 時間 | 被ダメージ | 最小体力 |
| --- | ---: | ---: | ---: | ---: |
| ゾンビ / ハスク | 6/6 | 3.36–3.43 秒 | 0.0 | 20.0 |
| スパイダー | 3/3 | 2.81–3.22 秒 | 0.0–0.93 | 19.07 |
| スケルトン | 3/3 | 3.38–4.55 秒 | 0.0–2.64 | 17.36 |
| ゾンビ + スパイダー | 3/3 | 5.31–5.61 秒 | 0.88–2.18 | 17.82 |
| ゾンビ + スケルトン | 3/3 | 6.28–6.68 秒 | 1.38–2.76 | 17.24 |
| ゾンビ + スケルトン + スパイダー | 3/3 | 7.92–9.52 秒 | 4.44–8.16 | 11.84 |

生データ: [combat-final-v0.4.0.json](benchmarks/results/combat-final-v0.4.0.json)。定義と限界: [docs/combat.md](docs/combat.md)。コントローラは敵対エンティティを選び、クライアントに見える当たり判定へ照準し、近接距離まで寄り、バニラの攻撃クールダウンが満ちたときだけ1tickの攻撃クリックを送ります。隠れたモブ体力は使いません。攻撃を保持しただけの最初の実機プロトタイプはゾンビに敗れました（バニラのエンティティ攻撃はクリックの立ち上がりを消費します）。経緯は [検証ノート](docs/validation.md) に記録しています。

v0.2 の相互作用チェックは [interaction live checks](benchmarks/results/interaction-live-checks-2026-12-31.json) に記録されています。ホットバー選択、石ブロックの設置（個数16→15）、ダイヤモンドのツルハシでの破壊と `breaking.progress`、金のリンゴを食べたときの `using_item` のカウントダウン、チェスト画面を開いた状態での移動・視線・スロット変更の抑止、`close_screen` による再開を確認しました。

## クイックスタート（プレイヤー）

必要なもの: Minecraft **Java Edition 26.4.1**、Fabric Loader **0.20.1 以上**、Fabric API **0.170.1+26.4.1**、Java 25（ビルド用）。v0 は 26.4.1 専用です。

1. ビルド: `./gradlew build`（Windows は `gradlew.bat build`）。
2. `build/libs/` の PlayerBody jar と、対応する Fabric API jar を Minecraft の `mods/` に入れる。
3. Fabric でゲームを起動してワールド／サーバーに参加する。PlayerBody が `http://127.0.0.1:8734` でループバック限定の HTTP サーバーを開始します。
4. 初回起動時に `config/playerbody.properties` と `config/playerbody.token` が作られます。トークンは秘密情報として扱い、コミット・共有しないでください。
5. 確認:

   ```sh
   curl http://127.0.0.1:8734/v0/health
   curl -H "Authorization: Bearer $(cat ~/.minecraft/config/playerbody.token)" \
        http://127.0.0.1:8734/v0/state
   ```

Windows では設定フォルダは `%APPDATA%\.minecraft\config`、トークンは `playerbody.token` です。Fabric 開発クライアントでは `run/config/` に作られます。

## クイックスタート（エージェント開発者）

TypeScript SDK は実行時依存なしで、Node.js 26 の型ストリップで直接動きます。

```sh
npm --prefix sdk install
npm --prefix sdk test
npm --prefix sdk run typecheck
```

現在のワールドの座標へ歩かせる:

```sh
node sdk/src/cli.ts walk-to --x 10.5 --z 14.5 --timeout-ms 30000
```

直接使う:

```ts
import { BodyClient, WaypointFollower } from './sdk/src/index.ts';

const body = new BodyClient();
const state = await body.waitForWorld({ timeoutMs: 10_000 });
const follower = new WaypointFollower({ x: 10.5, z: 14.5, stopRadius: 0.5 });
const command = follower.next(state);
if (command) await body.input(command);
// 50ms ごとに観測→入力。最後に body.stop()
```

同じ高さの穴を越えるには `ParkourFollower` を使います。プレイヤーに見える `senses.blocks` を目標方向へ走査し、`maxGapJump` 以内に着地が見えればジャンプし、越えられない縁の前では減速します。`targetY` を指定すると、その高さに接地して到着した場合だけ成功とみなします。

```ts
import { ParkourFollower } from './sdk/src/index.ts';

const follower = new ParkourFollower({
  x: 12.5, z: 22, targetY: 201,
  jumpTriggerDistance: 0.7,
});
```

近接戦闘には `CombatFollower` を使います。見えている敵対エンティティを選び、クライアントに見える当たり判定へ照準し、近接距離まで寄り、`attack_strength` が0.95以上のときだけ1tickの `attack` クリックを送ります。バニラはエンティティ攻撃のクリックを立ち上がりで消費するため、クリック間で攻撃フラグを離します。

```ts
import { CombatFollower } from './sdk/src/index.ts';

const fighter = new CombatFollower({ targetPriority: ['minecraft:skeleton'] });
const command = fighter.next(state);
if (command) await body.input(command);
```

相互作用も同じ入力 API を使います:

```ts
// スロット0を選び、少し下を向いて右クリック（use）を短いリースで1回押す
await body.input({ seq: 10, lease_ms: 150, select_slot: 0, look: { yaw: 0, pitch: 30 }, keys: { use: true } });
await body.input({ seq: 11, lease_ms: 150 }); // 離す

// ブロックを壊す間は左クリック（attack）を保持し、状態→入力を送り続ける
await body.input({ seq: 12, lease_ms: 250, keys: { attack: true }, look: { yaw: 0, pitch: 30 } });
```

プロトコル仕様は [docs/protocol.md](docs/protocol.md)、SDK の詳細は [sdk/README.md](sdk/README.md) にあります。

## 仕組み

```text
  エージェント / LLM / 方策             任意の SDK とコントローラ
        │  BodyLink v0（HTTP + JSON、127.0.0.1:8734、Bearer トークン）
        ▼
  PlayerBody Fabric クライアント mod
        ├─ 観測: プレイヤー状態、視線で見えるブロック・エンティティ、現在のリース
        ├─ ControlState: キー + 短いリース + 一度だけ適用する視線/スロット/画面要求
        ├─ VirtualInput → LocalPlayer の移動、InteractionController → バニラの attack/use KeyMapping
        └─ バニラのクライアント UI / ヒット結果 → 観測（hotbar、using_item、breaking、screen）
```

リースが有効な間だけエージェントの移動キーを供給し、無効・画面表示中・期限切れのときはバニラのキーボード処理を呼びます。相互作用は `InteractionController` がバニラの attack/use `KeyMapping` の状態とクリックイベントを設定し、バニラの `handleKeybinds()` が攻撃・採掘・設置・アイテム使用を行います。画面が開いている間はこれらの入力を抑止します。観測と入力の適用はクライアントスレッドで行い、HTTP ハンドラは JSON の検証とスレッド安全な状態の受け渡しだけを担当します。

## v0.4 の範囲と正直な限界

- 実装済み: 視線、前後左右、ジャンプ、スプリント、スニーク、リース、停止、視線で見える周囲の地形・エンティティ（当たり判定・Enemy 判定・速度を含む）、ホットバーの中身と選択、攻撃・使用、破壊進捗、ブロック設置、アイテム使用の保持、画面の観測と閉じる操作、TypeScript クライアント、ウェイポイント追従、穴認識 `ParkourFollower`、`CombatFollower`、シード付きパルクールコース、戦闘ベンチマークと移動ベンチマーク。
- **未実装:** クリーパーの爆発回避、エンダーマンのテレポート対応、盾・ポーション・飛び道具、ボス戦、1×1 柱の精密着地、高低差のあるパルクール、水・はしご・登攀、障害物回避や一般的な経路探索、インベントリ画面の操作、クラフト、コンテナ管理、チャット、睡眠、取引、ポータル。
- コントローラは**平地と1ブロックの段差**向けの `WaypointFollower`、**同じ高さの穴**向けの `ParkourFollower`、**単一ターゲット近接**の `CombatFollower` です。一般的なナビゲータではありません。パルクール生成コースは幅3/5、長さ5〜7の足場を使い、戦闘スイートは通常難易度・鉄装備・閉鎖平面アリーナを使います。
- 周囲の地形はクライアントのレイキャストで視線を遮られたものを除外しますが、FOV 制限はありません。記憶モデルもなく、観測は現在のスナップショットのみです。
- 速度は直前の完了 tick の移動量×20（blocks/s）。テレポート相当の移動は速度0として扱います。
- Minecraft クライアントの起動が必要です。ヘッドレスのプロトコルボットではありません。
- Mojang Studios / Microsoft とは無関係です。Minecraft は Mojang Synergies AB の商標です。

## 開発と検証

```sh
./gradlew test            # Java 単体テスト（リース状態、厳格な入力パーサー、相互作用の状態/パーサー）
./gradlew build           # コンパイル、テスト、Fabric mod のパッケージ
npm --prefix sdk test     # SDK / follower / parkour / combat / CLI のテスト（56件）
npm --prefix sdk run typecheck
```

ローカル受け入れでは、RCON をループバックで有効にしたバニラ 26.4.1 サーバーと、`-Pplayerbody.quickPlay=127.0.0.1:25565` で起動した Fabric 開発クライアントを使いました。セットアップは [benchmarks/README.md](benchmarks/README.md) を参照してください。

## ライセンスと参加

Apache-2.0（[LICENSE](LICENSE)、[NOTICE](NOTICE)）。コントリビューションは [CONTRIBUTING.md](CONTRIBUTING.md)、脆弱性は [SECURITY.md](SECURITY.md) を参照してください。

リポジトリ: <https://github.com/tatudrag0n/playerbody>

English README: [README.md](README.md)
