/*
 * app.js — data fetching and rendering for Solana Narrative Radar.
 *
 * Data sources (see README "How CoinGecko API is used"):
 *   CoinGecko  GET /coins/markets?category=solana-ecosystem (pages 1–3 at
 *              per_page=100, deduplicated by id and capped at the top 250)
 *   CoinGecko  GET /coins/categories        (official category cross-check)
 *   CoinGecko  GET /search/trending         (trending, filtered to the ecosystem set)
 *   CoinGecko  GET /coins/{id}/market_chart (7d daily history for the momentum chart)
 *   GeckoTerminal (by CoinGecko, no key) GET /networks/solana/trending_pools
 *   Solana JSON-RPC (public, no key) POST https://api.mainnet-beta.solana.com
 *     getEpochInfo / getRecentPerformanceSamples / getVoteAccounts — live
 *     on-chain network stats for the "Solana network — live on-chain" panel.
 *
 * Key handling: read from window.SNR_CONFIG (config.js, gitignored).
 * Pro/Analyst keys -> https://pro-api.coingecko.com/api/v3 + x-cg-pro-api-key
 * Demo keys       -> https://api.coingecko.com/api/v3      + x-cg-demo-api-key
 *
 * No key configured -> DEMO MODE: the app loads demo-data.json, a recorded
 * snapshot of real API responses (see FIX notes in README "Setup"), badges
 * the page as a recorded snapshot, and still reads the Solana RPC live.
 */
