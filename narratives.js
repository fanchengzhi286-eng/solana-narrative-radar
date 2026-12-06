/*
 * narratives.js — narrative (sector) classification for Solana-ecosystem tokens.
 *
 * How this mapping was built
 * --------------------------
 * CoinGecko's `/coins/markets?category=solana-ecosystem` feed does not expose a
 * per-token sub-sector, so tokens are classified with a curated mapping keyed by
 * CoinGecko coin `id`. The mapping covers the top 250 Solana-ecosystem tokens
 * by market cap (snapshot fetched live from the CoinGecko API on 2026-12-05,
 * $345.9B combined market cap), classified using each project's own
 * description of what it does, plus a handful of tokens that have since
 * dropped out of the top 250 (kept so they re-enter cleanly).
 *
 * Buckets
 * -------
 * Named narratives (the rotation board):
 *   - DeFi            DEXes, lending, perps and yield protocols on Solana
 *   - Memecoins       meme tokens and the memecoin launchpad economy
 *   - DePIN           decentralised physical infrastructure networks
 *   - AI              AI agents / AI data plays with a Solana presence
 *   - Gaming          games, gaming and collectible/fan platforms
 *   - Liquid Staking  SOL liquid-staking tokens (LSTs) and their protocols
 *   - Infrastructure  Oracles, bridges, payments and base plumbing
 *                     (SOL itself is NOT a member — see "reference asset")
 *
 * SOL as the reference asset
 * --------------------------
 * SOL is deliberately not a narrative member. It is roughly 60% of the
 * non-cash market cap, so leaving it inside "Infrastructure" made that
 * bucket ~75% of the board and every narrative share a footnote to SOL.
 * SOL is therefore tracked as the REFERENCE asset (TOKEN_REFERENCE below):
 * it gets its own panel, it is the benchmark for the board's "vs SOL"
 * relative-strength column and commentary, and it is excluded from
 * narrative shares and the rotation ranking — the same treatment as the
 * cash bucket, for the same reason: it is the yardstick, not a contestant.
 *
 * A note on bridged / multichain tokens
 * -------------------------------------
 * CoinGecko's solana-ecosystem tag is inclusive: it also lists tokens that
 * are bridged to Solana or whose projects run a Solana deployment,
 * including protocols native to other chains. Multichain protocols whose
 * tokens genuinely trade and are used on Solana (Aave, PancakeSwap, Sushi,
 * Chainlink…) stay in their functional narrative and are flagged as
 * multichain listings in the comments below. But tokens that are the
 * NATIVE asset of another chain and appear here only via a bridged
 * listing — Injective (INJ), Starknet (STRK), Rootstock (RIF) — have been
 * moved to "Other": calling INJ a Solana-infrastructure token would be a
 * category error, and the board says so instead of laundering it into a
 * narrative. See MOVED_TO_OTHER below for the audit trail.
 *
 * Cash, Wrapped & Tokenized (separate context bucket, NOT a narrative):
 *   Stablecoins, wrapped/bridged assets (WBTC, cbBTC, wSOL…), tokenized
 *   Treasuries/funds, tokenized stocks/ETFs and tokenized commodities. These
 *   dominate the ecosystem category by market cap (84.6% of the top 250) but
 *   nobody "rotates" into them for momentum — a stablecoin moving +0.01% says
 *   nothing about risk appetite. They are therefore EXCLUDED from the rotation
 *   signal, the rankings and the risk gauge, and reported separately as
 *   context. See TOKEN_CASH below.
 *
 * Other: whatever is left unclassified, plus the deliberately de-listed
 * other-chain native tokens above. On the 2026-12-05 live snapshot (after
 * SOL's move to reference) that is 12 tokens, ~$1.07B, ~5.3% of the active
 * market cap — Injective, Starknet and RIF (the de-listed other-chain
 * natives, ~$0.82B of it), Basic Attention, Cortex, ORE, Bio Protocol and
 * a tail of small unclassified experiments. Named narratives cover 94.7%
 * of the active market cap of the top 250; the gap is disclosed, not
 * hidden — most of it is the price of refusing to call INJ/STRK
 * "Solana narratives".
 *
 * To extend coverage, add a token's CoinGecko id (the `id` field from the API,
 * not the ticker symbol) to TOKEN_NARRATIVES or TOKEN_CASH below.
 */
