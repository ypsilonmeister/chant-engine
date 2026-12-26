# chant-engine

詠唱ジェネレーターの共有コアです。次の3作品が使う「状態管理・抽選・固定／再抽選・編集・Undo・共有URL」を1つにまとめ、作品側はデータ・文型・見た目だけを持つ形にします。

設計の正本は [ENGINE.md](ENGINE.md) です。

## 詠唱してみる

| 作品 | 遊ぶ | ソース |
|---|---|---|
| 黒棺詠唱ジェネレーター | [黒棺を詠む](https://ypsilonmeister.github.io/kurohitsugi-generator/) | [kurohitsugi-generator](https://github.com/ypsilonmeister/kurohitsugi-generator) |
| 聖買戦争 ｜ Unlimited Cart Works（買い物・麺・鉄道） | [詠唱を作る](https://ypsilonmeister.github.io/unlimited-cart-works/) | [unlimited-cart-works](https://github.com/ypsilonmeister/unlimited-cart-works) |
| 「諸君、私は○○が好きだ」演説ジェネレーター | [演説する](https://ypsilonmeister.github.io/daisuki-speech/) | [daisuki-speech](https://github.com/ypsilonmeister/daisuki-speech) |

実装を小さく試すには、このリポジトリを手元に取得して [星待ち駅の発車案内](examples/night-train.html) をブラウザで開いてください。抽選・固定・編集・Undo・共有リンクの復元まで、サーバーもインストールも不要です。

## 構成

- `engine.js` — 共有コア（単一ファイル、`script` タグ読み込み、ビルド・fetch 不要、`file://` でも動作）
- `adapters/kurohitsugi.js` — 黒棺の既存 data.js（SLOT_META / THEME_PACKS）をエンジンの config へ変換する参照アダプタ
- `test/parity.js` — 黒棺との同等性検証（文型の一致・抽選の不変条件・闇鍋アンカー・Undo・共有URL）

## 使い方（作品側）

```html
<script src="data.js"></script>
<script src="chant-engine/engine.js"></script>
<script src="chant-engine/adapters/kurohitsugi.js"></script>
<script>
  const engine = ChantEngine.createChantEngine(
    KurohitsugiAdapter.kurohitsugiConfig(THEME_PACKS, SLOT_META, { /* 作品側の上書き */ })
  );
  engine.rollAll();
  console.log(engine.getLines());
</script>
```

### 詠唱を共有する

```js
const url = new URL(location.href);             // file:// でも使える
url.hash = 's=' + engine.encodeSnapshot();      // v2: 候補の実値・固定・編集を含む
// 受け取ったページで。返り値が false なら詠唱は元のまま
const ok = engine.decodeShare(url.hash.slice(3));
```

v2 は同じ作品の候補が並び替え・改稿されても、受け取った本文と固定を保ちます。旧 v1 の読込も対応しますが、v1に当時の編集文や候補本文は入っていません。v2 には**自分で編集した本文も入る**ので、渡す前に確認してください。長い演説ではリンクが数千文字になり、送信先によっては切れるため、全文コピーも使えます。トークン上限131,072文字を超える書き出しは `RangeError`。互換範囲・複合操作のUndoは [ENGINE.md](ENGINE.md#現行の共有契約-v0160) へ。

## 検証

```sh
node test/snapshot.js
node test/cart-categories.js
node test/speech.js
node test/mixpool.js
# 各作品のデータを使う場合
node test/snapshot.js ../daisuki-speech/data.js ../unlimited-cart-works/data.js ../kurohitsugi-generator/data.js
node test/parity.js ../kurohitsugi-generator/data.js
node test/cart.js ../unlimited-cart-works/data.js
```

## 導入形態

各作品リポジトリへ git submodule で取り込みます（関連地図の map-engine と同じ方式）。
`file://` でローカル実行する場合は submodule のチェックアウトが必要です。

## 移行状況

- Phase 1（完了）: 黒棺側のロジックから engine.js を切り出し、同等性検証を作成
- Phase 2（完了）: 黒棺本体のエンジンへの載せ替え（submodule 導入、公開ページで動作確認済み）
- Phase 3（完了）: 聖買戦争の載せ替え（submodule 導入、共有URLを獲得、公開ページで動作確認済み）
- Phase 4（完了）: 聖買戦争へ店横断混合「闇鍋」を移植（v0.4.0 の素パック保持を利用）
- 3作目: 演説ジェネレーターのために v0.5.0 で可変長列挙（unit.repeat）／
  パック meta の変数展開（api.fill）／行の声（unit.voice）を追加。アダプタは
  `adapters/speech.js`、検証は `test/speech.js`。黒棺 parity と聖買 cart の
  既存テストは全て通り続けている
