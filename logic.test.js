/*
 * logic.test.js — smoke tests for logic.js (and the narratives.js mapping
 * it depends on). No test framework: run with plain Node.
 *
 *   node logic.test.js
 *
 * Exits non-zero on the first failed assertion.
 */
"use strict";

const assert = require("node:assert");
const logic = require("./logic.js");
const narratives = require("./narratives.js");

const F24 = logic.F24;
const F7D = logic.F7D;

function tok(id, mcap, c24, c7) {
  return {
    id: id,
    symbol: id.slice(0, 4).toUpperCase(),
    name: id,
    image: "",
    current_price: 1,
    market_cap: mcap,
    total_volume: 0,
    [F24]: c24,
    [F7D]: c7,
  };
}

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("ok - " + name);
}

/* ---- classification (narratives.js) ---- */

check("SOL is the reference asset, not a narrative member", () => {
  assert.strictEqual(narratives.narrativeFor("solana"), "reference");
  assert.strictEqual(narratives.isReference("solana"), true);
});

check("other-chain native tokens are deliberately in Other", () => {
  assert.strictEqual(narratives.narrativeFor("injective-protocol"), "other");
  assert.strictEqual(narratives.narrativeFor("starknet"), "other");
  assert.strictEqual(narratives.narrativeFor("rif-token"), "other");
  assert.ok(narratives.MOVED_TO_OTHER["injective-protocol"], "move is documented");
});

check("stablecoins are cash; a Solana DEX token is DeFi", () => {
  assert.strictEqual(narratives.narrativeFor("tether"), "cash");
  assert.strictEqual(narratives.narrativeFor("jupiter-exchange-solana"), "defi");
});

/* ---- weighted average ---- */

check("weightedAvg is market-cap weighted, not a plain mean", () => {
  const rows = [tok("a", 300, 10, 0), tok("b", 100, -10, 0)];
  assert.strictEqual(logic.weightedAvg(rows, F24), 5); // (300*10 + 100*-10) / 400
});

/* ---- aggregation: cash + SOL held out of "active" ---- */

const SOL = tok("solana", 600, -10, -14);
const USDT = tok("tether", 300, 0, 0);
const JUP = tok("jupiter-exchange-solana", 60, 5, 7); // DeFi, signal 5 - 1 = 4
const BONK = tok("bonk", 40, -20, -7); // Memecoins, signal -20 + 1 = -19
const INJ = tok("injective-protocol", 10, 30, 30); // Other by design
const board = logic.aggregateNarratives([SOL, USDT, JUP, BONK, INJ]);

check("active cap = total - cash - SOL(reference)", () => {
  assert.strictEqual(board.totalMarketCap, 1010);
  assert.strictEqual(board.cash.totalMarketCap, 300);
  assert.strictEqual(board.reference.totalMarketCap, 600);
  assert.strictEqual(board.activeMarketCap, 110);
});

check("SOL appears in no narrative; shares are of active cap", () => {
  const infra = board.narratives.find((n) => n.id === "infrastructure");
  assert.strictEqual(infra.tokenCount, 0);
  const defi = board.narratives.find((n) => n.id === "defi");
  assert.ok(Math.abs(defi.sharePct - (60 / 110) * 100) < 1e-9);
});

check("rotation signal = 24h - (7d / 7)", () => {
  const defi = board.narratives.find((n) => n.id === "defi");
  assert.strictEqual(defi.signal, 4);
  const meme = board.narratives.find((n) => n.id === "memecoins");
  assert.strictEqual(meme.signal, -19);
});

/* ---- risk gauge ---- */

check("gauge blends breadth and capital breadth; Other is excluded", () => {
  const g = logic.riskGauge(board.narratives);
  // Named with signal: DeFi (+), Memecoins (-) -> breadth 50.
  // (Injective's +30 signal lives in "Other" and must not count.)
  assert.strictEqual(g.narrativeCount, 2);
  assert.strictEqual(g.positiveCount, 1);
  // Capital breadth: only DeFi is green -> 60 / (60+40) = 60% of named cap.
  assert.strictEqual(g.score, Math.round(0.5 * 50 + 0.5 * 60));
  assert.strictEqual(g.label, "Leaning Risk-On");
});

check("gauge labels hit the Risk-Off band at 0", () => {
  const down = logic.aggregateNarratives([SOL, tok("bonk", 40, -5, -7), tok("jupiter-exchange-solana", 60, -2, -7)]);
  const g = logic.riskGauge(down.narratives);
  assert.strictEqual(g.score, 0);
  assert.strictEqual(g.label, "Risk-Off");
});

/* ---- relative strength vs SOL ---- */

check("vsSol = narrative 24h minus SOL 24h (percentage points)", () => {
  const defi = board.narratives.find((n) => n.id === "defi");
  const meme = board.narratives.find((n) => n.id === "memecoins");
  assert.strictEqual(logic.vsSol(defi, SOL), 15);
  assert.strictEqual(logic.vsSol(meme, SOL), -10);
  assert.strictEqual(logic.vsSol(defi, null), null);
});

check("commentary names the vs-SOL leader and laggard", () => {
  const g = logic.riskGauge(board.narratives);
  const lines = logic.generateCommentary(board, [SOL, USDT, JUP, BONK, INJ], SOL, g);
  const rel = lines.find((l) => l.includes("Against the SOL benchmark"));
  assert.ok(rel, "a relative-strength line exists");
  assert.ok(rel.includes("DeFi"), "DeFi named as relative-strength leader");
  assert.ok(rel.includes("Memecoins"), "Memecoins named as laggard");
});

/* ---- movers exclude cash ---- */

check("topMovers never surfaces a stablecoin", () => {
  const wild = tok("tether", 300, 99, 99);
  const m = logic.topMovers([SOL, wild, JUP, BONK], 1);
  assert.strictEqual(m.gainers[0].id, "jupiter-exchange-solana");
  assert.strictEqual(m.losers[0].id, "bonk");
});

/* ---- momentum series ---- */

check("momentumSeries indexes each narrative to 100 at the start", () => {
  const prices = {
    "jupiter-exchange-solana": [[0, 10], [1, 11], [2, 12]],
    bonk: [[0, 20], [1, 18], [2, 22]],
  };
  const out = logic.momentumSeries(prices, [JUP, BONK], ["defi", "memecoins"]);
  const near = (arr, expected) =>
    arr.length === expected.length && arr.every((v, i) => Math.abs(v - expected[i]) < 1e-9);
  assert.ok(near(out.series.defi, [100, 110, 120]));
  assert.ok(near(out.series.memecoins, [100, 90, 110]));
});

/* ---- trending filter + category watchlist ---- */

check("filterTrending keeps only tokens in the tracked set", () => {
  const trending = [{ item: { id: "bonk" } }, { item: { id: "bitcoin" } }];
  const hits = logic.filterTrending(trending, [BONK]);
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0].item.id, "bonk");
});

check("pickCategories maps the watchlist and drops missing categories", () => {
  const rows = logic.pickCategories([
    { id: "depin", market_cap: 5, market_cap_change_24h: 2, volume_24h: 1 },
  ]);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].narrative, "depin");
});

/* ---- formatting ---- */

check("formatters", () => {
  assert.strictEqual(logic.fmtPct(1.5), "+1.50%");
  assert.strictEqual(logic.fmtPct(-2), "-2.00%");
  assert.strictEqual(logic.fmtPct(null), "—");
  assert.strictEqual(logic.fmtUsd(2.5e9), "$2.50B");
  assert.strictEqual(logic.fmtUsd(1234567), "$1.2M");
});

console.log("\n" + passed + " test groups passed.");
