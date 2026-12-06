/*
 * logic.js — pure data logic for Solana Narrative Radar.
 *
 * No DOM, no fetch: everything here takes CoinGecko API rows and returns
 * plain data, so it can be unit-tested in Node (see the export guard at the
 * bottom) as well as used directly in the browser.
 *
 * Methodology
 * -----------
 * - Tokens are classified by narratives.js. "Cash, Wrapped & Tokenized"
 *   (stablecoins, wrapped/bridged assets, tokenized funds/stocks) is a
 *   context bucket: it is EXCLUDED from the rotation signal, the rankings,
 *   the movers and the risk gauge, because its price action carries no
 *   risk-appetite information. SOL itself is likewise excluded from the
 *   board as the REFERENCE asset: at ~60% of non-cash market cap it would
 *   otherwise swallow the shares it is meant to benchmark. All shares for
 *   named narratives are computed against the remaining "active" market
 *   cap (total − cash − SOL), and each narrative also gets a relative-
 *   strength reading: its 24h change minus SOL's 24h change ("vs SOL").
 * - Per-narrative 24h / 7d performance is the **market-cap-weighted average**
 *   of member tokens' percentage changes. Weighting stops a $2M token moving
 *   300% from swamping SOL in the same bucket.
 * - Rotation signal = avg24h − (avg7d / 7). It compares today's move with the
 *   average *daily* pace of the last week: positive means the narrative is
 *   accelerating ("heating up"), negative means it is decelerating
 *   ("cooling off") relative to its own week.
 * - Risk gauge (0–100) = ½ narrative breadth (share of named narratives with
 *   a positive rotation signal) + ½ capital breadth (share of active market
 *   cap sitting in narratives with a positive 24h move), each scaled to 100.
 */
