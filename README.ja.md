# PlayerBody

**エージェントにチートメニューではなく「身体」を。**

PlayerBody は、Minecraft Java Edition のエージェントに**ネイティブな身体**を与えるオープンソースの基盤です。エージェントはプレイヤーが見える範囲の観測を受け取り、プレイヤーと同じ入力――視線、前後左右、ジャンプ、スプリント、スニーク、攻撃、使用、ホットバー選択――で動きます。テレポート、noclip、サーバープラグイン、ワールド改変は使いません。身体は Fabric クライアント mod、頭脳はゲームの外にあり、ループバック HTTP の **BodyLink v0** で話します。

> **状態: v0.7.0 開発者プレビュー（Minecraft Java 26.4.1）。** **プレイヤー対プレイヤー戦**を追加しました。2クライアント PvP ベンチマーク、プレイヤーターゲット選択、相手の盾・アイテム使用の観測、攻撃間の盾保持タイミング、任意の金のリンゴ回復を含みます。推奨の鉄の斧プロファイルはスクリプト相手に 5/5 勝ち、2027-01-01 の同一装備（両者 iron axe＋shield）の人間ミラー戦では 7.69 秒・残り体力8.4でユーザーに勝ち、続く5本勝負も4–1で勝ちました（各ラウンド開始時は両者20.0）。モブ戦闘の幅、FOV、パルクール、相互作用も維持しています。[PvP ルール](docs/pvp.md)、[現在の検証結果](#現在の検証結果)、[ロードマップ](docs/roadmap.md)を参照してください。

## 特徴

- **ネイティブ操作。** Fabric クライアント内で `VirtualInput`（`KeyboardInput` のサブクラス）をローカルプレイヤーに差し込みます。物理・当たり判定・通常のクライアント→サーバーパケットはバニラの `LocalPlayer` がそのまま処理します。
- **プレイヤーに許された操作だけ。** 位置や速度、ブロック、ゲームモードを直接書き換えません。視線は yaw/pitch を設定（マウス操作と同等）、移動はキー入力のみです。
- **相互作用もバニラ経路。** `attack` と `use` は、人間のマウスと同じ `KeyMapping` の状態とクリックイベントを駆動します。クールダウン、ブロック破壊、設置、アイテム使用と離す処理はバニラのままです。ホットバー選択はインベントリの選択スロット、画面を閉じる操作はクライアント UI を使います。
- **知覚はローカルかつ限定。** 周囲のブロック・エンティティはクライアント側で取得し、クライアント自身のレイキャストで視線を遮られていないものだけに絞ります。設定可能な FOV コーン（既定 360° = 無効）も利用できます。エンティティはクライアントに見える当たり判定寸法、Enemy 判定、観測速度だけを含みます。体力、装備、隠れたエンティティは公開しません。サーバーへの問い合わせ、鉱石マップ、チェストの中身もありません。
- **リース制御。** 入力コマンドはすべて期限付きです。エージェントが止まれば、バニラのキーボード操作へ自動的に戻ります。明示的な停止 API もあります。
- **移動の物差し。** 平地スプリント、6ゲートのスラローム、1ブロックの段差昇り・降り、180° の向き直り、1/2/3ブロックの穴ジャンプ、混合パルクールコース、シード付きの未見パルクールを測るベンチマークを含みます。速度や1tickあたりの移動量も検査します。
- **戦闘の物差し。** Combat Benchmark v0.1 は、通常 AI のゾンビ・ハスク・スパイダー・スケルトン・クリーパー・ウィッチ、盾付きスケルトン、カボチャをかぶったエンダーマン、クリティカルジャンプのゾンビ、2体組、3体の群れを鉄装備の閉鎖アリーナで戦わせ、勝利・被ダメージ・攻撃クリック・死亡を計測します。

既存プロジェクトとの関係は [docs/prior-art.md](docs/prior-art.md) を参照してください。小さくプレイヤーに許された移動・相互作用用の身体 API、短いリース、再現可能な移動・戦闘ベンチマークの組み合わせが、このプロジェクトの狙いです。

## 現在の検証結果

2026-12-31 の v0.6.0 ビルドでは、実際の Minecraft クライアント2つを使ったスクリプト PvP **10/10** ラウンドに勝利しました。ベースライン相手に 5/5、推奨の鉄の斧プロファイルで盾とストレイフを使う鉄の剣相手に 5/5 です。エージェントは一度も死亡せず、斧スイートは 12.47–16.84 秒、残り体力 4.4–17.9 でした。同じ斧同士のミラーは 2/3、剣と盾のミラーは 1/3 なので、無敵ではありません。2027-01-01 にユーザーが `PvPOpponent` を操作して実際に対戦しました。最初の斧 vs 剣は不公平との指摘を受けて記録から除外し、両者 iron axe＋shield・フルアイアンの公平なミラーを実施。開始時は両者20.0で、エージェントが7.69秒、残り体力8.4で勝利しました（[ミラーレポート](benchmarks/results/pvp-human-live-duel-mirror.json)）。続く同一装備の5本勝負は **エージェント4–1**、全ラウンド開始時20.0/20.0。第4ラウンドはユーザーの勝ち（4.70秒、ユーザー残り体力12.4）、他4本はエージェントの勝ち（7.44–17.66秒）でした（[5本勝負レポート](benchmarks/results/pvp-human-live-series5.json)）。1試合＋5本勝負であり、広い人間ベースラインではありません。v0.6.1 後の広がり（弓、柱/開天井ステージ、エンチャント装備、ポーション）は [pvp-breadth.md](docs/pvp-breadth.md) に記録しています。`pillars` の `duel_enchanted_potions` で人間戦1勝（36.68秒）がある一方、斧・剣盾・弓・毒矢弓の人間戦は敗北のままです。

| PvP 最終スイート（v0.6.0） | ラウンド | エージェント勝利 | 時間 | 残り体力 |
| --- | ---: | ---: | ---: | ---: |
| 鉄の斧＋盾 vs 鉄の剣＋盾、両者とも盾/ストレイフ（`duel_axe`） | 5 | **5** | 12.47–16.84 秒 | 4.4–17.9（平均10.2） |
| 鉄の剣＋盾 vs ベースライン相手（`duel_basic`） | 5 | **5** | 7.16–8.58 秒 | 13.8–20.0（平均17.5） |

生データ: [最終斧 5/5](benchmarks/results/pvp-final-axe-v0.6.0.json)、[最終ベーシック 5/5](benchmarks/results/pvp-final-basic-v0.6.0.json)、[斧ミラー 2/3](benchmarks/results/pvp-dev-axe-mirror-v0.6.0.json)、[剣盾ミラー 1/3](benchmarks/results/pvp-dev-shield-v0.6.0.json)。v0.6.1 は任意の金のリンゴ回復を追加。[回復あり斧ミラー](benchmarks/results/pvp-final-axe-heal-v0.6.1.json)は最終 1/3（開発時 2/3、合計 3/6）で、回復なし斧ミラーと同程度。能力追加であり、優位性の計測ではありません。ルール、2クライアントの準備、人間対戦の手順: [docs/pvp.md](docs/pvp.md)。

2026-12-31 の v0.5.0 ビルド（Minecraft 26.4.1、バニラ 26.4.1 サーバー、Fabric Loader 0.20.1）は、固定移動スイート **9/9**（1ブロック段差降りを含む）、戦闘スイート **36/36**（12シナリオ×3回）、100ms 遅延のゾンビ試行に合格しました。全実行でリース切れ0、全安全検査合格、移動は体力損失0、戦闘は死亡0です。戦闘の最小体力は11.32、最大速度11.28 m/s（バニラのノックバック）、最大ステップ0.564 blocks/tick。v0.3 の未見パルクール20/20も維持しています。

| 移動シナリオ | 結果 | 時間 | 平均速度 | 補足 |
| --- | --- | ---: | ---: | --- |
| 1 / 2 / 3ブロックの穴ジャンプ | PASS | 4.25 / 4.35 / 4.01 秒 | 4.37 / 4.37 / 4.59 m/s | 向こう側の足場に着地し、y=201 に接地 |
| 混合パルクール足場 | PASS | 5.41 秒 | 5.38 m/s | 斜め・直線の穴を含む4ウェイポイント |
| 平地 / スラローム / 段差 / 向き直り | PASS | 9.22 / 28.77 / 4.91 / 3.54 秒 | 5.22 / 4.19 / 3.73 / 2.97 m/s | 元の v0.1 シナリオも 4/4 |
| 1ブロック段差降り | PASS | 2.88 秒 | 3.45 m/s | y=202 の縁から y=201 の床へ降りて到達、ダメージなし |

| 戦闘シナリオ | 試行 | 時間 | 被ダメージ | 最小体力 |
| --- | ---: | ---: | ---: | ---: |
| ゾンビ / ハスク / スパイダー / スケルトン | 12/12 | 2.75–3.65 秒 | 0.0 | 20.0 |
| ゾンビ + スパイダー | 3/3 | 5.11–5.85 秒 | 0.88–2.73 | 17.27 |
| ゾンビ + スケルトン | 3/3 | 5.98–6.72 秒 | 1.38–5.02 | 14.98 |
| ゾンビ + スケルトン + スパイダー | 3/3 | 7.59–8.65 秒 | 2.64–5.40 | 14.60 |
| クリーパー（swelling 回避） | 3/3 | 10.73–11.26 秒 | 0.0 | 20.0 |
| ウィッチ | 3/3 | 4.08–4.58 秒 | 0.0 | 20.0 |
| 盾付きスケルトン | 3/3 | 5.58–6.75 秒 | 1.76–3.52 | 16.48 |
| カボチャをかぶったエンダーマン | 3/3 | 5.61–5.81 秒 | 4.34–8.68 | 11.32 |
| クリティカルジャンプのゾンビ | 3/3 | 4.14–4.33 秒 | 2.76–4.14 | 15.86 |

生データ: [移動 9/9](benchmarks/results/m1-fixed-all-v0.5.0-final.json)、[戦闘 36/36](benchmarks/results/combat-final-v0.5.0.json)、[100ms 遅延](benchmarks/results/combat-dev-latency100.json)。定義と限界: [benchmark.md](docs/benchmark.md)、[combat.md](docs/combat.md)、[validation.md](docs/validation.md)。任意の FOV コーンは180°で実機確認（30ブロック、最大3D角90°）し、最終実行前に既定の360°へ戻しました。

最初の戦闘プロトタイプは攻撃をクリックせず保持したためゾンビに敗れました（バニラのエンティティ攻撃はクリックの立ち上がりを消費します）。経緯は [検証ノート](docs/validation.md) に記録しています。素のエンダーマンは浮遊アリーナ外へテレポートするため、ベンチマークのエンダーマンはカボチャをかぶります。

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

## v0.7.0 の範囲と正直な限界

- 実装済み: 視線、前後左右、ジャンプ、スプリント、スニーク、リース、停止、視線で見える周囲の地形・エンティティ（当たり判定・Enemy 判定・速度・クリーパーの swelling・相手の盾/アイテム使用を含む）、任意の FOV コーン、ホットバーの中身と選択、攻撃・使用、破壊進捗、ブロック設置、アイテム使用の保持、画面の観測と閉じる操作、TypeScript クライアント、ウェイポイント追従、穴認識 `ParkourFollower`、`CombatFollower`（クリーパー回避・盾・クリティカル・優先ターゲット・プレイヤーターゲット・金のリンゴ回復）、シード付きパルクールコース、1ブロック段差降りシナリオ、戦闘ベンチマーク、2クライアント PvP ベンチマーク、移動ベンチマーク。
- **未実装:** ポーションなど金のリンゴ以外の消費アイテム、弓などの飛び道具、開けた地形でのカイト、パケットロス試験、ボス戦、広い人間 PvP ベースライン（人間ミラー1試合は記録済み）、1×1 柱の精密着地、高低差のあるパルクール、水・はしご・登攀、障害物回避や一般的な経路探索、インベントリ画面の操作、クラフト、コンテナ管理、チャット、睡眠、取引、ポータル。
- コントローラは**平地と1ブロックの段差**向けの `WaypointFollower`、**同じ高さの穴**向けの `ParkourFollower`、**単一ターゲット近接**の `CombatFollower` です。一般的なナビゲータではありません。パルクール生成コースは幅3/5、長さ5〜7の足場を使い、戦闘スイートは通常難易度・鉄装備・閉鎖平面アリーナを使います。
- 周囲の地形はクライアントのレイキャストと、設定可能な FOV コーン（`sense_fov`、既定 360° = 無効）で絞り込みます。記憶モデルはなく、観測は現在のスナップショットのみです。
- 速度は直前の完了 tick の移動量×20（blocks/s）。テレポート相当の移動は速度0として扱います。
- Minecraft クライアントの起動が必要です。ヘッドレスのプロトコルボットではありません。
- Mojang Studios / Microsoft とは無関係です。Minecraft は Mojang Synergies AB の商標です。

## 開発と検証

```sh
./gradlew test            # Java 単体テスト（リース状態、厳格な入力パーサー、相互作用の状態/パーサー）
./gradlew build           # コンパイル、テスト、Fabric mod のパッケージ
npm --prefix sdk test     # SDK / follower / parkour / combat / PvP / CLI のテスト（66件）
npm --prefix sdk run typecheck
```

ローカル受け入れでは、RCON をループバックで有効にしたバニラ 26.4.1 サーバーと、`-Pplayerbody.quickPlay=127.0.0.1:25565` で起動した Fabric 開発クライアントを使いました。セットアップは [benchmarks/README.md](benchmarks/README.md) を参照してください。

## ライセンスと参加

Apache-2.0（[LICENSE](LICENSE)、[NOTICE](NOTICE)）。コントリビューションは [CONTRIBUTING.md](CONTRIBUTING.md)、脆弱性は [SECURITY.md](SECURITY.md) を参照してください。

リポジトリ: <https://github.com/tatudrag0n/playerbody>

English README: [README.md](README.md)
