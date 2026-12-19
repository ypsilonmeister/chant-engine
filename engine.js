/**
 * chant-engine v0.2.0
 * 詠唱ジェネレーター共有コア: 状態管理 / 抽選 / 固定・再抽選 / 編集 / Undo / 共有URL。
 * ビルドなし・fetch なし・script タグ読み込み（file:// でも動く）前提。
 * ブラウザでは window.ChantEngine、Node では module.exports として使う。
 * 設計: ENGINE.md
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
    const candidateKey = config.candidateKey || ((c) => (typeof c === 'string' ? c : JSON.stringify(c)));

    const isMixed = () => mixedPackId && state.packId === mixedPackId;
    const strategyOf = () => (isMixed() ? (config.mixedStrategy || 'mixed-markov') : 'single');

    function initialPicks(packId) {
      if (config.initialPicks) return config.initialPicks(packId, packs);
      const origin = isMixedId(packId) ? config.defaultOriginPack : packId;
      return Array.from({ length: slotCount }, () => ({ pack: origin, index: 0 }));
    }
    function isMixedId(id) { return mixedPackId && id === mixedPackId; }

    let state = {
      packId: config.initialPack || packs[0].id,
      basePackId: null, // 混合モード時に文型が参照する素のパック
      picks: null,
      locks: Array(units.length).fill(false),
      edits: {},
      overrides: {}, // 枠単位の生値上書き（プールに無い語も可。固定にはならない）
    };
    state.picks = initialPicks(state.packId);

    const history = [];
    function snapshot() { return JSON.stringify(state); }
    function pushHistory() {
      history.push(snapshot());
      if (history.length > historyLimit) history.shift();
    }

    function poolOf(packId, slot) { return packById[packId].slots[slot]; }
    function slotValue(slot) {
      const pick = state.picks[slot];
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
      const ids = packs.map((p) => p.id).filter((id) => id !== except);
      return ids[Math.floor(rng() * ids.length)];
    }

    function originOfSlot(s) {
      if (state.overrides[s] !== undefined && config.inferOrigin) {
        return config.inferOrigin(s, slotValues()[s], packs) || null;
      }
      return state.picks[s].pack;
    }

    // 1枠分の抽選。chain は mixed-markov 用の { theme } 保持オブジェクト。
    function rollSlot(slot, chain) {
      delete state.overrides[slot];
      const current = state.picks[slot];
      const exclude = avoidReuse ? usedKeys(slot) : null;
      const strat = strategyOf();
      if (strat === 'single') {
        state.picks[slot] = { pack: state.packId, index: pickIndex(state.packId, slot, current, exclude) };
        return;
      }
      if (strat === 'mixed-uniform') {
        const origin = packs[Math.floor(rng() * packs.length)].id;
        state.picks[slot] = { pack: origin, index: pickIndex(origin, slot, current, exclude) };
        return;
      }
      // mixed-markov: 前の枠のパックに stayProb で留まる
      const stayProb = 1 - (config.chaos == null ? 35 : config.chaos) / 100;
      let origin;
      if (config.markov === false || !chain || !chain.theme) {
        origin = packs[Math.floor(rng() * packs.length)].id;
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
        state.picks = values.map((v, s) => {
          let origin = (origins && origins[s]) || null;
          if (!origin && isMixedId(packId) && config.inferOrigin) origin = config.inferOrigin(s, v, packs);
          if (!origin || !packById[origin]) origin = isMixedId(packId) ? (config.defaultOriginPack || packs[0].id) : packId;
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
        const picks = state.picks.map((p) => (p.pack === state.packId ? String(p.index) : p.pack + ':' + p.index)).join(',');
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
        const picks = parts.map((part) => {
          const [a, b] = part.split(':');
          if (b === undefined) return { pack: isMixedId(packId) ? config.defaultOriginPack : packId, index: parseInt(a, 10) };
          return { pack: a, index: parseInt(b, 10) };
        });
        if (picks.some((p) => !packById[p.pack] || !(p.index >= 0 && p.index < poolOf(p.pack, 0).length))) {
          // 枠ごとにプール長が違うため、厳密チェックは枠位置で行う
          for (let s = 0; s < slotCount; s++) {
            if (!packById[picks[s].pack] || !(picks[s].index >= 0 && picks[s].index < poolOf(picks[s].pack, s).length)) return false;
          }
        }
        pushHistory();
        state.packId = packId;
        state.basePackId = isMixedId(packId) ? (basePart && packById[basePart] ? basePart : (config.defaultOriginPack || null)) : null;
        state.picks = picks;
        state.locks = Array(units.length).fill(false);
        state.edits = {};
        state.overrides = {};
        return true;
      },
    };
    return api;
  }

  const ChantEngine = { createChantEngine, version: '0.4.0' };
  if (typeof module !== 'undefined' && module.exports) module.exports = ChantEngine;
  global.ChantEngine = ChantEngine;
})(typeof window !== 'undefined' ? window : globalThis);
