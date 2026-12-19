# chant-engine

詠唱ジェネレーターの共有コアです。黒棺詠唱ジェネレーターと聖買戦争 ｜ Unlimited Cart Works が使う「状態管理・抽選・固定／再抽選・編集・Undo・共有URL」を1つにまとめ、作品側はデータ・文型・見た目だけを持つ形にします。

設計の正本は [ENGINE.md](ENGINE.md) です。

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

## 検証

```sh
node test/parity.js <黒棺 data.js のパス>
```

## 導入形態

各作品リポジトリへ git submodule で取り込みます（関連地図の map-engine と同じ方式）。
`file://` でローカル実行する場合は submodule のチェックアウトが必要です。

## 移行状況

- Phase 1（完了）: 黒棺側のロジックから engine.js を切り出し、同等性検証を作成
- Phase 2（完了）: 黒棺本体のエンジンへの載せ替え（submodule 導入、公開ページで動作確認済み）
- Phase 3（完了）: 聖買戦争の載せ替え（submodule 導入、共有URLを獲得、公開ページで動作確認済み）
- Phase 4（完了）: 聖買戦争へ店横断混合「闇鍋」を移植（v0.4.0 の素パック保持を利用）
- 3作目（試作中）: 演説ジェネレーターのために v0.5.0 で可変長列挙（unit.repeat）／
  パック meta の変数展開（api.fill）／行の声（unit.voice）を追加。アダプタは
  `adapters/speech.js`、検証は `test/speech.js`。黒棺 parity と聖買 cart の
  既存テストは全て通り続けている
