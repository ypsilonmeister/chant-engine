/**
 * chant-engine v0.15.1
 * 詠唱ジェネレーター共有コア: 状態管理 / 抽選 / 固定・再抽選 / 編集 / Undo / 共有URL。
 * ビルドなし・fetch なし・script タグ読み込み（file:// でも動く）前提。
 * ブラウザでは window.ChantEngine、Node では module.exports として使う。
 * 設計: ENGINE.md
 * v0.15.1: 初期表示（initialMulti）でも maxPerKey の上限を守って先頭から選ぶ。
 * 演説アダプタは高まる受けの上限を各1回に変更（同じ受けの連続・重複の解消）。
 *
 * v0.15.0: repeat に sortKey（(item, pool) => number）を追加。抽選・初期表示の整列を
 * 定義順から差し替えられる。演説の情景で「好きだ」の反復を高まる受けの列へ散らすために使う。
 *
 * v0.14.1: 初期表示（initialMulti）でも ensureKeys を保証する。
 *
 * v0.14.0: repeat に ensureKeys（指定キーを必ず1件含める）を追加。演説の情景で
 *   「悲しいものだ」「屈辱の極みだ」を常に入れ、定義順の整列で屈辱が必ず末尾に来るようにする。
 * v0.13.3: 聖買アダプタに shortNames（詠唱本文用の通称）を追加。
 * v0.13.2: 聖買アダプタに bowlPackIds を追加（麺パックの第6節英語を
 *   'to fill my bowl.' に切替。エンジン本体の変更はない）。
 * v0.13.1: 混合パックの初期由来を素パック優先にした（プール外候補の残留防止）。
 * v0.13.0: 混合パックを複数持てるようにし（mixedPackIds）、混合の抽選プールを
 *   素パックごとに絞れる mixedPoolFor(basePackId) を追加（聖買戦争の大項目別
 *   闇鍋用）。未指定時は従来どおり全パック混合で、既存作品の挙動は不変。
 * v0.12.1: 思い出させよう節の repeat 指定の並びを修正（エンジンの repeat 配列は null 枠に先頭仕様が伝播するため、repeat 枠を末尾に置く）。
 * v0.12.0: 演説の思い出させよう節の定型行（起こす2行＋締め1行）を題材共通の池（各5件）＋抽選へ。エンジン本体の変更はない。
 * v0.11.0: rollUnits(list) を追加。複数 unit を履歴1回でまとめて引き直せる
 *   （演説の「後半シャッフル」ボタン用）。固定中の unit は対象から外れる。
 * v0.10.0: 演説アダプタの後半（呼びかけの問い／堪え続けてきた件／精鋭紹介／
 *   思い出させよう／号令）を固定文から候補の池＋抽選へ変更。endure は配列も可。
 *   池の件数と抽選数が同じ題材では従来どおりの出力になる。エンジン本体の変更はない。
 * v0.9.0: repeat に keyOf / maxPerKey（キーごとの上限）を追加。演説の情景で
 *   同じ受けの言葉（屈辱の極みだ等）が1回の生成に重ならないようにする。
 *   上限は可能な範囲で守る緩い制約で、並びは従来どおり候補の定義順を保つ。
 * v0.8.1: repeat の再抽選は現在の組を半分だけ除外する（補集合への往復を防ぐ）。
 * v0.8.0: 演説の抽選数を固定幅へ（様態8／場所10／情景10〜13）。池の拡大は作品側データ。
 * v0.7.1: 演説の列挙・情景の抽選数を原文の量へ（様態7〜8／場所9〜10／情景9〜12）。
 * v0.7.0: repeat を複数枠 unit に対応（枠ごとの配列指定可）。演説アダプタは列挙を1節に統合し後半（握り拳〜号令）を追加。
 * v0.6.0: 演説アダプタの構造を原典の型へ寄せた（様態の列挙／情景の畳みかけ／呼びかけ3段の問い）。エンジン本体の変更はない。
 * v0.5.0: 可変長列挙（unit.repeat）／パック meta の変数展開（api.fill）／行の声（unit.voice, api.getVoices）を追加。
 */