(function (global) {
  "use strict";

  var NARRATIVES = [
    { id: "defi",           name: "DeFi",           blurb: "DEXes, lending, perps & yield",            color: "#4cc9f0" },
    { id: "memecoins",      name: "Memecoins",      blurb: "Meme tokens & launchpads",                 color: "#ffd166" },
    { id: "depin",          name: "DePIN",          blurb: "Decentralised physical infrastructure",    color: "#14f195" },
    { id: "ai",             name: "AI",             blurb: "AI agents & AI data",                      color: "#c77dff" },
    { id: "gaming",         name: "Gaming",         blurb: "Games, collectibles & fan platforms",      color: "#ff8fab" },
    { id: "liquid-staking", name: "Liquid Staking", blurb: "SOL liquid-staking tokens",                color: "#7bdff2" },
    { id: "infrastructure", name: "Infrastructure", blurb: "Oracles, bridges, payments & plumbing",    color: "#9945ff" },
    { id: "other",          name: "Other",          blurb: "Unclassified remainder",                   color: "#8a93a8" },
  ];

  // The context bucket: tracked and displayed, but excluded from every
  // rotation metric. Not part of NARRATIVES so it never enters rankings.
  var CASH_BUCKET = {
    id: "cash",
    name: "Cash, Wrapped & Tokenized",
    blurb: "Stablecoins, wrapped assets, tokenized funds & stocks",
  };

  // SOL itself: the reference asset. Like the cash bucket it is tracked and
  // displayed (its own panel), but it is excluded from narrative shares and
  // the rotation ranking — instead every narrative is measured against it
  // (the board's "vs SOL" column). Not part of NARRATIVES.
  var REFERENCE_BUCKET = {
    id: "reference",
    name: "SOL — reference asset",
    blurb: "The benchmark every narrative is measured against",
  };

  var TOKEN_REFERENCE = {
    "solana": true, // SOL — Solana
  };

  /*
   * Deliberately de-listed from narratives into "Other" (audit trail for
   * FIX: other-chain native tokens). These ids are intentionally ABSENT
   * from TOKEN_NARRATIVES, so narrativeFor() returns "other" for them;
   * they are recorded here so the decision — and its reason — is explicit
   * rather than looking like an oversight:
   *   injective-protocol  INJ  — native token of the Injective L1; the
   *                              solana-ecosystem listing is a bridged one.
   *   starknet            STRK — native token of Starknet, an Ethereum L2;
   *                              bridged listing only, no Solana-native role.
   *   rif-token           RIF  — native token of Rootstock (Bitcoin
   *                              sidechain); bridged listing only.
   */
  var MOVED_TO_OTHER = {
    "injective-protocol": "native token of the Injective L1 (bridged listing)",
    "starknet": "native token of Starknet, an Ethereum L2 (bridged listing)",
    "rif-token": "native token of Rootstock, a Bitcoin sidechain (bridged listing)",
  };

  var TOKEN_NARRATIVES = {

    // ---- DeFi --------------------------------------------------------------
    "ethena": "defi",                               // ENA — Ethena (multichain; USDe is issued on Solana)
    "aave": "defi",                                 // AAVE — Aave (multichain listing: Ethereum-first lending protocol, token bridged to Solana)
    "jupiter-exchange-solana": "defi",              // JUP — Jupiter
    "jupiter-perpetuals-liquidity-provider-token": "defi", // JLP — Jupiter Perpetuals Liquidity Provider Token
    "pancakeswap-token": "defi",                    // CAKE — PancakeSwap (multichain listing: BNB Chain-first DEX, token bridged to Solana)
    "raydium": "defi",                              // RAY — Raydium
    "world-liberty-financial": "defi",              // WLFI — World Liberty Financial
    "olympus": "defi",                              // OHM — Olympus
    "kamino": "defi",                               // KMNO — Kamino
    "swissborg": "defi",                            // BORG — SwissBorg
    "instadapp": "defi",                            // FLUID — Fluid
    "meteora": "defi",                              // MET — Meteora
    "orca": "defi",                                 // ORCA — Orca
    "swop-2": "defi",                               // SWOP — Swop
    "unitas": "defi",                               // UP — Unitas
    "meta-2-2": "defi",                             // META — MetaDAO
    "zignaly": "defi",                              // ZIG — ZIG Finance
    "sushi": "defi",                                // SUSHI — Sushi (multichain DEX listing)
    "mango-markets": "defi",                        // MNGO — Mango
    "frax-share": "defi",                           // FRAX — Frax (prev. FXS)
    "credible-finance": "defi",                     // CRED — Credible Finance
    "strikecoin": "defi",                           // STRX — StrikeX
    "woo-network": "defi",                          // WOO — WOO

    // ---- Memecoins ---------------------------------------------------------
    "pump-fun": "memecoins",                        // PUMP — Pump.fun
    "official-trump": "memecoins",                  // TRUMP — Official Trump
    "pudgy-penguins": "memecoins",                  // PENGU — Pudgy Penguins
    "spx6900": "memecoins",                         // SPX — SPX6900
    "bonk": "memecoins",                            // BONK — Bonk
    "dogwifcoin": "memecoins",                      // WIF — dogwifhat
    "yzy": "memecoins",                             // YZY — YZY
    "useless-3": "memecoins",                       // USELESS — Useless Coin
    "non-playable-coin": "memecoins",               // NPC — Non-Playable Coin
    "fartcoin": "memecoins",                        // FARTCOIN — Fartcoin
    "capybobo": "memecoins",                        // PYBOBO — Capybobo
    "comedian": "memecoins",                        // BAN — Comedian
    "melania-meme": "memecoins",                    // MELANIA — Melania Meme
    "fight-2": "memecoins",                         // FIGHT — FIGHT
    "baby-doge-coin": "memecoins",                  // BABYDOGE — Baby Doge Coin
    "apecoin": "memecoins",                         // APE — ApeCoin
    "stonk-3": "memecoins",                         // STONK — STONK
    "gohome": "memecoins",                          // GOHOME — GOHOME
    "jelly-my-jelly": "memecoins",                  // JELLYJELLY — Jelly-My-Jelly
    "book-of-meme": "memecoins",                    // BOME — BOOK OF MEME
    "nyc-token": "memecoins",                       // NYC — NYC
    "rekt-4": "memecoins",                          // REKT — Rekt
    "moo-deng": "memecoins",                        // MOODENG — Moo Deng
    "peanut-the-squirrel": "memecoins",             // PNUT — Peanut the Squirrel
    "popcat": "memecoins",                          // POPCAT — Popcat
    "cat-in-a-dogs-world": "memecoins",             // MEW — cat in a dogs world
    "troll-2": "memecoins",                         // TROLL — TROLL
    "neet": "memecoins",                            // NEET — Not in Employment, Education, or Training
    "anonymous-cat": "memecoins",                   // ZCAT — Anonymous Cat
    "super-inu-2": "memecoins",                     // SI — Super Inu
    "dogelon-mars": "memecoins",                    // ELON — Dogelon Mars
    "antfun": "memecoins",                          // ANTFUN — AntFun

    // ---- DePIN -------------------------------------------------------------
    "render-token": "depin",                        // RENDER — Render
    "grass": "depin",                               // GRASS — Grass
    "geodnet": "depin",                             // GEOD — Geodnet
    "aethir": "depin",                              // ATH — Aethir
    "peaq-2": "depin",                              // PEAQ — peaq
    "helium": "depin",                              // HNT — Helium
    "io": "depin",                                  // IO — io.net
    "nosana": "depin",                              // NOS — Nosana
    "bless-2": "depin",                             // BLESS — Bless
    "silencio": "depin",                            // SLC — Silencio
    "world-mobile-token": "depin",                  // WMTX — World Mobile Token

    // ---- AI ----------------------------------------------------------------
    "virtual-protocol": "ai",                       // VIRTUAL — Virtuals Protocol
    "chip-2": "ai",                                 // CHIP — USD.AI
    "holoworld": "ai",                              // HOLO — Holoworld
    "zerebro": "ai",                                // ZEREBRO — Zerebro
    "ai-rig-complex": "ai",                         // ARC — AI Rig Complex
    "alchemist-ai": "ai",                           // ALCH — Alchemist AI
    "ai-xovia": "ai",                               // AIX — AI XOVIA

    // ---- Gaming ------------------------------------------------------------
    "collector-crypt": "gaming",                    // CARDS — Collector Crypt
    "chiliz": "gaming",                             // CHZ — Chiliz
    "bc-token": "gaming",                           // BC — BCGame Coin
    "gala": "gaming",                               // GALA — GALA
    "infinity-gaming": "gaming",                    // $INF8 — Infinity Gaming
    "prize-protocol": "gaming",                     // PRIZE — Prize Protocol
    "deapcoin": "gaming",                           // DEP — DEAPCOIN
    "loaded-lions": "gaming",                       // LION — Loaded Lions
    "magic-eden": "gaming",                         // ME — Magic Eden
    "carv": "gaming",                               // CARV — CARV
    "moonbirds": "gaming",                          // BIRB — Moonbirds
    "croatian-ff-fan-token": "gaming",              // VATRENI — Croatian Football Federation Token
    "stepn": "gaming",                              // GMT — GMT

    // ---- Liquid Staking ----------------------------------------------------
    "jito-staked-sol": "liquid-staking",            // JITOSOL — Jito Staked SOL
    "binance-staked-sol": "liquid-staking",         // BNSOL — Binance Staked SOL
    "drift-staked-sol": "liquid-staking",           // DSOL — Drift Staked SOL
    "jupiter-staked-sol": "liquid-staking",         // JUPSOL — Jupiter Staked SOL
    "dfdv-staked-sol": "liquid-staking",            // DFDVSOL — DFDV Staked SOL
    "msol": "liquid-staking",                       // MSOL — Marinade Staked SOL
    "socean-staked-sol": "liquid-staking",          // INF — Sanctum Infinity
    "phantom-staked-sol": "liquid-staking",         // PSOL — Phantom Staked SOL
    "jito-governance-token": "liquid-staking",      // JTO — Jito
    "jpool": "liquid-staking",                      // JSOL — JPool Staked SOL
    "the-vault-staked-sol": "liquid-staking",       // VSOL — The Vault Staked SOL
    "bybit-staked-sol": "liquid-staking",           // BBSOL — Bybit Staked SOL
    "blazestake-staked-sol": "liquid-staking",      // BSOL — BlazeStake Staked SOL
    "gate-staked-sol": "liquid-staking",            // GTSOL — Gate Staked SOL
    "mexc-staked-sol": "liquid-staking",            // MXSOL — MEXC Staked SOL
    "helius-staked-sol": "liquid-staking",          // HSOL — Helius Staked SOL
    "sanctum-2": "liquid-staking",                  // SANC — Sanctum

    // ---- Infrastructure ----------------------------------------------------
    // SOL is NOT here: it is the reference asset (see TOKEN_REFERENCE).
    // INJ / STRK / RIF are NOT here either: they are other chains' native
    // tokens present only via bridged listings — see MOVED_TO_OTHER.
    "chainlink": "infrastructure",                  // LINK — Chainlink (multichain oracle; its data feeds run natively on Solana)
    "pyth-network": "infrastructure",               // PYTH — Pyth Network (Solana-native oracle)
    "backpack": "infrastructure",                   // BP — Backpack
    "zebec-network": "infrastructure",              // ZBCN — Zebec Network
    "soon-2": "infrastructure",                     // SOON — SOON
    "zama": "infrastructure",                       // ZAMA — Zama
    "debridge": "infrastructure",                   // DBR — deBridge
    "ozapay": "infrastructure",                     // OZA — Ozapay
    "doublezero": "infrastructure",                 // 2Z — DoubleZero
    "seeker": "infrastructure",                     // SKR — Seeker
    "wormhole": "infrastructure",                   // W — Wormhole
    "unitywallet-token": "infrastructure",          // UNT — UnityWallet Token
    "threshold-network-token": "infrastructure",    // T — Threshold Network
    "arcium": "infrastructure",                     // ARX — Arcium
    "securitize-corp": "infrastructure",            // SECZ — Securitize
    "quantus": "infrastructure",                    // QTC — Quantus
    "metaplex": "infrastructure",                   // MPLX — Metaplex

  };

  // Stablecoins, wrapped/bridged assets and tokenized real-world assets.
  // Excluded from rotation metrics; shown as context only.
  var TOKEN_CASH = {
    "tether": true,                         // USDT — Tether
    "usd-coin": true,                       // USDC — USDC
    "usds": true,                           // USDS — USDS
    "wrapped-bitcoin": true,                // WBTC — Wrapped Bitcoin
    "ethena-usde": true,                    // USDE — Ethena USDe
    "coinbase-wrapped-btc": true,           // CBBTC — Coinbase Wrapped BTC
    "global-dollar": true,                  // USDG — Global Dollar
    "ondo-us-dollar-yield": true,           // USDY — Ondo US Dollar Yield
    "paypal-usd": true,                     // PYUSD — PayPal USD
    "hashnote-usyc": true,                  // USYC — Circle USYC
    "usd1-wlfi": true,                      // USD1 — USD1
    "pax-gold": true,                       // PAXG — PAX Gold
    "blackrock-usd-institutional-digital-liquidity-fund": true, // BUIDL — BlackRock USD Institutional Digital Liquidity Fund
    "open-usd": true,                       // OUSD — Open USD
    "ethena-staked-usde": true,             // SUSDE — Ethena Staked USDe
    "usdgo": true,                          // USDGO — USDGO
    "wrapped-solana": true,                 // WSOL — Wrapped SOL
    "superstate-short-duration-us-government-securities-fund-ustb": true, // USTB — Invesco Short Duration US Government Securities Fund
    "janus-henderson-anemoy-aaa-clo-fund": true, // JAAA — Janus Henderson Anemoy AAA CLO Fund
    "syrupusdc": true,                      // SYRUPUSDC — syrupUSDC
    "euro-coin": true,                      // EURC — EURC
    "payfi-strategy-token-usdc": true,      // PSTUSDC — PayFi Strategy Token USDC
    "sofiusd": true,                        // SOFID — SoFiUSD
    "susdai": true,                         // SUSDAI — Staked USDai
    "ignition-fbtc": true,                  // FBTC — Function FBTC
    "hastra-prime": true,                   // PRIME — Hastra PRIME
    "ousg": true,                           // OUSG — Ondo Short-Term U.S. Government Bond Fund
    "usdtb": true,                          // USDTB — USDtb
    "re-protocol-reusd": true,              // REUSD — Re Protocol reUSD
    "onyc": true,                           // ONYC — OnRe Tokenized Reinsurance
    "solv-btc": true,                       // SOLVBTC — Solv Protocol BTC
    "apxusd": true,                         // APXUSD — apxUSD
    "hastra-wrapped-ylds": true,            // WYLDS — Hastra Wrapped YLDS
    "lombard-staked-btc": true,             // LBTC — Lombard BTC
    "usx": true,                            // USX — USX
    "societe-generale-forge-eurcv": true,   // EURCV — EUR CoinVertible
    "nest-blackopal-liquidstone-ii-vault": true, // NOPAL — Nest BlackOpal LiquidStone II Vault
    "gate-wrapped-btc": true,               // GTBTC — Gate Wrapped BTC
    "agora-dollar": true,                   // AUSD — AUSD
    "cash-4": true,                         // CASH — CASH
    "tbtc": true,                           // TBTC — tBTC
    "nvidia-xstock": true,                  // NVDAX — NVIDIA xStock
    "apyusd": true,                         // APYUSD — apyUSD
    "hastra-auto": true,                    // AUTO — Hastra AUTO
    "tether-gold-tokens": true,             // XAUT0 — Tether Gold Tokens
    "wrapped-savings-rusd": true,           // WSRUSD — Wrapped Savings rUSD
    "strategy-pp-variable-xstock": true,    // STRCX — Strategy PP Variable xStock
    "circle-xstock": true,                  // CRCLX — Circle xStock
    "allunity-chf": true,                   // CHFAU — AllUnity CHF
    "frax-usd": true,                       // FRXUSD — Frax USD
    "usd-infra": true,                      // USD.INFRA — USD.infra
    "omnibridge-bridged-zcash-solana": true, // ZEC — OmniBridge Bridged Zcash (Solana)
    "sp500-xstock": true,                   // SPYX — SP500 xStock
    "nasdaq-xstock": true,                  // QQQX — Nasdaq xStock
    "spacex-xstocks": true,                 // SPCXX — SpaceX xStock
    "apollo-diversified-credit-securitize-fund": true, // ACRED — Apollo Diversified Credit Securitize Fund
    "microstrategy-xstock": true,           // MSTRX — MicroStrategy xStock
    "wrappedm-by-m0": true,                 // WM — WrappedM by M0
    "tesla-xstock": true,                   // TSLAX — Tesla xStock
    "universal-btc": true,                  // UNIBTC — Universal BTC
    "alphabet-xstock": true,                // GOOGLX — Alphabet xStock
    "matrixdock-gold": true,                // XAUM — Matrixdock Gold
    "ishares-core-s-p-500-etf-ondo-tokenized-etf": true, // IVVON — iShares Core S&P 500 ETF (Ondo Tokenized ETF)
    "ishares-core-s-p-total-us-stock-market-etf-ondo-tokenized-etf": true, // ITOTON — iShares Core S&P Total US Stock Market ETF (Ondo Tokenized ETF)
    "circle-internet-group-ondo-tokenized-stock": true, // CRCLON — Circle Internet Group (Ondo Tokenized Stock)
    "vaneck-treasury-fund": true,           // VBILL — VanEck Treasury Fund
    "dog-go-to-the-moon-rune": true,        // DOG — Dog (Bitcoin)
    "brz": true,                            // BRZ — Brazilian Digital
    "blackrock-daily-reinvestment-stablecoin-reserve-vehicle": true, // BRSRV — BlackRock Daily Reinvestment Stablecoin Reserve Vehicle
    "spdr-s-p-500-etf-ondo-tokenized-etf": true, // SPYON — SPDR S&P 500 ETF (Ondo Tokenized ETF)
    "wrapped-ethereum-sollet": true,        // SOETH — Wrapped Ethereum (Sollet)
    "wormhole-bridged-hype": true,          // HYPE — Wormhole Bridged HYPE
    "ordinals": true,                       // ORDI — ORDI
    "solv-protocol-solvbtc-bbn": true,      // XSOLVBTC — Solv Protocol Staked BTC
    "invesco-qqq-etf-ondo-tokenized-etf": true, // QQQON — Invesco QQQ ETF (Ondo Tokenized ETF)
    "strategy-stretch-preferred-ondo-tokenized": true, // STRCON — Strategy Stretch Preferred (Ondo Tokenized)
    "hex-trust-wrapped-xrp": true,          // WXRP — Hex Trust Wrapped XRP
    "straitsx-xusd": true,                  // XUSD — StraitsX XUSD
    "ondo-high-growth-powered-by-blackrock": true, // BLKGRWON — Ondo High Growth Powered by BlackRock
    "jupusd": true,                         // JUPUSD — JupUSD
    "okx-wrapped-btc": true,                // XBTC — OKX Wrapped BTC
    "usdu": true,                           // USDU — USDu
    "nvidia-ondo-tokenized-stock": true,    // NVDAON — NVIDIA (Ondo Tokenized Stock)
    "anthropic-xstock": true,               // ANTX — Anthropic xStock
    "intel-xstock": true,                   // INTCX — Intel xStock
    "obligate-trade-finance-yield": true,   // OTFY — Obligate Trade Finance Yield
    "tokenised-gbp": true,                  // TGBP — Tokenised GBP
    "ishares-0-3-month-treasury-bond-etf-ondo-tokenized-etf": true, // SGOVON — iShares 0-3 Month Treasury Bond ETF (Ondo Tokenized ETF)
    "micron-technology-ondo-tokenized-stock": true, // MUON — Micron Technology (Ondo Tokenized Stock)
    "sandisk-corporation-xstock": true,     // SNDKX — Sandisk Corporation xStock
    "alphabet-class-a-ondo-tokenized-stock": true, // GOOGLON — Alphabet Class A (Ondo Tokenized Stock)
    "usdpt-western-union": true,            // USDPT — USDPT | Western Union
    "tesla-ondo-tokenized-stock": true,     // TSLAON — Tesla (Ondo Tokenized Stock)
    "paxos-standard": true,                 // USDP — Pax Dollar
    "ishares-silver-trust-ondo-tokenized-stock": true, // SLVON — iShares Silver Trust (Ondo Tokenized Stock)
    "openai-republic-pre-ipo": true,        // PREOPAI — OpenAI (Republic Pre-IPO)
    "ondo-magnificent-7-and-crypto-portfolio": true, // MAG7XON — Ondo Magnificent 7 and Crypto Portfolio
    "ishares-20-year-treasury-bond-etf-ondo-tokenized-etf": true, // TLTON — iShares 20+ Year Treasury Bond ETF (Ondo Tokenized ETF)
    "neuberger-securitize-high-income-tokenized-fund": true, // HINC — Neuberger Securitize High Income Tokenized Fund
    "cad-digital": true,                    // CADD — CAD Digital
    "hims-hers-health-ondo-tokenized-stock": true, // HIMSON — Hims & Hers Health (Ondo Tokenized Stock)
    "hylo-usd": true,                       // HYUSD — Hylo USD
    "ondo-ai-leaders-portfolio": true,      // BRAINON — Ondo AI Leaders Portfolio
    "ishares-core-msci-eafe-etf-ondo-tokenized-etf": true, // IEFAON — iShares Core MSCI EAFE ETF (Ondo Tokenized ETF)
    "anthropic-ondo-tokenized-stock": true, // ANTON — Anthropic (Ondo Tokenized Stock)
    "defi-janus-henderson-anemoy-aaa-clo-fund": true, // DEJAAA — DeFi Janus Henderson Anemoy AAA CLO Fund
    "solana-bridged-trx-solana": true,      // TRX — Solana Bridged TRX (Solana)
    "spacex-ondo-tokenized-stock": true,    // SPCXON — SpaceX (Ondo Tokenized Stock)
    "schuman-europ": true,                  // EUROP — EURØP
    "xsgd": true,                           // XSGD — XSGD
    "ishares-core-us-aggregate-bond-etf-ondo-tokenized-etf": true, // AGGON — iShares Core US Aggregate Bond ETF (Ondo Tokenized ETF)
    "spacex-backpack-securities": true,     // SPCX — SpaceX (Backpack Securities)
    "microstrategy-ondo-tokenized-stock": true, // MSTRON — MicroStrategy (Ondo Tokenized Stock)
    "stable-coin-2": true,                  // SBC — Stable Coin
    "apple-xstock": true,                   // AAPLX — Apple xStock
    "openeden-open-dollar": true,           // USDO — OpenEden OpenDollar
    "ishares-us-equity-factor-rotation-active-etf-ondo-tokenized": true, // DYNFON — iShares US Equity Factor Rotation Active ETF (Ondo Tokenized)
    "spacex-republic-pre-ipo": true,        // PRESPCX — SpaceX (Republic Pre-IPO)
  };

  /*
   * Official CoinGecko categories used as a cross-check panel. CoinGecko's own
   * category market caps cover ALL chains, so they are a market-wide reference
   * to compare against this board's Solana-only numbers — not a substitute.
   * `narrative` links each watched category to the closest board narrative.
   */
  var CATEGORY_WATCHLIST = [
    { id: "solana-meme-coins",          label: "Solana Meme Coins",   narrative: "memecoins" },
    { id: "depin",                      label: "DePIN",               narrative: "depin" },
    { id: "artificial-intelligence",    label: "AI (all chains)",     narrative: "ai" },
    { id: "ai-agents",                  label: "AI Agents",           narrative: "ai" },
    { id: "liquid-staking",             label: "Liquid Staking",      narrative: "liquid-staking" },
    { id: "decentralized-finance-defi", label: "DeFi (all chains)",   narrative: "defi" },
    { id: "gaming",                     label: "Gaming (all chains)", narrative: "gaming" },
    { id: "oracle",                     label: "Oracles",             narrative: "infrastructure" },
  ];

  function narrativeFor(tokenId) {
    if (TOKEN_CASH[tokenId]) return "cash";
    if (TOKEN_REFERENCE[tokenId]) return "reference";
    return TOKEN_NARRATIVES[tokenId] || "other";
  }

  function isCash(tokenId) {
    return TOKEN_CASH[tokenId] === true;
  }

  function isReference(tokenId) {
    return TOKEN_REFERENCE[tokenId] === true;
  }

  var api = {
    NARRATIVES: NARRATIVES,
    CASH_BUCKET: CASH_BUCKET,
    REFERENCE_BUCKET: REFERENCE_BUCKET,
    TOKEN_NARRATIVES: TOKEN_NARRATIVES,
    TOKEN_CASH: TOKEN_CASH,
    TOKEN_REFERENCE: TOKEN_REFERENCE,
    MOVED_TO_OTHER: MOVED_TO_OTHER,
    CATEGORY_WATCHLIST: CATEGORY_WATCHLIST,
    narrativeFor: narrativeFor,
    isCash: isCash,
    isReference: isReference,
  };

  global.SNR_NARRATIVES = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);