(function (global) {
  "use strict";

  var narrativesApi =
    typeof require === "function"
      ? require("./narratives.js")
      : global.SNR_NARRATIVES;

  var F24 = "price_change_percentage_24h_in_currency";
  var F7D = "price_change_percentage_7d_in_currency";

  function pct(token, field) {
    var v = token[field];
    return typeof v === "number" && isFinite(v) ? v : null;
  }

  function mcapOf(t) {
    return typeof t.market_cap === "number" && t.market_cap > 0 ? t.market_cap : 0;
  }

  function weightedAvg(tokens, field) {
    var num = 0;
    var den = 0;
    tokens.forEach(function (t) {
      var v = pct(t, field);
      var w = mcapOf(t);
      if (v !== null && w > 0) {
        num += v * w;
        den += w;
      }
    });
    return den > 0 ? num / den : null;
  }

  /*
   * aggregateSparkline(tokens, points) -> array of `points` numbers: a
   * market-cap-weighted index (first value = 100) built from each token's
   * 7d hourly sparkline (`sparkline_in_7d.price` from /coins/markets),
   * downsampled evenly. Each token's series is normalised to its own first
   * value before weighting, so the result reads as "how $1 spread across
   * this narrative by market cap performed over the last 7 days".
   * Returns null when no member has usable sparkline data.
   */
  function aggregateSparkline(tokens, points) {
    points = points || 24;
    var series = [];
    tokens.forEach(function (t) {
      var raw = t.sparkline_in_7d && t.sparkline_in_7d.price;
      var w = mcapOf(t);
      if (!raw || raw.length < 2 || !raw[0] || w === 0) return;
      var sampled = [];
      for (var i = 0; i < points; i++) {
        var idx = Math.min(raw.length - 1, Math.floor((i * raw.length) / points));
        sampled.push(raw[idx] / raw[0]);
      }
      series.push({ values: sampled, weight: w });
    });
    if (!series.length) return null;
    var out = [];
    for (var i = 0; i < points; i++) {
      var num = 0;
      var den = 0;
      series.forEach(function (s) {
        num += s.values[i] * s.weight;
        den += s.weight;
      });
      out.push((num / den) * 100);
    }
    return out;
  }

  /*
   * aggregateNarratives(tokens) -> {
   *   narratives: [ per-narrative stats sorted by market cap desc ],
   *   cash:       { tokenCount, totalMarketCap, sharePct, change24h, topAssets },
   *   reference:  { tokenCount, totalMarketCap, sharePct, tokens },
   *   activeMarketCap (= total − cash − reference), totalMarketCap
   * }
   * Per-narrative stats: { id, name, blurb, color, tokenCount,
   *   totalMarketCap, sharePct (of ACTIVE mcap), change24h, change7d,
   *   signal, volume24h, sparkline, topToken, topGainer, topLoser }
   */
  function aggregateNarratives(tokens) {
    var groups = {};
    narrativesApi.NARRATIVES.forEach(function (n) {
      groups[n.id] = [];
    });
    var cashTokens = [];
    var referenceTokens = [];
    tokens.forEach(function (t) {
      var bucket = narrativesApi.narrativeFor(t.id);
      if (bucket === "cash") cashTokens.push(t);
      else if (bucket === "reference") referenceTokens.push(t);
      else groups[bucket].push(t);
    });

    var totalMcap = tokens.reduce(function (s, t) { return s + mcapOf(t); }, 0);
    var cashMcap = cashTokens.reduce(function (s, t) { return s + mcapOf(t); }, 0);
    var referenceMcap = referenceTokens.reduce(function (s, t) { return s + mcapOf(t); }, 0);
    var activeMcap = totalMcap - cashMcap - referenceMcap;

    function extreme(members, field, wantMax) {
      var best = null;
      members.forEach(function (t) {
        var v = pct(t, field);
        if (v === null) return;
        if (!best || (wantMax ? v > pct(best, field) : v < pct(best, field))) best = t;
      });
      return best;
    }

    var narratives = narrativesApi.NARRATIVES.map(function (n) {
      var members = groups[n.id];
      var mcap = members.reduce(function (s, t) { return s + mcapOf(t); }, 0);
      var c24 = weightedAvg(members, F24);
      var c7 = weightedAvg(members, F7D);
      return {
        id: n.id,
        name: n.name,
        blurb: n.blurb,
        color: n.color,
        tokenCount: members.length,
        totalMarketCap: mcap,
        sharePct: activeMcap > 0 ? (mcap / activeMcap) * 100 : 0,
        change24h: c24,
        change7d: c7,
        signal: c24 !== null && c7 !== null ? c24 - c7 / 7 : null,
        volume24h: members.reduce(function (s, t) { return s + (t.total_volume || 0); }, 0),
        sparkline: aggregateSparkline(members),
        topToken: members.reduce(function (best, t) {
          return !best || mcapOf(t) > mcapOf(best) ? t : best;
        }, null),
        topGainer: extreme(members, F24, true),
        topLoser: extreme(members, F24, false),
      };
    }).sort(function (a, b) {
      return b.totalMarketCap - a.totalMarketCap;
    });

    var cash = {
      id: narrativesApi.CASH_BUCKET.id,
      name: narrativesApi.CASH_BUCKET.name,
      blurb: narrativesApi.CASH_BUCKET.blurb,
      tokenCount: cashTokens.length,
      totalMarketCap: cashMcap,
      sharePct: totalMcap > 0 ? (cashMcap / totalMcap) * 100 : 0,
      change24h: weightedAvg(cashTokens, F24),
      topAssets: cashTokens
        .slice()
        .sort(function (a, b) { return mcapOf(b) - mcapOf(a); })
        .slice(0, 6),
    };

    var reference = {
      id: narrativesApi.REFERENCE_BUCKET.id,
      name: narrativesApi.REFERENCE_BUCKET.name,
      blurb: narrativesApi.REFERENCE_BUCKET.blurb,
      tokenCount: referenceTokens.length,
      totalMarketCap: referenceMcap,
      sharePct: totalMcap > 0 ? (referenceMcap / totalMcap) * 100 : 0,
      tokens: referenceTokens,
    };

    return {
      narratives: narratives,
      cash: cash,
      reference: reference,
      activeMarketCap: activeMcap,
      totalMarketCap: totalMcap,
    };
  }

  /*
   * riskGauge(narratives) -> { score, label, positiveCount, narrativeCount,
   *   breadthPct, capitalBreadthPct }
   * Computed over named narratives only (excludes "Other" and cash).
   */
  function riskGauge(narratives) {
    var named = narratives.filter(function (a) {
      return a.id !== "other" && a.tokenCount > 0 && a.signal !== null;
    });
    if (!named.length) {
      return { score: null, label: "No signal", positiveCount: 0, narrativeCount: 0, breadthPct: null, capitalBreadthPct: null };
    }
    var positive = named.filter(function (a) { return a.signal > 0; });
    var breadthPct = (positive.length / named.length) * 100;
    var activeMcap = named.reduce(function (s, a) { return s + a.totalMarketCap; }, 0);
    var posMcap = named
      .filter(function (a) { return a.change24h !== null && a.change24h > 0; })
      .reduce(function (s, a) { return s + a.totalMarketCap; }, 0);
    var capitalBreadthPct = activeMcap > 0 ? (posMcap / activeMcap) * 100 : 0;
    var score = Math.round(0.5 * breadthPct + 0.5 * capitalBreadthPct);
    var label =
      score >= 65 ? "Risk-On" :
      score >= 52 ? "Leaning Risk-On" :
      score >= 42 ? "Mixed / Neutral" :
      score >= 28 ? "Leaning Risk-Off" : "Risk-Off";
    return {
      score: score,
      label: label,
      positiveCount: positive.length,
      narrativeCount: named.length,
      breadthPct: breadthPct,
      capitalBreadthPct: capitalBreadthPct,
    };
  }

  /*
   * momentumSeries(pricesById, tokens, narrativeIds) -> { timestamps, series }
   * Builds an indexed (start = 100) 7-day momentum curve per narrative from
   * /coins/{id}/market_chart daily prices of its top constituents.
   * pricesById: { coinId: [[ts, price], ...] }. Constituents are weighted by
   * current market cap and each series is aligned from the END (latest point
   * last), using the shortest available length.
   */
  function momentumSeries(pricesById, tokens, narrativeIds) {
    var byNarrative = {};
    tokens.forEach(function (t) {
      var nid = narrativesApi.narrativeFor(t.id);
      if (narrativeIds.indexOf(nid) === -1) return;
      var prices = pricesById[t.id];
      if (!prices || prices.length < 2) return;
      (byNarrative[nid] = byNarrative[nid] || []).push({ token: t, prices: prices });
    });

    var series = {};
    var timestamps = null;
    Object.keys(byNarrative).forEach(function (nid) {
      var members = byNarrative[nid];
      var len = Math.min.apply(null, members.map(function (m) { return m.prices.length; }));
      var values = [];
      for (var i = 0; i < len; i++) {
        var num = 0;
        var den = 0;
        members.forEach(function (m) {
          var aligned = m.prices.slice(m.prices.length - len);
          var base = aligned[0][1];
          if (!base) return;
          var w = mcapOf(m.token);
          num += (aligned[i][1] / base) * w;
          den += w;
        });
        values.push(den > 0 ? (num / den) * 100 : null);
      }
      series[nid] = values;
      if (!timestamps) {
        var longest = members.reduce(function (a, b) {
          return a.prices.length >= b.prices.length ? a : b;
        });
        timestamps = longest.prices.slice(longest.prices.length - len).map(function (p) { return p[0]; });
      }
    });
    return { timestamps: timestamps || [], series: series };
  }

  /*
   * vsSol(aggregate, solToken) -> the narrative's relative strength versus
   * the SOL benchmark over 24h, in percentage points: narrative 24h change
   * minus SOL's 24h change. Positive = the narrative beat holding SOL.
   * Returns null when either side has no usable 24h change.
   */
  function vsSol(aggregate, solToken) {
    var solChange = solToken ? pct(solToken, F24) : null;
    if (!aggregate || aggregate.change24h === null || aggregate.change24h === undefined || solChange === null) {
      return null;
    }
    return aggregate.change24h - solChange;
  }

  /*
   * topMovers(tokens, count, field) -> { gainers, losers } by the given
   * percentage-change field (default 24h). Cash-bucket tokens are excluded:
   * a stablecoin "moving" 0.02% is not a mover.
   */
  function topMovers(tokens, count, field) {
    field = field || F24;
    var withPct = tokens.filter(function (t) {
      return !narrativesApi.isCash(t.id) && pct(t, field) !== null;
    });
    var sorted = withPct.slice().sort(function (a, b) {
      return b[field] - a[field];
    });
    return {
      gainers: sorted.slice(0, count),
      losers: sorted.slice(-count).reverse(),
    };
  }

  /*
   * filterTrending(trendingCoins, ecosystemTokens) -> the subset of
   * CoinGecko /search/trending items that are also in the tracked ecosystem
   * set, enriched with the market row when available.
   */
  function filterTrending(trendingCoins, ecosystemTokens) {
    var byId = {};
    ecosystemTokens.forEach(function (t) { byId[t.id] = t; });
    return (trendingCoins || [])
      .map(function (entry) { return entry.item || entry; })
      .filter(function (item) { return item && byId[item.id]; })
      .map(function (item) {
        return { item: item, market: byId[item.id] };
      });
  }

  /*
   * pickCategories(categories) -> rows from /coins/categories matching the
   * CATEGORY_WATCHLIST in narratives.js, in watchlist order.
   */
  function pickCategories(categories) {
    var byId = {};
    (categories || []).forEach(function (c) { byId[c.id] = c; });
    return narrativesApi.CATEGORY_WATCHLIST.map(function (w) {
      var c = byId[w.id];
      if (!c) return null;
      return {
        id: w.id,
        label: w.label,
        narrative: w.narrative,
        marketCap: c.market_cap,
        change24h: c.market_cap_change_24h,
        volume24h: c.volume_24h,
      };
    }).filter(Boolean);
  }

  function fmtPct(v) {
    if (v === null || v === undefined) return "—";
    var sign = v > 0 ? "+" : "";
    return sign + v.toFixed(2) + "%";
  }

  function fmtUsd(v) {
    if (typeof v !== "number" || !isFinite(v)) return "—";
    if (Math.abs(v) >= 1e12) return "$" + (v / 1e12).toFixed(2) + "T";
    if (Math.abs(v) >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (Math.abs(v) >= 1) return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return "$" + v.toFixed(4);
  }

  /*
   * generateCommentary(board, tokens, solToken, gauge) -> array of
   * plain-language English insights, generated purely from rules:
   *   1. SOL / ecosystem context
   *   2. Risk-gauge verdict with its rationale (breadth + capital breadth)
   *   3. Rotation direction: money rotating INTO the hottest narrative,
   *      OUT OF the coldest, with each one's standout token
   *   4. Strongest / weakest narrative over the full week
   *   5. Relative strength vs the SOL benchmark: which narrative most
   *      outperformed and which most underperformed simply holding SOL
   *   6. Standout single-token movers (24h, cash excluded)
   *   7. Honest caveats: thin narratives (<=2 tracked tokens) and the size
   *      of the excluded cash bucket
   * "Named narratives" excludes "Other" (a residual) and cash (excluded by
   * design) — their momentum carries no rotation information.
   */
  function generateCommentary(board, tokens, solToken, gauge) {
    var lines = [];
    var aggregates = board.narratives;
    var named = aggregates.filter(function (a) {
      return a.id !== "other" && a.tokenCount > 0;
    });

    if (solToken) {
      lines.push(
        "SOL is trading at " +
          fmtUsd(solToken.current_price) +
          ", " +
          fmtPct(pct(solToken, F24)) +
          " in the last 24h and " +
          fmtPct(pct(solToken, F7D)) +
          " over the week — the tide every Solana narrative below floats on."
      );
    }

    if (gauge && gauge.score !== null) {
      lines.push(
        "The risk gauge reads " +
          gauge.score +
          "/100 (" +
          gauge.label +
          "): " +
          gauge.positiveCount +
          " of " +
          gauge.narrativeCount +
          " narratives are accelerating, and " +
          gauge.capitalBreadthPct.toFixed(0) +
          "% of active market cap sits in narratives that are green today. " +
          (gauge.score >= 52
            ? "Capital is broadly willing to take risk."
            : gauge.score >= 42
              ? "Risk appetite is split — rotation is selective, not broad."
              : "Capital is broadly defensive right now.")
      );
    }

    var withSignal = named
      .filter(function (a) { return a.signal !== null; })
      .slice()
      .sort(function (a, b) { return b.signal - a.signal; });

    if (withSignal.length) {
      var hot = withSignal[0];
      if (hot.signal > 0) {
        var hotLine =
          "Rotation is flowing INTO " +
          hot.name +
          ": it moved " +
          fmtPct(hot.change24h) +
          " today against a weekly daily pace of " +
          fmtPct(hot.change7d !== null ? hot.change7d / 7 : null) +
          " (signal " +
          fmtPct(hot.signal) +
          ").";
        if (hot.topGainer) {
          hotLine +=
            " Its standout token is " +
            hot.topGainer.name +
            " (" +
            hot.topGainer.symbol.toUpperCase() +
            ", " +
            fmtPct(pct(hot.topGainer, F24)) +
            " in 24h).";
        }
        lines.push(hotLine);
      } else {
        lines.push(
          "No narrative is accelerating today — every rotation signal is negative. " +
            hot.name +
            " is holding up best, decelerating the least (signal " +
            fmtPct(hot.signal) +
            ")."
        );
      }
      var cold = withSignal[withSignal.length - 1];
      if (cold.id !== hot.id && cold.signal < 0) {
        var coldLine =
          "Rotation is flowing OUT OF " +
          cold.name +
          ": " +
          fmtPct(cold.change24h) +
          " today is below its weekly daily pace of " +
          fmtPct(cold.change7d !== null ? cold.change7d / 7 : null) +
          " (signal " +
          fmtPct(cold.signal) +
          ").";
        if (cold.topLoser) {
          coldLine +=
            " The drag is led by " +
            cold.topLoser.name +
            " (" +
            cold.topLoser.symbol.toUpperCase() +
            ", " +
            fmtPct(pct(cold.topLoser, F24)) +
            ").";
        }
        lines.push(coldLine);
      }
    }

    var withWeek = named
      .filter(function (a) { return a.change7d !== null; })
      .slice()
      .sort(function (a, b) { return b.change7d - a.change7d; });
    if (withWeek.length) {
      var best = withWeek[0];
      var worst = withWeek[withWeek.length - 1];
      if (best.id !== worst.id) {
        lines.push(
          "Over the full week, " +
            best.name +
            " leads the board at " +
            fmtPct(best.change7d) +
            " (market-cap weighted), while " +
            worst.name +
            " trails at " +
            fmtPct(worst.change7d) +
            "."
        );
      }
    }

    // Relative strength versus the SOL benchmark: on most days the honest
    // question is not "did it go up?" but "did it beat just holding SOL?".
    if (solToken && pct(solToken, F24) !== null) {
      var relRows = named
        .map(function (a) { return { agg: a, rel: vsSol(a, solToken) }; })
        .filter(function (x) { return x.rel !== null; })
        .sort(function (x, y) { return y.rel - x.rel; });
      if (relRows.length > 1) {
        var lead = relRows[0];
        var lag = relRows[relRows.length - 1];
        if (lead.agg.id !== lag.agg.id) {
          var leadText =
            lead.rel >= 0
              ? "beating SOL by " + lead.rel.toFixed(2) + " points"
              : "falling " + Math.abs(lead.rel).toFixed(2) + " points less than SOL itself";
          var lagText =
            lag.rel < 0
              ? "trailing SOL by " + Math.abs(lag.rel).toFixed(2) + " points"
              : "yet still " + lag.rel.toFixed(2) + " points ahead of SOL — every narrative beat the benchmark today";
          lines.push(
            "Against the SOL benchmark (" +
              fmtPct(pct(solToken, F24)) +
              " in 24h), " +
              lead.agg.name +
              " shows the most relative strength, " +
              leadText +
              ", while " +
              lag.agg.name +
              " underperforms the benchmark by the most, " +
              lagText +
              "."
          );
        }
      }
    }

    var movers = topMovers(tokens, 1);
    if (movers.gainers.length && movers.losers.length) {
      var g = movers.gainers[0];
      var l = movers.losers[0];
      lines.push(
        "Standout tokens in the last 24h: " +
          g.name +
          " (" +
          g.symbol.toUpperCase() +
          ") is the top gainer at " +
          fmtPct(pct(g, F24)) +
          ", while " +
          l.name +
          " (" +
          l.symbol.toUpperCase() +
          ") is the biggest loser at " +
          fmtPct(pct(l, F24)) +
          "."
      );
    }

    var thin = named.filter(function (a) { return a.tokenCount <= 2; });
    if (thin.length) {
      lines.push(
        "Read with care: " +
          thin.map(function (a) { return a.name; }).join(", ") +
          (thin.length === 1 ? " has" : " have") +
          " only " +
          (thin.length === 1 ? "one or two" : "a couple of") +
          " tracked tokens in the top 250, so a single token can swing that row."
      );
    }

    if (board.cash && board.cash.sharePct > 0) {
      lines.push(
        "Context: " +
          fmtUsd(board.cash.totalMarketCap) +
          " (" +
          board.cash.sharePct.toFixed(0) +
          "% of the top-250) sits in Cash, Wrapped & Tokenized assets — stablecoins, wrapped BTC/SOL and tokenized funds. It is excluded from the board by design, and SOL itself (" +
          fmtUsd(board.reference ? board.reference.totalMarketCap : 0) +
          ") is held out as the reference benchmark — so the narratives above compete over the remaining " +
          fmtUsd(board.activeMarketCap) +
          " of actively-traded capital."
      );
    }

    if (!lines.length) {
      lines.push("Not enough data came back from the API to read the rotation board right now.");
    }
    return lines;
  }

  var api = {
    aggregateNarratives: aggregateNarratives,
    aggregateSparkline: aggregateSparkline,
    momentumSeries: momentumSeries,
    riskGauge: riskGauge,
    vsSol: vsSol,
    topMovers: topMovers,
    filterTrending: filterTrending,
    pickCategories: pickCategories,
    generateCommentary: generateCommentary,
    weightedAvg: weightedAvg,
    fmtPct: fmtPct,
    fmtUsd: fmtUsd,
    F24: F24,
    F7D: F7D,
  };

  global.SNR_LOGIC = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