(function (global) {
  'use strict';

  function createChantEngine(config) {
    const packs = config.packs; // [{ id, name, meta, slots: [[候補...], ...] }]
    const packById = {};
    packs.forEach((p) => { packById[p.id] = p; });
    const slotCount = packs[0].slots.length;
    const units = config.units || packs[0].slots.map((_, i) => ({ slots: [i] }));
    const rng = config.rng || Math.random;
    const rollPolicy = config.rollPolicy || 'all';
    const avoidReuse = !!config.avoidReuse;
    const historyLimit = config.historyLimit || 50;
    const editLevel = config.editLevel || 'slot'; // 'slot' | 'line'
    const mixedPackId = config.mixedPackId || null; // 混合モードを表す仮想パックID
    const mixedIds = new Set([].concat(config.mixedPackId || [], config.mixedPackIds || [])); // 混合パックIDの集合（複数可）
    const candidateKey = config.candidateKey || ((c) => (typeof c === 'string' ? c : JSON.stringify(c)));

    // 可変長列挙: unit が { slots: [s], repeat: { min, max } } のとき、その枠は複数候補を保持する。
    // v0.7.0: 複数枠の unit にも対応。repeat を枠と同順の配列で渡すと枠ごとに範囲を指定できる。
    const repeatBySlot = {};
    units.forEach((u) => {
      if (u && u.repeat && u.slots && u.slots.length >= 1) {
        u.slots.forEach((slot, i) => {
          const spec = Array.isArray(u.repeat) ? (u.repeat[i] || u.repeat[0]) : u.repeat;
          if (!spec) return;
          const min = Math.max(1, spec.min || 2);
          const max = Math.max(min, spec.max || min);
          repeatBySlot[slot] = { min, max, keyOf: spec.keyOf || null, maxPerKey: spec.maxPerKey != null ? spec.maxPerKey : null, ensureKeys: Array.isArray(spec.ensureKeys) ? spec.ensureKeys : null, sortKey: typeof spec.sortKey === 'function' ? spec.sortKey : null, strictCap: !!spec.strictCap };
        });
      }
    });
    const isRepeat = (slot) => !!repeatBySlot[slot];

    const isMixed = () => mixedIds.has(state.packId);
    const strategyOf = () => (isMixed() ? (config.mixedStrategy || 'mixed-markov') : 'single');

    function initialPicks(packId) {
      if (config.initialPicks) return config.initialPicks(packId, packs);
      // 混合の初期由来は素パック（basePackId）を優先する。プール外のパックの
      // 候補が初期表示に残るのを防ぐため（v0.13.1）。無ければ従来どおり。
      const origin = isMixedId(packId)
        ? (typeof state !== 'undefined' && state && state.basePackId && packById[state.basePackId] ? state.basePackId : config.defaultOriginPack)
        : packId;
      return Array.from({ length: slotCount }, () => ({ pack: origin, index: 0 }));
    }
    function isMixedId(id) { return mixedIds.has(id); }

    // 混合時の抽選プール。config.mixedPoolFor(basePackId) が pack id 配列を返せば
    // その範囲だけから由来を選ぶ（大項目別闇鍋）。未指定・空なら全パック。
    function mixPool() {
      if (typeof config.mixedPoolFor === 'function') {
        const ids = config.mixedPoolFor(state.basePackId);
        if (Array.isArray(ids) && ids.length) {
          const pool = ids.map((id) => packById[id]).filter(Boolean);
          if (pool.length) return pool;
        }
      }
      return packs;
    }

    // 可変長列挙の初期状態: 各 repeat 枠に先頭 min 件を持たせる
    function initialMulti(packId, picks) {
      const multi = {};
      for (const s of Object.keys(repeatBySlot)) {
        const slot = Number(s);
        const origin = (picks && picks[slot] && picks[slot].pack) || (isMixedId(packId) ? config.defaultOriginPack : packId);
        const len = packById[origin] ? packById[origin].slots[slot].length : 0;
        const count = Math.max(1, Math.min(repeatBySlot[slot].min, len || 1));
        let idxs = Array.from({ length: count }, (_, i) => i);
        // v0.15.1: keyOf/maxPerKey がある枠は、初期表示でも上限を守って先頭から選ぶ
        const rep0 = repeatBySlot[slot];
        if (rep0.keyOf && rep0.maxPerKey != null && packById[origin]) {
          const pool = packById[origin].slots[slot];
          const capOf = (item) => { const k = rep0.keyOf(item); return typeof rep0.maxPerKey === 'function' ? rep0.maxPerKey(k) : rep0.maxPerKey; };
          const kc = {}; const picked = [];
          for (let i = 0; i < pool.length && picked.length < count; i++) {
            const k = rep0.keyOf(pool[i]);
            if ((kc[k] || 0) >= capOf(pool[i])) continue;
            kc[k] = (kc[k] || 0) + 1; picked.push(i);
          }
          if (picked.length >= count) idxs = picked;
        }
        // v0.14.1: 初期表示でも ensureKeys を保証する（末尾の非保証枠から差し替える。決定的な初期状態は保つ）
        const rep = repeatBySlot[slot];
        if (rep.ensureKeys && rep.keyOf && packById[origin]) {
          const pool = packById[origin].slots[slot];
          const ensured = new Set();
          for (const want of rep.ensureKeys) {
            if (idxs.some((i) => rep.keyOf(pool[i]) === want)) { ensured.add(want); continue; }
            const cand = pool.findIndex((item) => rep.keyOf(item) === want);
            if (cand < 0) continue;
            for (let k = idxs.length - 1; k >= 0; k--) {
              if (!ensured.has(rep.keyOf(pool[idxs[k]]))) { idxs[k] = cand; ensured.add(want); break; }
            }
          }
          idxs.sort((a, b) => a - b);
        }
        // v0.15.0: sortKey があれば初期表示もその順序に整列する（第3引数は選ばれた候補の配列）
        if (rep.sortKey && packById[origin]) {
          const pool = packById[origin].slots[slot];
          const chosenItems = idxs.map((i) => pool[i]);
          idxs.sort((a, b) => (rep.sortKey(pool[a], pool, chosenItems) - rep.sortKey(pool[b], pool, chosenItems)) || (a - b));
        }
        multi[slot] = idxs;
      }
      return multi;
    }

    let state = {
      packId: config.initialPack || packs[0].id,
      basePackId: null, // 混合モード時に文型が参照する素のパック
      picks: null,
      multi: {}, // 可変長列挙（repeat 枠）の候補 index 配列: { slot: [index...] }
      locks: Array(units.length).fill(false),
      edits: {},
      overrides: {}, // 枠単位の生値上書き（プールに無い語も可。固定にはならない）
    };
    state.picks = initialPicks(state.packId);
    state.multi = initialMulti(state.packId, state.picks);

    const history = [];
    function snapshot() { return JSON.stringify(state); }
    function pushHistory() {
      history.push(snapshot());
      if (history.length > historyLimit) history.shift();
    }

    function poolOf(packId, slot) { return packById[packId].slots[slot]; }
    function slotValue(slot) {
      const pick = state.picks[slot];
      if (isRepeat(slot)) {
        const idxs = (state.multi && state.multi[slot]) || [pick.index];
        return idxs.map((i) => poolOf(pick.pack, slot)[i]);
      }
      return poolOf(pick.pack, slot)[pick.index];
    }
    function slotValues() {
      const values = [];
      for (let s = 0; s < slotCount; s++) values.push(slotValue(s));
      if (editLevel === 'slot') {
        units.forEach((u, ui) => {
          if (state.edits[ui] !== undefined && u.slots && u.slots.length === 1) values[u.slots[0]] = state.edits[ui];
        });
      }
      for (const s of Object.keys(state.overrides)) values[Number(s)] = state.overrides[s];
      return values;
    }

    // 現在候補を厳密に除いた等確率抽選。excludeKeys にある候補キーも除く。
    function pickIndex(packId, slot, current, excludeKeys) {
      const pool = poolOf(packId, slot);
      let candidates = [];
      for (let i = 0; i < pool.length; i++) {
        if (packId === current.pack && i === current.index) continue;
        if (excludeKeys && excludeKeys.has(candidateKey(pool[i]))) continue;
        candidates.push(i);
      }
      if (candidates.length === 0) { // 除外しすぎた場合は「現在以外」まで緩める
        for (let i = 0; i < pool.length; i++) {
          if (packId === current.pack && i === current.index) continue;
          candidates.push(i);
        }
      }
      if (candidates.length === 0) return current.index; // 候補が1つしかない
      return candidates[Math.floor(rng() * candidates.length)];
    }

    function usedKeys(exceptSlot) {
      const applied = slotValues();
      const keys = new Set();
      for (let s = 0; s < slotCount; s++) {
        if (s === exceptSlot) continue;
        keys.add(candidateKey(applied[s]));
      }
      return keys;
    }

    function randomPack(except) {
      const src = isMixed() ? mixPool() : packs;
      const ids = src.map((p) => p.id).filter((id) => id !== except);
      return ids[Math.floor(rng() * ids.length)];
    }

    function originOfSlot(s) {
      if (state.overrides[s] !== undefined && config.inferOrigin) {
        return config.inferOrigin(s, slotValues()[s], packs) || null;
      }
      return state.picks[s].pack;
    }

    // 可変長列挙の抽選: min〜max 件を重複なく選び直す（可能な限り現在の組を避ける）
    function rollRepeat(slot) {
      delete state.overrides[slot];
      const rep = repeatBySlot[slot];
      const origin = isMixed() ? (state.basePackId || config.defaultOriginPack || state.packId) : state.packId;
      const pool = poolOf(origin, slot);
      const L = pool.length;
      let count = rep.min + Math.floor(rng() * (rep.max - rep.min + 1));
      count = Math.max(1, Math.min(count, L));
      const current = new Set((state.multi && state.multi[slot]) || []);
      // 現在の組は半分だけ除外する（全部除外すると池が抽選数の2倍のときに
      // 補集合へ往復するだけになり、生成の幅が消えるため。v0.8.1）
      const curArr = [...current];
      const exclude = new Set();
      const exCount = Math.floor(curArr.length / 2);
      while (exclude.size < exCount && curArr.length > 0) {
        exclude.add(curArr.splice(Math.floor(rng() * curArr.length), 1)[0]);
      }
      const avail = [];
      for (let i = 0; i < L; i++) if (!exclude.has(i)) avail.push(i);
      const chosen = [];
      if (rep.keyOf && rep.maxPerKey != null) {
        // v0.9.0: キー上限のある枠は、池全体を「現在の組でないもの優先」で走査し、
        // 同じキーを上限までしか選ばない。除外部を先に締めるとキーの多様性が足りず
        // 上限を守りきれないため、除外は優先順位として扱う。上限で弾いた候補は
        // 件数が不足する場合にだけ後から補う（緩い制約）。
        const capOf = (item) => {
          const key = rep.keyOf(item);
          return typeof rep.maxPerKey === 'function' ? rep.maxPerKey(key) : rep.maxPerKey;
        };
        const shuffle = (arr) => {
          const a = arr.slice();
          for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const t = a[i]; a[i] = a[j]; a[j] = t;
          }
          return a;
        };
        const ordered = shuffle(avail).concat(shuffle([...exclude]));
        const keyCount = {};
        const skipped = [];
        // v0.14.0: ensureKeys のキーは必ず1件含める（池に該当が無ければ何もしない）。
        // 並びは後段で定義順に整列されるため、末尾に置きたいキーを保証すれば末尾に来る。
        if (rep.ensureKeys) {
          const chosenSet = new Set(chosen);
          for (const want of rep.ensureKeys) {
            if (chosen.length >= count) break;
            const cands = ordered.filter((idx) => !chosenSet.has(idx) && rep.keyOf(pool[idx]) === want);
            if (cands.length === 0) continue;
            const pick = cands[Math.floor(rng() * cands.length)];
            chosen.push(pick);
            chosenSet.add(pick);
            keyCount[want] = (keyCount[want] || 0) + 1;
          }
        }
        const chosenSet2 = new Set(chosen);
        for (const idx of ordered) {
          if (chosen.length >= count) break;
          if (chosenSet2.has(idx)) continue;
          const key = rep.keyOf(pool[idx]);
          if ((keyCount[key] || 0) >= capOf(pool[idx])) { skipped.push(idx); continue; }
          keyCount[key] = (keyCount[key] || 0) + 1;
          chosen.push(idx);
          chosenSet2.add(idx);
        }
        // strictCap の枠では上限を絶対に守り、件数が上限合計に届かなければそのまま確定する（v0.15.1）
        if (!rep.strictCap) {
          for (const idx of skipped) {
            if (chosen.length >= count) break;
            chosen.push(idx);
          }
        }
      } else {
        while (chosen.length < count && avail.length > 0) {
          chosen.push(avail.splice(Math.floor(rng() * avail.length), 1)[0]);
        }
      }
      if (chosen.length < count && !rep.strictCap) { // 候補が少なく現在の組と重なる場合のみ、重複しない範囲で補う
        const rest = [...current].filter((i) => !chosen.includes(i));
        while (chosen.length < count && rest.length > 0) {
          chosen.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]);
        }
      }
      // 列挙の並びは候補の定義順に保つ。sortKey 指定時はその値（同値は定義順）で整列する（v0.15.0）
      if (rep.sortKey) {
        const chosenItems = chosen.map((i) => pool[i]);
        chosen.sort((a, b) => (rep.sortKey(pool[a], pool, chosenItems) - rep.sortKey(pool[b], pool, chosenItems)) || (a - b));
      } else chosen.sort((a, b) => a - b);
      state.picks[slot] = { pack: origin, index: chosen[0] };
      state.multi[slot] = chosen;
    }

    // 1枠分の抽選。chain は mixed-markov 用の { theme } 保持オブジェクト。
    function rollSlot(slot, chain) {
      if (isRepeat(slot)) { rollRepeat(slot); return; }
      delete state.overrides[slot];
      const current = state.picks[slot];
      const exclude = avoidReuse ? usedKeys(slot) : null;
      const strat = strategyOf();
      if (strat === 'single') {
        state.picks[slot] = { pack: state.packId, index: pickIndex(state.packId, slot, current, exclude) };
        return;
      }
      if (strat === 'mixed-uniform') {
        const pool = mixPool();
        const origin = pool[Math.floor(rng() * pool.length)].id;
        state.picks[slot] = { pack: origin, index: pickIndex(origin, slot, current, exclude) };
        return;
      }
      // mixed-markov: 前の枠のパックに stayProb で留まる
      const stayProb = 1 - (config.chaos == null ? 35 : config.chaos) / 100;
      let origin;
      if (config.markov === false || !chain || !chain.theme) {
        const pool = mixPool();
        origin = pool[Math.floor(rng() * pool.length)].id;
      } else if (rng() < stayProb) {
        origin = chain.theme;
      } else {
        origin = randomPack(chain.theme);
      }
      state.picks[slot] = { pack: origin, index: pickIndex(origin, slot, current, exclude) };
      if (chain) chain.theme = origin;
    }

    // ロック・アンカー方式（mixed-markov 専用）: 固定枠の由来を種に、距離順に連鎖を伸ばす。
    function rollWithAnchors(slotSet) {
      const stayProb = 1 - (config.chaos == null ? 35 : config.chaos) / 100;
      const determined = new Map();
      const lockedSlots = new Set();
      units.forEach((u, ui) => { if (state.locks[ui]) (u.slots || []).forEach((s) => lockedSlots.add(s)); });
      const applied = slotValues(); // 編集で上書きされた値も含む現在値
      lockedSlots.forEach((s) => {
        let origin = state.picks[s].pack;
        if (isMixedId(state.packId) && config.inferOrigin) origin = config.inferOrigin(s, applied[s], packs) || origin;
        determined.set(s, origin);
      });
      const pending = [...slotSet].sort((a, b) => {
        const da = Math.min(...[...determined.keys()].map((k) => Math.abs(k - a)));
        const db = Math.min(...[...determined.keys()].map((k) => Math.abs(k - b)));
        return da - db || a - b;
      });
      for (const s of pending) {
        if (isRepeat(s)) { rollRepeat(s); determined.set(s, state.picks[s].pack); continue; }
        let best = null;
        for (const [j, t] of determined) {
          const d = Math.abs(j - s);
          if (!best || d < best.d || (d === best.d && j < best.j)) best = { theme: t, d, j };
        }
        let origin;
        if (rng() < Math.pow(stayProb, Math.max(1, best.d))) origin = best.theme;
        else origin = randomPack(best.theme);
        const exclude = avoidReuse ? usedKeys(s) : null;
        delete state.overrides[s];
        state.picks[s] = { pack: origin, index: pickIndex(origin, s, state.picks[s], exclude) };
        determined.set(s, origin);
      }
    }

    function unitSlots(ui) { return (units[ui] && units[ui].slots) || []; }
    function lockedSlotSet() {
      const set = new Set();
      units.forEach((u, ui) => { if (state.locks[ui]) unitSlots(ui).forEach((s) => set.add(s)); });
      return set;
    }

    const api = {
      getState: () => JSON.parse(snapshot()),
      getPack: () => (isMixed() && state.basePackId ? packById[state.basePackId] : packById[state.packId]) || null,
      isMixed: () => isMixed(),
      slotValue, slotValues,
      historyLength: () => history.length,

      setPack(packId) {
        if (!isMixedId(packId) && !packById[packId]) throw new Error('unknown pack: ' + packId);
        pushHistory();
        if (isMixedId(packId)) {
          // 混合へ入るときは、直前の実パックを文型の素として保持する
          state.basePackId = isMixed() ? state.basePackId : (state.packId || config.defaultOriginPack);
        } else {
          state.basePackId = null;
        }
        if (config.onPackSwitch === 'reroll' && state.picks) {
          // 固定した枠の値は保ち、未固定の枠だけ新しいパックから引き直す（黒棺の現行挙動）
          const locked = lockedSlotSet();
          state.packId = packId;
          state.edits = {};
          for (const s of Object.keys(state.overrides)) {
            if (!locked.has(Number(s))) delete state.overrides[s];
          }
          if (isMixed() && strategyOf() === 'mixed-markov' && config.markov !== false && locked.size > 0) {
            const slotSet = new Set();
            for (let s = 0; s < slotCount; s++) if (!locked.has(s)) slotSet.add(s);
            rollWithAnchors(slotSet);
            return;
          }
          const chain = { theme: null };
          for (let s = 0; s < slotCount; s++) {
            if (locked.has(s)) { chain.theme = originOfSlot(s) || chain.theme; continue; }
            rollSlot(s, chain);
          }
          return;
        }
        state.packId = packId;
        state.picks = initialPicks(packId);
        state.multi = initialMulti(packId, state.picks);
        state.locks = Array(units.length).fill(false);
        state.edits = {};
        state.overrides = {};
      },

      pushHistory,
      setOption(key, value) { config[key] = value; },
      setOverride(slot, value) { state.overrides[slot] = value; },
      clearOverride(slot) { delete state.overrides[slot]; },
      originOf: (s) => originOfSlot(s),

      // 語の並びから状態を復元する（共有URLの復元など、作品側の形式に合わせるための口）
      setSlotValues(packId, values, origins) {
        if (!isMixedId(packId) && !packById[packId]) return false;
        state.packId = packId;
        state.basePackId = isMixedId(packId) ? (state.basePackId || config.defaultOriginPack || null) : null;
        state.locks = Array(units.length).fill(false);
        state.edits = {};
        state.overrides = {};
        state.multi = {};
        state.picks = values.map((v, s) => {
          let origin = (origins && origins[s]) || null;
          if (!origin && isMixedId(packId) && config.inferOrigin) origin = config.inferOrigin(s, v, packs);
          if (!origin || !packById[origin]) origin = isMixedId(packId) ? (config.defaultOriginPack || packs[0].id) : packId;
          if (Array.isArray(v) && isRepeat(s)) {
            const idxs = v.map((item) => poolOf(origin, s).indexOf(item));
            if (idxs.some((i) => i < 0)) { state.overrides[s] = v; state.multi[s] = [0]; return { pack: origin, index: 0 }; }
            state.multi[s] = idxs;
            return { pack: origin, index: idxs[0] };
          }
          const idx = poolOf(origin, s).indexOf(v);
          if (idx < 0) { state.overrides[s] = v; return { pack: origin, index: 0 }; }
          return { pack: origin, index: idx };
        });
        return true;
      },

      toggleLock(ui) {
        pushHistory();
        state.locks[ui] = !state.locks[ui];
        return state.locks[ui];
      },
      setLock(ui, v) { state.locks[ui] = !!v; },
      unlockAll() {
        if (state.locks.some(Boolean)) pushHistory();
        state.locks = Array(units.length).fill(false);
      },
      isLocked: (ui) => !!state.locks[ui],

      setEdit(ui, value) {
        pushHistory();
        state.edits[ui] = value;
        state.locks[ui] = true; // 編集した unit は固定になる（両作品の現行挙動）
      },
      clearEdit(ui) { delete state.edits[ui]; },
      // 特殊 unit の reroll コールバック用（履歴・固定を伴わない編集の読み書き）
      peekEdit: (ui) => state.edits[ui],
      putEdit(ui, value) { state.edits[ui] = value; },
      deleteEdit(ui) { delete state.edits[ui]; },

      // 複数 unit をまとめて引き直す（履歴は1回だけ積む）。固定中の unit は除く。
      rollUnits(list) {
        const targets = (list || []).filter((ui) => units[ui] && !state.locks[ui]);
        if (targets.length === 0) return false;
        pushHistory();
        const chain = { theme: null };
        targets.forEach((ui) => {
          delete state.edits[ui];
          if (typeof units[ui].reroll === 'function') { units[ui].reroll(api); return; }
          unitSlots(ui).forEach((s) => rollSlot(s, chain));
        });
        return true;
      },

      rollUnit(ui) {
        if (state.locks[ui]) return false;
        const unit = units[ui];
        if (unit && typeof unit.reroll === 'function') { pushHistory(); unit.reroll(api); return true; }
        pushHistory();
        delete state.edits[ui];
        if (units[ui].pick === 'one' && unitSlots(ui).length > 1) {
          // unit 内の枠から1つだけを選んで引き直す（聖買の第2節など）
          const slots = unitSlots(ui);
          rollSlot(slots[Math.floor(rng() * slots.length)], { theme: null });
          return true;
        }
        const chain = { theme: null };
        if (strategyOf() === 'mixed-markov') {
          // 最も近い確定枠（前後どちらでも）のテーマから連鎖させる（黒棺の現行挙動）
          const target = unitSlots(ui)[0];
          for (let d = 1; d < slotCount && !chain.theme; d++) {
            for (const j of [target - d, target + d]) {
              if (j < 0 || j >= slotCount) continue;
              const t = originOfSlot(j);
              if (t) { chain.theme = t; break; }
            }
          }
        }
        unitSlots(ui).forEach((s) => rollSlot(s, chain));
        return true;
      },

      rollAll(opts) {
        const free = units.map((_, ui) => ui).filter((ui) => !state.locks[ui] && unitSlots(ui).length > 0);
        const special = units.map((_, ui) => ui).filter((ui) => !state.locks[ui] && typeof units[ui].reroll === 'function');
        if (free.length === 0 && special.length === 0) return false;
        let chosen = free;
        let chosenSpecial = special;
        if (rollPolicy === 'subset' && !(opts && opts.full)) {
          chosen = free.filter(() => rng() < 0.5);
          chosenSpecial = special.filter(() => rng() < 0.5);
          if (chosen.length === 0 && chosenSpecial.length === 0) {
            const pool = free.concat(special);
            const one = pool[Math.floor(rng() * pool.length)];
            if (special.includes(one)) chosenSpecial = [one]; else chosen = [one];
          }
        }
        pushHistory();
        chosen.forEach((ui) => { delete state.edits[ui]; });
        const slotSet = new Set();
        chosen.forEach((ui) => {
          const slots = unitSlots(ui);
          if (units[ui].pick === 'one' && slots.length > 1) slotSet.add(slots[Math.floor(rng() * slots.length)]);
          else slots.forEach((s) => slotSet.add(s));
        });
        const locked = lockedSlotSet();
        // アンカー方式: mixed-markov かつ固定枠が1つ以上あるとき
        if (strategyOf() === 'mixed-markov' && config.markov !== false && locked.size > 0 && isMixed()) {
          rollWithAnchors(slotSet);
        } else {
          const chain = { theme: null };
          for (let s = 0; s < slotCount; s++) {
            if (locked.has(s)) { chain.theme = originOfSlot(s) || chain.theme; continue; }
            if (slotSet.has(s)) rollSlot(s, chain);
          }
        }
        chosenSpecial.forEach((ui) => units[ui].reroll(api));
        return true;
      },

      reset() {
        pushHistory();
        state.picks = initialPicks(state.packId);
        state.multi = initialMulti(state.packId, state.picks);
        state.locks = Array(units.length).fill(false);
        state.edits = {};
        state.overrides = {};
      },

      undo() {
        const prev = history.pop();
        if (!prev) return false;
        state = JSON.parse(prev);
        return true;
      },

      getLines() {
        const values = slotValues();
        const pack = api.getPack() || { id: state.packId, name: state.packId, meta: {}, slots: [] };
        let lines = config.template(pack, values, { state: api.getState(), candidateKey });
        if (editLevel === 'line') {
          lines = lines.map((line, ui) => (state.edits[ui] !== undefined ? state.edits[ui] : line));
        }
        return lines;
      },

      getCopyText() {
        const lines = api.getLines();
        if (config.formatCopy) return config.formatCopy(lines, api.getPack(), api.getState());
        return lines.map((l) => (Array.isArray(l) ? l.join('\n') : String(l))).join('\n');
      },

      // 共有URL用: 状態を文字列へ符号化／復元（形式 v1）
      encodeShare() {
        const picks = state.picks.map((p, s) => {
          // repeat 枠は index を '+' でつないで表す（例: 1+3+4、由来つきは pack:1+3+4）
          const body = isRepeat(s) ? ((state.multi && state.multi[s]) || [p.index]).join('+') : String(p.index);
          return p.pack === state.packId ? body : p.pack + ':' + body;
        }).join(',');
        const idPart = isMixed() && state.basePackId ? state.packId + '~' + state.basePackId : state.packId;
        return 'v1.' + encodeURIComponent(idPart) + '.' + picks;
      },
      decodeShare(str) {
        const m = /^v1\.([^.]+)\.(.+)$/.exec(str || '');
        if (!m) return false;
        const [packId, basePart] = decodeURIComponent(m[1]).split('~');
        if (!isMixedId(packId) && !packById[packId]) return false;
        const parts = m[2].split(',');
        if (parts.length !== slotCount) return false;
        const multi = {};
        const picks = parts.map((part, s) => {
          const [a, b] = part.split(':');
          const pack = b === undefined ? (isMixedId(packId) ? config.defaultOriginPack : packId) : a;
          const body = b === undefined ? a : b;
          const idxs = body.split('+').map((x) => parseInt(x, 10));
          if (isRepeat(s)) { multi[s] = idxs; return { pack, index: idxs[0] }; }
          if (idxs.length !== 1) return { pack, index: NaN };
          return { pack, index: idxs[0] };
        });
        // 枠ごとにプール長が違うため、厳密チェックは枠位置で行う
        for (let s = 0; s < slotCount; s++) {
          if (!packById[picks[s].pack]) return false;
          const idxs = isRepeat(s) ? (multi[s] || []) : [picks[s].index];
          if (idxs.length === 0 || idxs.some((i) => !(i >= 0 && i < poolOf(picks[s].pack, s).length))) return false;
        }
        pushHistory();
        state.packId = packId;
        state.basePackId = isMixedId(packId) ? (basePart && packById[basePart] ? basePart : (config.defaultOriginPack || null)) : null;
        state.picks = picks;
        state.multi = multi;
        state.locks = Array(units.length).fill(false);
        state.edits = {};
        state.overrides = {};
        return true;
      },

      // パック meta の変数展開: '{subject}' などを現在のパック（混合時は素のパック）の meta / name / id で置換する
      fill(text) {
        const pack = api.getPack();
        if (!pack) return String(text);
        const vars = Object.assign({ name: pack.name, id: pack.id }, pack.meta || {});
        return String(text).replace(/\{(\w+)\}/g, (m2, k) => (vars[k] !== undefined ? String(vars[k]) : m2));
      },
      // 行ごとの声（unit.voice。未指定は 'speaker'）: 群衆の応答など、別の声として出す行の判別用
      unitVoice: (ui) => (units[ui] && units[ui].voice) || 'speaker',
      getVoices: () => units.map((u, ui) => api.unitVoice(ui)),
    };
    return api;
  }

  const ChantEngine = { createChantEngine, version: '0.8.1' };
  if (typeof module !== 'undefined' && module.exports) module.exports = ChantEngine;
  global.ChantEngine = ChantEngine;
})(typeof window !== 'undefined' ? window : globalThis);
