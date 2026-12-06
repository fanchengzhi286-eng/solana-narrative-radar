// Copy this file to `config.js` and paste in your own CoinGecko API key.
//
//   cp config.example.js config.js
//
// `config.js` is listed in .gitignore — never commit a real key.
// Get a key at https://www.coingecko.com/en/api (a free Demo key works too:
// for a Demo key, the app automatically uses the public API host and the
// `x-cg-demo-api-key` header; Pro/Analyst keys use pro-api.coingecko.com).
window.SNR_CONFIG = {
  // Starts with "CG-" for both Demo and Pro/Analyst keys.
  COINGECKO_API_KEY: "CG-your-key-here",

  // Optional: "pro" (the default) or "demo". If left empty, the app
  // assumes a Pro/Analyst key and uses the Pro host — there is no
  // auto-detection and no fallback between hosts, so set "demo"
  // explicitly when using a free Demo key.
  COINGECKO_API_PLAN: "",
};
