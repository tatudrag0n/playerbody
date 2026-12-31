# PlayerBody

**エージェントにチートメニューではなく「身体」を。**

PlayerBody は、Minecraft Java Edition のエージェントに**ネイティブな身体**を与えるオープンソースの基盤です。エージェントはプレイヤーが見える範囲の観測を受け取り、プレイヤーと同じ入力――視線、前後左右、ジャンプ、スプリント、スニーク――で動きます。テレポート、noclip、サーバープラグイン、ワールド改変は使いません。身体は Fabric クライアント mod、頭脳はゲームの外にあり、ループバック HTTP の **BodyLink v0** で話します。

> **状態: v0.1.0 開発者プレビュー（Minecraft Java 26.4.1）。** 身体 API、リースによる安全機構、TypeScript SDK、ウェイポイント追従、再現可能な4シナリオの移動ベンチマークを実装し、実際のバニラサーバーで動かしました。プレイヤー並みの移動への土台であり、「もう人間と同じように遊べる」という主張ではありません。

## 特徴

- **ネイティブ操作。** Fabric クライアント内で `VirtualInput`（`KeyboardInput` のサブクラス）をローカルプレイヤーに差し込みます。物理・当たり判定・通常のクライアント→サーバーパケットはバニラの `LocalPlayer` がそのまま処理します。
- **プレイヤーに許された操作だけ。** 位置や速度、ブロック、ゲームモードを直接書き換えません。視線は yaw/pitch を設定（マウス操作と同等）、移動はキー入力のみです。
- **知覚はローカルかつ限定。** 周囲のブロック・エンティティはクライアント側で取得し、クライアント自身のレイキャストで視線を遮られていないものだけに絞ります。サーバーへの問い合わせ、鉱石マップ、チェストの中身、隠れたエンティティは公開しません。
- **リース制御。** 入力コマンドはすべて期限付きです。エージェントが止まれば、バニラのキーボード操作へ自動的に戻ります。明示的な停止 API もあります。
- **移動の物差し。** 平地スプリント、6ゲートのスラローム、1ブロックの段差、180° の向き直りを測るベンチマークを含みます。速度や1tickあたりの移動量も検査します。

既存プロジェクトとの関係は [docs/prior-art.md](docs/prior-art.md) を参照してください。小さくプレイヤーに許された移動用の身体 API、短いリース、再現可能な移動ベンチマークの組み合わせが、このプロジェクトの狙いです。

## 現在の検証結果

2026-12-31 のローカル受け入れ実行（Minecraft 26.4.1、バニラ 26.4.1 サーバー、Fabric Loader 0.20.1）は、連続する2回のフル実行がどちらも 4/4 合格しました。以下は1回目の結果です:

| シナリオ | 結果 | 時間 | 平均速度 | 補足 |
| --- | --- | ---: | ---: | --- |
| 平地スプリント 48ブロック | PASS | 9.39 秒 | 5.13 m/s | バニラスプリント速度の 0.914 倍、経路 48.19m、停止後の目標距離 0.21m |
| 6ゲートのスラローム | PASS | 27.84 秒 | 4.24 m/s | 経路 118.15m、経路効率 0.965 |
| 1ブロックの段差 | PASS | 4.79 秒 | 3.86 m/s | ジャンプ入力は1回、y=202 の上に到着、ダメージなし |
| 180° 向き直って戻る | PASS | 2.83 秒 | 3.32 m/s | 経路 9.38m、停止後の目標距離 0.44m |

4/4 が暫定 v0.1 ゲートに合格しました（リース切れ 0、失った体力 0、最大ステップ 0.281 blocks/tick、最大速度 5.612 m/s）。詳細は [検証ノート](docs/validation.md)、[ベンチマーク定義](docs/benchmark.md)、[生データ](benchmarks/results/local-2026-12-31.json) を参照してください。単一マシンでの開発者プレビュー計測であり、人間ベースライン研究ではありません。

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

プロトコル仕様は [docs/protocol.md](docs/protocol.md)、SDK の詳細は [sdk/README.md](sdk/README.md) にあります。

## 仕組み

```text
  エージェント / LLM / 方策             任意の SDK とコントローラ
        │  BodyLink v0（HTTP + JSON、127.0.0.1:8734、Bearer トークン）
        ▼
  PlayerBody Fabric クライアント mod
        ├─ 観測: プレイヤー状態、視線で見えるブロック・エンティティ、現在のリース
        ├─ ControlState: キー + 短いリース + 一度だけ適用する視線要求
        └─ VirtualInput（KeyboardInput のサブクラス）→ LocalPlayer → バニラサーバー
```

リースが有効な間だけエージェントの7キーを供給し、無効・期限切れのときはバニラのキーボード処理を呼びます。観測と入力の適用はクライアントスレッドで行い、HTTP ハンドラは JSON の検証とスレッド安全な状態の受け渡しだけを担当します。

## v0.1 の範囲と正直な限界

- 実装済み: 視線、前後左右、ジャンプ、スプリント、スニーク、リース、停止、視線で見える周囲の地形・エンティティ、選択中ホットバー、TypeScript クライアント、ウェイポイント追従（旋回上限、ブレーキ、水平衝突時のジャンプ）、ベンチマーク。
- **未実装:** 穴や段差のパルクール、水・はしご・登攀、障害物回避や一般的な経路探索、戦闘、採掘、設置、クラフト、アイテム使用、コンテナ、チャット、睡眠、取引、ポータル。
- 追従コントローラは**平地と1ブロックの段差向け**で、一般的なナビゲータではありません。
- 周囲の地形はクライアントのレイキャストで視線を遮られたものを除外しますが、FOV 制限はありません。記憶モデルもなく、観測は現在のスナップショットのみです。
- 速度は直前の完了 tick の移動量×20（blocks/s）。テレポート相当の移動は速度0として扱います。
- Minecraft クライアントの起動が必要です。ヘッドレスのプロトコルボットではありません。
- Mojang Studios / Microsoft とは無関係です。Minecraft は Mojang Synergies AB の商標です。

## 開発と検証

```sh
./gradlew test            # Java 単体テスト（リース状態、厳格な入力パーサー）
./gradlew build           # コンパイル、テスト、Fabric mod のパッケージ
npm --prefix sdk test     # SDK / follower / CLI のテスト（32件）
npm --prefix sdk run typecheck
```

ローカル受け入れでは、RCON をループバックで有効にしたバニラ 26.4.1 サーバーと、`-Pplayerbody.quickPlay=127.0.0.1:25565` で起動した Fabric 開発クライアントを使いました。セットアップは [benchmarks/README.md](benchmarks/README.md) を参照してください。

## ライセンスと参加

Apache-2.0（[LICENSE](LICENSE)、[NOTICE](NOTICE)）。コントリビューションは [CONTRIBUTING.md](CONTRIBUTING.md)、脆弱性は [SECURITY.md](SECURITY.md) を参照してください。

English README: [README.md](README.md)