(function () {
  "use strict";

  var logic = window.SNR_LOGIC;
  var narrativesApi = window.SNR_NARRATIVES;
  // The tracked universe is EXACTLY the top 250 — the size of the curated
  // mapping in narratives.js. Using rows beyond 250 would silently dump
  // unmapped tokens into "Other" and make the page contradict the README.
  // Pages are fetched at a consistent per_page=100 (mixing per_page values
  // across pages breaks CoinGecko's pagination offsets and duplicates
  // ranks), then deduplicated by id and capped at 250 (see capUniverse).
  var UNIVERSE = 250;
  var PAGE_PLAN = [
    { perPage: 100, page: 1 },
    { perPage: 100, page: 2 },
    { perPage: 100, page: 3 },
  ];
  var MOVERS_COUNT = 8;
  var CHART_NARRATIVES = 5; // top narratives (by active market cap) in the momentum chart
  var CHART_CONSTITUENTS = 5; // top tokens per narrative fetched for history

  var state = {
    range: "24h", // "24h" | "7d"
    tokens: [],
    board: null,
    sol: null,
    gauge: null,
    momentum: null,
    demo: null, // { capturedAt } when running on the recorded snapshot
  };

  var els = {};
  [
    "setup-notice", "error-banner", "error-text", "retry-btn", "loading", "live-badge",
    "sol-skeleton", "sol-content", "sol-price", "sol-delta", "sol-panel", "eco-stats",
    "gauge-skeleton", "gauge-content", "gauge-svg", "gauge-arc", "gauge-needle", "gauge-score",
    "gauge-label", "gauge-rationale",
    "net-skeleton", "net-content", "net-slot", "net-epoch", "net-epoch-note",
    "net-epoch-bar", "net-epoch-fill", "net-tps", "net-tps-trend",
    "net-validators-stat", "net-validators", "net-stake-note", "net-status",
    "net-unavailable",
    "trending-section", "trending-strip",
    "commentary-skeleton", "commentary-list",
    "board-skeleton", "board-content", "board-body", "board-caption", "col-24h", "col-7d",
    "range-24h", "range-7d",
    "chart-skeleton", "chart-content", "chart-wrap", "chart-legend", "chart-note",
    "cat-skeleton", "cat-content", "cat-body",
    "gt-section", "gt-list", "gt-total",
    "movers-skeleton", "movers-content", "movers-sub", "gainers-list", "losers-list",
    "cash-skeleton", "cash-content", "cash-summary", "cash-list",
    "updated-at", "refresh-btn",
  ].forEach(function (id) {
    els[id] = document.getElementById(id);
  });

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------------- API plumbing ---------------- */

  function apiConfig() {
    var cfg = window.SNR_CONFIG || {};
    var key = (cfg.COINGECKO_API_KEY || "").trim();
    if (!key || key.indexOf("your-key-here") !== -1) return null;
    var plan = (cfg.COINGECKO_API_PLAN || "pro").toLowerCase();
    if (plan === "demo") {
      return { base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key", key: key };
    }
    return { base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key", key: key };
  }

  function cgFetch(api, path) {
    var headers = { accept: "application/json" };
    headers[api.header] = api.key;
    return fetch(api.base + path, { headers: headers }).then(function (res) {
      if (!res.ok) throw new Error("CoinGecko API returned HTTP " + res.status);
      return res.json();
    });
  }

  function showError(message) {
    els["error-text"].textContent = message;
    els["error-banner"].hidden = false;
  }

  function setSkeletons(visible) {
    [
      "sol-skeleton", "gauge-skeleton", "commentary-skeleton", "board-skeleton",
      "chart-skeleton", "cat-skeleton", "movers-skeleton", "cash-skeleton",
    ].forEach(function (id) {
      els[id].hidden = !visible;
    });
    if (visible) {
      [
        "sol-content", "gauge-content", "commentary-list", "board-content",
        "chart-content", "cat-content", "movers-content", "cash-content",
      ].forEach(function (id) {
        els[id].hidden = true;
      });
      els["chart-note"].hidden = true;
    }
  }

  /* ---------------- shared bits ---------------- */

  function heatClass(v) {
    if (v === null || v === undefined) return "heat-na";
    if (v >= 10) return "heat-pos-4";
    if (v >= 6) return "heat-pos-3";
    if (v >= 1) return "heat-pos-2";
    if (v > 0) return "heat-pos-1";
    if (v <= -10) return "heat-neg-4";
    if (v <= -6) return "heat-neg-3";
    if (v <= -1) return "heat-neg-2";
    if (v < 0) return "heat-neg-1";
    return "heat-flat";
  }

  function dirClass(v) {
    return v === null || v === undefined ? "" : v >= 0 ? "pos" : "neg";
  }

  function narrativeName(id) {
    var all = narrativesApi.NARRATIVES.concat([
      narrativesApi.CASH_BUCKET,
      narrativesApi.REFERENCE_BUCKET,
    ]);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i].name;
    return id;
  }

  function sparklineSvg(series, color) {
    if (!series || series.length < 2) return '<span class="heat-na">—</span>';
    var w = 104;
    var h = 30;
    var min = Math.min.apply(null, series);
    var max = Math.max.apply(null, series);
    var span = max - min || 1;
    var pts = series.map(function (v, i) {
      var x = (i / (series.length - 1)) * w;
      var y = h - 3 - ((v - min) / span) * (h - 6);
      return x.toFixed(1) + "," + y.toFixed(1);
    });
    var rising = series[series.length - 1] >= series[0];
    var stroke = color || (rising ? "#14f195" : "#ff6b81");
    return (
      '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h +
      '" aria-hidden="true" focusable="false"><polyline fill="none" stroke="' + stroke +
      '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="' +
      pts.join(" ") + '"/></svg>'
    );
  }

  /* ---------------- chain pulse + gauge ---------------- */

  function renderSol(sol, tokens, board) {
    els["sol-price"].textContent = logic.fmtUsd(sol.current_price);
    var d24 = sol[logic.F24];
    els["sol-delta"].textContent = logic.fmtPct(d24) + " (24h)";
    els["sol-delta"].className = "delta num " + dirClass(d24);

    var totalVol = tokens.reduce(function (s, t) { return s + (t.total_volume || 0); }, 0);
    var solShare = board.totalMarketCap > 0 ? (sol.market_cap / board.totalMarketCap) * 100 : 0;
    var stats = [
      { label: "SOL market cap", value: logic.fmtUsd(sol.market_cap) },
      { label: "SOL 24h volume", value: logic.fmtUsd(sol.total_volume) },
      { label: "SOL 7d", value: logic.fmtPct(sol[logic.F7D]), cls: dirClass(sol[logic.F7D]) },
      { label: "SOL share of tracked set", value: solShare.toFixed(1) + "%" },
      { label: "Ecosystem market cap (top " + tokens.length + ")", value: logic.fmtUsd(board.totalMarketCap) },
      { label: "Active market cap (excl. cash & SOL)", value: logic.fmtUsd(board.activeMarketCap) },
      { label: "Ecosystem 24h volume", value: logic.fmtUsd(totalVol) },
      { label: "Tokens tracked", value: String(tokens.length) },
    ];
    els["sol-panel"].innerHTML = stats.map(function (s) {
      return (
        '<div class="stat"><span class="stat-label">' + esc(s.label) + '</span>' +
        '<span class="stat-value num ' + (s.cls || "") + '">' + esc(s.value) + "</span></div>"
      );
    }).join("");
    els["eco-stats"].textContent =
      "Of the tracked set, " + logic.fmtUsd(board.cash.totalMarketCap) +
      " (" + board.cash.sharePct.toFixed(0) + "%) is cash-like assets excluded from the rotation board, and SOL itself (" +
      logic.fmtUsd(board.reference.totalMarketCap) +
      ") is held out as the reference benchmark — the narratives compete over the remaining " +
      logic.fmtUsd(board.activeMarketCap) + " of active capital.";
    els["sol-skeleton"].hidden = true;
    els["sol-content"].hidden = false;
  }

  function gaugeColor(score) {
    if (score === null) return "#98a1b8";
    if (score >= 65) return "#14f195";
    if (score >= 52) return "#7ee787";
    if (score >= 42) return "#ffd166";
    if (score >= 28) return "#ff9f6e";
    return "#ff6b81";
  }

  function renderGauge(gauge) {
    if (!gauge || gauge.score === null) {
      els["gauge-rationale"].textContent = "Not enough signal data to read the gauge right now.";
      els["gauge-skeleton"].hidden = true;
      els["gauge-content"].hidden = false;
      return;
    }
    var ARC_LEN = 329.9; // length of the r=105 semicircle path
    var arc = els["gauge-arc"];
    arc.style.strokeDasharray = ARC_LEN;
    arc.style.strokeDashoffset = ARC_LEN * (1 - gauge.score / 100);
    arc.setAttribute("stroke", gaugeColor(gauge.score));
    var angle = -90 + (gauge.score / 100) * 180;
    els["gauge-needle"].setAttribute("transform", "rotate(" + angle + " 130 135)");
    els["gauge-score"].textContent = gauge.score + "/100";
    els["gauge-label"].textContent = gauge.label;
    els["gauge-label"].style.color = gaugeColor(gauge.score);
    els["gauge-rationale"].textContent =
      gauge.positiveCount + " of " + gauge.narrativeCount + " narratives accelerating · " +
      gauge.capitalBreadthPct.toFixed(0) + "% of active capital in green narratives today.";
    els["gauge-svg"] && els["gauge-svg"].setAttribute(
      "aria-label",
      "Risk gauge: " + gauge.score + " out of 100, " + gauge.label
    );
    els["gauge-skeleton"].hidden = true;
    els["gauge-content"].hidden = false;
  }

  /* ---------------- trending ---------------- */

  function renderTrending(trending) {
    var hits = logic.filterTrending(trending && trending.coins, state.tokens);
    if (!hits.length) {
      els["trending-section"].hidden = true;
      return;
    }
    els["trending-strip"].innerHTML = hits.map(function (h) {
      var m = h.market;
      var change = m ? m[logic.F24] : null;
      return (
        '<div class="trend-chip">' +
        '<img src="' + esc(h.item.small || h.item.thumb || "") + '" alt="" width="22" height="22" loading="lazy">' +
        '<span><span class="t-name">' + esc(h.item.name) + '</span> ' +
        '<span class="t-sym">' + esc((h.item.symbol || "").toUpperCase()) + "</span><br>" +
        '<span class="trend-rank">Trending #' + (h.item.score + 1) + " globally</span></span>" +
        (change !== null && change !== undefined
          ? '<span class="num ' + dirClass(change) + '">' + logic.fmtPct(change) + "</span>"
          : "") +
        "</div>"
      );
    }).join("");
    els["trending-section"].hidden = false;
  }

  /* ---------------- board ---------------- */

  function signalChip(a) {
    if (a.signal === null) return '<span class="chip flat">—</span>';
    if (a.signal > 0.25) return '<span class="chip hot">▲ heating · ' + logic.fmtPct(a.signal) + "</span>";
    if (a.signal < -0.25) return '<span class="chip cold">▼ cooling · ' + logic.fmtPct(a.signal) + "</span>";
    return '<span class="chip flat">● steady · ' + logic.fmtPct(a.signal) + "</span>";
  }

  function renderBoard() {
    var rows = state.board.narratives.slice().sort(function (a, b) {
      var av = state.range === "7d" ? a.change7d : a.change24h;
      var bv = state.range === "7d" ? b.change7d : b.change24h;
      if (av === null && bv === null) return b.totalMarketCap - a.totalMarketCap;
      if (av === null) return 1;
      if (bv === null) return -1;
      return bv - av;
    });
    els["col-24h"].classList.toggle("primary", state.range === "24h");
    els["col-7d"].classList.toggle("primary", state.range === "7d");
    els["board-caption"].textContent =
      "Per-narrative performance across the top 250 Solana-ecosystem tokens, market-cap weighted, sorted by " +
      (state.range === "7d" ? "7-day" : "24-hour") +
      " change. Shares are of the “active” market cap (cash-like assets and SOL itself excluded — SOL is the reference benchmark, not a contestant). “vs SOL” is relative strength: the narrative's 24h change minus SOL's 24h change, in percentage points. Rotation signal = 24h move minus the average daily pace of the last 7 days: positive means capital is rotating in, negative means it is rotating out.";
    els["board-body"].innerHTML = rows.map(function (a) {
      var primary24 = state.range === "24h";
      var rel = logic.vsSol(a, state.sol);
      return (
        "<tr>" +
        '<th scope="row"><span class="dot" style="background:' + esc(a.color || "#8a93a8") + '"></span>' +
        esc(a.name) + '<span class="blurb">' + esc(a.blurb) + "</span></th>" +
        "<td>" + a.tokenCount + "</td>" +
        "<td>" + logic.fmtUsd(a.totalMarketCap) + "</td>" +
        "<td>" + a.sharePct.toFixed(1) + "%</td>" +
        '<td class="' + heatClass(a.change24h) + (primary24 ? " primary" : "") + '">' + logic.fmtPct(a.change24h) + "</td>" +
        '<td class="' + heatClass(a.change7d) + (!primary24 ? " primary" : "") + '">' + logic.fmtPct(a.change7d) + "</td>" +
        '<td class="' + heatClass(rel) + '">' + logic.fmtPct(rel) + "</td>" +
        '<td class="spark-cell">' + sparklineSvg(a.sparkline, a.color) + "</td>" +
        "<td>" + signalChip(a) + "</td>" +
        "<td>" + (a.topToken ? esc(a.topToken.name) : "—") + "</td>" +
        "</tr>"
      );
    }).join("");
    els["board-skeleton"].hidden = true;
    els["board-content"].hidden = false;
  }

  /* ---------------- commentary ---------------- */

  function renderCommentary() {
    els["commentary-list"].innerHTML = logic
      .generateCommentary(state.board, state.tokens, state.sol, state.gauge)
      .map(function (line) { return "<li>" + esc(line) + "</li>"; })
      .join("");
    els["commentary-skeleton"].hidden = true;
    els["commentary-list"].hidden = false;
  }

  /* ---------------- momentum chart ---------------- */

  function renderChart(momentum) {
    var series = momentum.series;
    var ids = Object.keys(series);
    if (!ids.length) {
      els["chart-skeleton"].hidden = true;
      els["chart-note"].textContent = "Price history for the momentum chart could not be loaded this time — the rest of the board is unaffected.";
      els["chart-note"].hidden = false;
      return;
    }
    var W = 720, H = 250, PL = 38, PR = 12, PT = 14, PB = 26;
    var all = [];
    ids.forEach(function (id) { all = all.concat(series[id].filter(function (v) { return v !== null; })); });
    var min = Math.min.apply(null, all);
    var max = Math.max.apply(null, all);
    var pad = (max - min) * 0.12 || 1;
    min -= pad; max += pad;
    var len = Math.max.apply(null, ids.map(function (id) { return series[id].length; }));
    function X(i) { return PL + (i / (len - 1)) * (W - PL - PR); }
    function Y(v) { return PT + (1 - (v - min) / (max - min)) * (H - PT - PB); }

    var svg = "";
    // gridlines + y labels (min / 100 / max)
    [min, 100, max].forEach(function (v) {
      if (v < min || v > max) return;
      var y = Y(v);
      svg += '<line x1="' + PL + '" y1="' + y + '" x2="' + (W - PR) + '" y2="' + y +
        '" stroke="rgba(255,255,255,' + (v === 100 ? "0.22" : "0.07") + ')" stroke-dasharray="' + (v === 100 ? "0" : "3 4") + '"/>' +
        '<text x="' + (PL - 6) + '" y="' + (y + 3) + '" fill="#98a1b8" font-size="10" text-anchor="end">' + v.toFixed(0) + "</text>";
    });
    // x labels (dates)
    var ts = momentum.timestamps || [];
    if (ts.length === len) {
      [0, Math.floor((len - 1) / 2), len - 1].forEach(function (i) {
        var d = new Date(ts[i]);
        var label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        svg += '<text x="' + X(i) + '" y="' + (H - 6) + '" fill="#98a1b8" font-size="10" text-anchor="middle">' + label + "</text>";
      });
    }
    ids.forEach(function (id) {
      var def = narrativesApi.NARRATIVES.filter(function (n) { return n.id === id; })[0];
      var color = def ? def.color : "#8a93a8";
      var vals = series[id];
      // align shorter series to the right edge
      var pts = vals.map(function (v, i) {
        var xi = X(len - vals.length + i);
        return v === null ? null : xi.toFixed(1) + "," + Y(v).toFixed(1);
      }).filter(Boolean);
      svg += '<polyline fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="' + pts.join(" ") + '"/>';
      var last = vals[vals.length - 1];
      if (last !== null && last !== undefined) {
        svg += '<circle cx="' + X(len - 1) + '" cy="' + Y(last) + '" r="3.2" fill="' + color + '"/>';
      }
    });

    els["chart-wrap"].innerHTML =
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Line chart of 7-day indexed momentum for the top narratives">' + svg + "</svg>";
    els["chart-legend"].innerHTML = ids.map(function (id) {
      var def = narrativesApi.NARRATIVES.filter(function (n) { return n.id === id; })[0];
      var vals = series[id];
      var last = vals[vals.length - 1];
      var change = last !== null && last !== undefined ? last - 100 : null;
      return (
        '<span class="lg"><span class="dot" style="background:' + (def ? def.color : "#888") + '"></span>' +
        esc(def ? def.name : id) +
        (change !== null ? ' <span class="num ' + dirClass(change) + '">' + (change > 0 ? "+" : "") + change.toFixed(1) + "%</span>" : "") +
        "</span>"
      );
    }).join("");
    els["chart-skeleton"].hidden = true;
    els["chart-content"].hidden = false;
  }

  // Which narratives/constituents feed the momentum chart: the top
  // narratives by active market cap (skipping the residual "Other") and
  // each one's CHART_CONSTITUENTS largest tokens. Shared by the live
  // loader and the demo-snapshot path so both chart the same basis.
  function momentumTargets() {
    var targets = state.board.narratives
      .filter(function (a) { return a.id !== "other" && a.tokenCount > 0; })
      .slice(0, CHART_NARRATIVES);
    var wanted = {};
    var narrativeIds = [];
    targets.forEach(function (a) {
      narrativeIds.push(a.id);
      state.tokens
        .filter(function (t) { return narrativesApi.narrativeFor(t.id) === a.id; })
        .sort(function (x, y) { return (y.market_cap || 0) - (x.market_cap || 0); })
        .slice(0, CHART_CONSTITUENTS)
        .forEach(function (t) { wanted[t.id] = true; });
    });
    return { narrativeIds: narrativeIds, tokenIds: Object.keys(wanted) };
  }

  function loadMomentum(api) {
    var targets = momentumTargets();
    var narrativeIds = targets.narrativeIds;
    var ids = targets.tokenIds;
    var pricesById = {};
    var chain = Promise.resolve();
    ids.forEach(function (id) {
      chain = chain.then(function () {
        return cgFetch(api, "/coins/" + encodeURIComponent(id) + "/market_chart?vs_currency=usd&days=7&interval=daily")
          .then(function (data) {
            if (data && data.prices) pricesById[id] = data.prices;
          })
          .catch(function () { /* history is an enhancement — skip failures */ });
      });
    });
    return chain.then(function () {
      state.momentum = logic.momentumSeries(pricesById, state.tokens, narrativeIds);
      renderChart(state.momentum);
    });
  }

  /* ---------------- categories cross-check ---------------- */

  function renderCategories(categories) {
    var rows = logic.pickCategories(categories);
    if (!rows.length) {
      els["cat-skeleton"].hidden = true;
      return;
    }
    var boardById = {};
    state.board.narratives.forEach(function (a) { boardById[a.id] = a; });
    els["cat-body"].innerHTML = rows.map(function (r) {
      var board = boardById[r.narrative];
      var boardVal = board ? board.change24h : null;
      return (
        "<tr>" +
        '<th scope="row">' + esc(r.label) +
        '<span class="blurb">Category cap ' + logic.fmtUsd(r.marketCap) + "</span></th>" +
        '<td class="' + heatClass(r.change24h) + '">' + logic.fmtPct(r.change24h) + "</td>" +
        '<td class="' + heatClass(boardVal) + '">' + logic.fmtPct(boardVal) +
        '<span class="blurb">board: ' + esc(board ? board.name : "—") + "</span></td>" +
        "</tr>"
      );
    }).join("");
    els["cat-skeleton"].hidden = true;
    els["cat-content"].hidden = false;
  }

  /* ---------------- GeckoTerminal on-chain pulse ---------------- */

  function renderGtPools(data) {
    var pools = (data && data.data) || [];
    if (!pools.length) return;
    var top = pools.slice(0, 6);
    var totalVol = pools.reduce(function (s, p) {
      return s + (parseFloat(p.attributes.volume_usd && p.attributes.volume_usd.h24) || 0);
    }, 0);
    els["gt-list"].innerHTML = top.map(function (p) {
      var a = p.attributes;
      var vol = parseFloat(a.volume_usd && a.volume_usd.h24) || 0;
      var chg = parseFloat(a.price_change_percentage && a.price_change_percentage.h24);
      var tx = a.transactions && a.transactions.h24;
      return (
        "<li>" +
        '<span class="pool-name">' + esc(a.name) + "</span>" +
        '<span class="pool-meta">Vol 24h ' + logic.fmtUsd(vol) +
        (tx ? "<br>" + (tx.buys + tx.sells) + " txns" : "") +
        "</span>" +
        (isFinite(chg) ? '<span class="num ' + dirClass(chg) + '">' + logic.fmtPct(chg) + "</span>" : "") +
        "</li>"
      );
    }).join("");
    els["gt-total"].textContent =
      "Combined 24h volume across the top " + pools.length + " trending pools: " + logic.fmtUsd(totalVol) + ".";
    els["gt-section"].hidden = false;
  }

  function loadGtPools() {
    fetch("https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1", {
      headers: { accept: "application/json" },
    })
      .then(function (res) {
        if (!res.ok) throw new Error("GT HTTP " + res.status);
        return res.json();
      })
      .then(renderGtPools)
      .catch(function () {
        /* On-chain pulse is an enhancement: if GeckoTerminal is unreachable
           the section simply stays hidden. */
      });
  }

  /* ---------------- Solana network live (public JSON-RPC) ---------------- */

  var SOLANA_RPC = "https://api.mainnet-beta.solana.com";
  var rpcSeq = 0;

  function rpcCall(method, params, timeoutMs) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl
      ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 8000)
      : null;
    function done() { if (timer) clearTimeout(timer); }
    return fetch(SOLANA_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcSeq,
        method: method,
        params: params || [],
      }),
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then(function (res) {
        if (!res.ok) throw new Error("Solana RPC HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        done();
        if (!data || data.error || data.result === undefined) {
          throw new Error("Solana RPC returned an error");
        }
        return data.result;
      })
      .catch(function (err) {
        done();
        throw err;
      });
  }

  function tpsFromSamples(samples) {
    // Samples arrive newest-first; each covers samplePeriodSecs seconds.
    var per = (samples || [])
      .map(function (s) {
        return s.samplePeriodSecs > 0 ? s.numTransactions / s.samplePeriodSecs : null;
      })
      .filter(function (v) { return v !== null; });
    if (!per.length) return null;
    var head = per.slice(0, 3); // average the most recent ~3 minutes
    var current = head.reduce(function (a, b) { return a + b; }, 0) / head.length;
    return { current: current, trend: per.slice(0, 12).reverse() }; // oldest -> newest
  }

  function renderNetwork(epochInfo, samples, voteAccounts) {
    els["net-slot"].textContent = epochInfo.absoluteSlot.toLocaleString("en-US");
    els["net-epoch"].textContent = String(epochInfo.epoch);
    var progress =
      epochInfo.slotsInEpoch > 0
        ? (epochInfo.slotIndex / epochInfo.slotsInEpoch) * 100
        : 0;
    els["net-epoch-note"].textContent =
      "Slot " + epochInfo.slotIndex.toLocaleString("en-US") + " of " +
      epochInfo.slotsInEpoch.toLocaleString("en-US") + " · " +
      progress.toFixed(1) + "% through the epoch";
    els["net-epoch-fill"].style.width = progress.toFixed(1) + "%";
    els["net-epoch-bar"].setAttribute("aria-valuenow", progress.toFixed(0));

    var tps = tpsFromSamples(samples);
    if (tps) {
      els["net-tps"].textContent = Math.round(tps.current).toLocaleString("en-US");
      els["net-tps-trend"].innerHTML = sparklineSvg(tps.trend, "#14f195");
    }

    if (voteAccounts) {
      var current = voteAccounts.current || [];
      var totalStake = current.reduce(function (s, v) {
        return s + (v.activatedStake || 0);
      }, 0);
      els["net-validators"].textContent = current.length.toLocaleString("en-US");
      els["net-stake-note"].textContent =
        (totalStake / 1e9).toLocaleString("en-US", { maximumFractionDigits: 0 }) +
        " SOL staked across current validators" +
        (voteAccounts.delinquent && voteAccounts.delinquent.length
          ? " · " + voteAccounts.delinquent.length + " delinquent"
          : "");
      els["net-validators-stat"].hidden = false;
    }

    els["net-status"].textContent =
      "Source: Solana mainnet-beta JSON-RPC · updated " +
      new Date().toLocaleTimeString();
    els["net-skeleton"].hidden = true;
    els["net-unavailable"].hidden = true;
    els["net-content"].hidden = false;
  }

  function loadNetwork() {
    // Independent of the CoinGecko flow: the public RPC needs no key, and a
    // failure here must never break the market board.
    var epochP = rpcCall("getEpochInfo");
    var samplesP = rpcCall("getRecentPerformanceSamples", [60]);
    // Vote accounts can be a heavy response on the public RPC — race it
    // against a short timeout and simply omit the validator stats if slow.
    var votesP = rpcCall("getVoteAccounts", [], 5000).catch(function () {
      return null;
    });
    Promise.all([epochP, samplesP, votesP])
      .then(function (r) {
        renderNetwork(r[0], r[1], r[2]);
      })
      .catch(function () {
        els["net-skeleton"].hidden = true;
        els["net-content"].hidden = true;
        els["net-unavailable"].hidden = false;
      });
  }

  /* ---------------- movers + cash ---------------- */

  function moverItem(t) {
    var field = state.range === "7d" ? logic.F7D : logic.F24;
    var v = t[field];
    return (
      '<li><img src="' + esc(t.image) + '" alt="" width="20" height="20" loading="lazy">' +
      '<span class="mover-name">' + esc(t.name) +
      ' <span class="mover-sym">' + esc(t.symbol.toUpperCase()) + "</span>" +
      '<span class="mover-narr">' + esc(narrativeName(narrativesApi.narrativeFor(t.id))) + "</span></span>" +
      '<span class="mover-price num">' + logic.fmtUsd(t.current_price) + "</span>" +
      '<span class="num ' + dirClass(v) + '">' + logic.fmtPct(v) + "</span></li>"
    );
  }

  function renderMovers() {
    var field = state.range === "7d" ? logic.F7D : logic.F24;
    var movers = logic.topMovers(state.tokens, MOVERS_COUNT, field);
    els["gainers-list"].innerHTML = movers.gainers.map(moverItem).join("");
    els["losers-list"].innerHTML = movers.losers.map(moverItem).join("");
    els["movers-sub"].textContent =
      "Solana ecosystem, last " + (state.range === "7d" ? "7 days" : "24 hours") + " · cash-like assets excluded";
    els["movers-skeleton"].hidden = true;
    els["movers-content"].hidden = false;
  }

  function renderCash() {
    var cash = state.board.cash;
    els["cash-summary"].textContent =
      cash.tokenCount + " of the top 250 tracked tokens are stablecoins, wrapped/bridged assets or tokenized funds/stocks — " +
      logic.fmtUsd(cash.totalMarketCap) + " combined (" + cash.sharePct.toFixed(1) +
      "% of the tracked set). They anchor the ecosystem's liquidity, but their price action says nothing about rotation, so the board above ignores them.";
    els["cash-list"].innerHTML = cash.topAssets.map(function (t) {
      return (
        "<li>" +
        '<img src="' + esc(t.image) + '" alt="" width="20" height="20" loading="lazy" style="border-radius:50%">' +
        '<span class="pool-name">' + esc(t.name) + ' <span class="mover-sym">' + esc(t.symbol.toUpperCase()) + "</span></span>" +
        '<span class="num">' + logic.fmtUsd(t.market_cap) + "</span>" +
        "</li>"
      );
    }).join("");
    els["cash-skeleton"].hidden = true;
    els["cash-content"].hidden = false;
  }

  /* ---------------- orchestration ---------------- */

  function setRange(range) {
    state.range = range;
    els["range-24h"].setAttribute("aria-pressed", range === "24h" ? "true" : "false");
    els["range-7d"].setAttribute("aria-pressed", range === "7d" ? "true" : "false");
    if (state.board) {
      renderBoard();
      renderMovers();
    }
  }

  // Normalise raw market rows into the tracked universe: first occurrence
  // of each coin id wins (pagination can overlap if ranks shift between
  // page fetches), capped at exactly UNIVERSE rows.
  function capUniverse(rows) {
    var seen = {};
    var out = [];
    (rows || []).forEach(function (t) {
      if (!t || seen[t.id] || out.length >= UNIVERSE) return;
      seen[t.id] = true;
      out.push(t);
    });
    return out;
  }

  // Render everything that depends only on the markets rows. Shared by the
  // live path and the demo-snapshot path.
  function renderCore() {
    state.sol = state.tokens.filter(function (t) { return t.id === "solana"; })[0];
    if (!state.sol) throw new Error("SOL data missing from the market data.");
    state.board = logic.aggregateNarratives(state.tokens);
    state.gauge = logic.riskGauge(state.board.narratives);
    renderSol(state.sol, state.tokens, state.board);
    renderGauge(state.gauge);
    renderBoard();
    renderCommentary();
    renderMovers();
    renderCash();
  }

  function loadLive(api) {
    els["error-banner"].hidden = true;
    els["loading"].hidden = false;
    els["loading"].textContent = "Loading live data from CoinGecko…";
    setSkeletons(true);

    var marketsBase =
      "/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc" +
      "&price_change_percentage=24h,7d&sparkline=true";
    var pageCalls = PAGE_PLAN.map(function (p) {
      return cgFetch(api, marketsBase + "&per_page=" + p.perPage + "&page=" + p.page);
    });

    Promise.all(pageCalls)
      .then(function (pages) {
        state.tokens = capUniverse(
          pages.reduce(function (acc, rows) { return acc.concat(rows); }, [])
        );
        state.demo = null;
        renderCore();
        els["updated-at"].textContent =
          "Last updated " + new Date().toLocaleString() + " · Source: CoinGecko API";
        els["loading"].hidden = true;
        // Enhancements load after the core board is on screen.
        loadMomentum(api);
        loadGtPools();
        return Promise.all([
          cgFetch(api, "/coins/categories").then(renderCategories).catch(function () {
            els["cat-skeleton"].hidden = true;
          }),
          cgFetch(api, "/search/trending").then(renderTrending).catch(function () {}),
        ]);
      })
      .catch(function (err) {
        setSkeletons(false);
        els["loading"].hidden = true;
        showError(
          "Could not load data from the CoinGecko API (" + err.message + "). " +
          "Check that the key in config.js is valid, then retry."
        );
      });
  }

  /*
   * Demo mode: no API key configured. Instead of a dead-end setup notice,
   * load demo-data.json — a recorded snapshot of real CoinGecko /
   * GeckoTerminal responses — and render the full board from it, clearly
   * badged as a recording. The Solana RPC panel is unaffected: it still
   * reads the chain live (loadNetwork runs independently).
   * Only if the snapshot itself is missing/unreadable do we fall back to
   * the setup notice.
   */
  function loadDemo() {
    els["error-banner"].hidden = true;
    els["loading"].hidden = false;
    els["loading"].textContent = "Loading the recorded data snapshot…";
    setSkeletons(true);

    fetch("demo-data.json", { headers: { accept: "application/json" } })
      .then(function (res) {
        if (!res.ok) throw new Error("demo-data.json returned HTTP " + res.status);
        return res.json();
      })
      .then(function (demo) {
        state.tokens = capUniverse(demo.markets);
        if (!state.tokens.length) throw new Error("Snapshot contains no market rows.");
        state.demo = { capturedAt: demo.capturedAt || null };
        renderCore();
        var when = demo.capturedAt ? new Date(demo.capturedAt) : null;
        var whenText = when && !isNaN(when.getTime()) ? when.toLocaleString() : "an earlier session";
        els["live-badge"].textContent =
          "Recorded snapshot — " + whenText + " · add a CoinGecko API key for live data";
        els["updated-at"].textContent =
          "Recorded snapshot captured " + whenText + " · Source: CoinGecko API (recorded)";
        els["loading"].hidden = true;
        // Enhancements, served from the same snapshot.
        var targets = momentumTargets();
        state.momentum = logic.momentumSeries(
          (demo.momentum && demo.momentum.pricesById) || {},
          state.tokens,
          targets.narrativeIds
        );
        renderChart(state.momentum);
        if (demo.categories) renderCategories(demo.categories);
        else els["cat-skeleton"].hidden = true;
        if (demo.trending) renderTrending(demo.trending);
        if (demo.gtPools) renderGtPools(demo.gtPools);
      })
      .catch(function () {
        // No key AND no readable snapshot: only now is the setup notice
        // the honest thing to show.
        state.demo = null;
        els["setup-notice"].hidden = false;
        setSkeletons(false);
        els["loading"].hidden = true;
      });
  }

  function load() {
    var api = apiConfig();
    if (!api) {
      loadDemo();
      return;
    }
    loadLive(api);
  }

  els["retry-btn"].addEventListener("click", load);
  els["refresh-btn"].addEventListener("click", function () {
    load();
    loadNetwork();
  });
  els["range-24h"].addEventListener("click", function () { setRange("24h"); });
  els["range-7d"].addEventListener("click", function () { setRange("7d"); });
  load();
  loadNetwork();
})();
