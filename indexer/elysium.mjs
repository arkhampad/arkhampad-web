// Elysium: every token paired with HYPE, from every launchpad (Boxa, ElysPump, Kleos, Uniswap and
// ArkhamPad's own launcher), with its pool, trades, price and holders. Read from the chain itself:
//   - Uniswap v3 style pools: PoolCreated (any factory) where one side is a WHYPE
//   - Uniswap v4 style pools: Initialize (any pool manager) where one side is native HYPE or a WHYPE
//   - trades: the pools' Swap events; holders: every token Transfer
// No library needed (plain JSON-RPC over fetch, BigInt math), so the same code runs on Railway
// (with Postgres, ./elysium-pg.mjs) and in a quick check script (in-memory store).

import { createHash } from "node:crypto";

const T = {
  esLaunched: "0xa7370c651848779d3b2e536c6b4909083cecb62d2aed16dcd4277b8e6dba6014", // EsLauncher Launched(...)
  v3PoolCreated: "0x783cca1c0412dd0d695e784568c96da2e9c22ff989357a2e8b1d9b2b4e6b7118",
  v4Initialize: "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438",
  v3Swap: "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67",
  v4Swap: "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f",
  // PancakeSwap Infinity CL pool managers (Ascend runs on these): different event shapes from Uniswap v4
  clInitialize: "0x426cc62fe6a33a40ba2788c2c87a9c34ee4582b95bc9fa5a7bb7ae70b750b99c",
  clSwap: "0x04206ad2b7c0f463bff3dd4f33c5735b0f2957a351e4f79763a4fa9e775dd237",
  transfer: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
  // Pons V2 (Robinhood Chain): one bonding curve per coin. TokenLaunched(token, curve, deployer indexed; pairToken, launchConfigId, graduationThreshold)
  curveLaunched: "0x8d4aad4953d0ca700d468f3753aa14432d1b35b43ec6409f051fb6aa43a89607",
  // CurveBuy(buyer, recipient indexed; quoteIn, tokensOut, fee, tax) and CurveSell(seller, recipient indexed; tokensIn, quoteOut, fee, tax)
  curveBuy: "0xec36bf571f136799e8dc0b0b8bea4b04d8bd3d43de838aab0d5fc21d4cbfc455",
  curveSell: "0x8113d738abdcb6b38357e9d53a54a7157861a09031b453651f0fe7fe151f59df",
};
const ZERO = "0x0000000000000000000000000000000000000000";
const DEAD = "0x000000000000000000000000000000000000dead";
const SEL = { slot0: "0x3850c7bd", symbol: "0x95d89b41", name: "0x06fdde03", decimals: "0x313ce567", totalSupply: "0x18160ddd", tokenURI: "0x3c130d90" };

/**
 * Launchpads, recognised by the contract a pool was created through (the creating tx's "to") or,
 * failing that, by the pool manager / factory. Known tokens teach the map at run time: once we see
 * which contract made $BOXA, everything else that contract made is "Boxa" too.
 */
export const KNOWN_TOKENS = [
  { prefix: "0xa3c1", suffix: "95d7", launchpad: "Boxa" }, // BOXA
  { prefix: "0x51c3", suffix: "7e7a", launchpad: "Kleos" }, // KLEOS
  { prefix: "0x7a7a", suffix: "c60b", launchpad: "ElysPump" }, // ELYSP
  { prefix: "0xedb9", suffix: "7afa", launchpad: "ElysPump" }, // e/acc
];
export const KNOWN_CONTRACTS = {
  "0x06c63714fbf1f5753017123e2fcfdede4540b2c4": "Boxa", // Boxa's v4 pool manager (shown on boxa.club)
  // makers matched by their coins' logo hosts / own tokens (Nov 4)
  "0x2da68edff4588a77b55a829689c382f2acb39502": "Kleos",
  "0x893217cbf5c054fd6ee56893b313a4b98c4403e4": "Kleos",
  "0x8ca88b12bc89b58034c583f1a5df02f7e67d62e1": "Boxa",
  // Nov 5: 0xa338… is PerpMe's Uniswap v4 factory (listed on perpme.fun/elysium); it was filed under ElysPump
  // by its logo host on Nov 4. ElysPump's own makers are 0xe11c… and 0x5afe….
  "0xa338c80bbec54f3439f6af22d21723226abc48bd": "PerpMe",
  "0x682dc0458815d1f4927d366fa91e645c71024d7b": "PerpMe", // PerpMe's Ramses v3 factory
  "0xe35b622b0d37d57bf3e4d6930a057e58e7ba30be": "PerpMe", // PerpMe's Uniswap v3 factory
  "0xe11cafa5901b0aab51eb78251488400f9e4320cc": "ElysPump",
  "0x5afe876a625a6fe230dd361b9a5bef8e9bea6fe3": "ElysPump",
  // Nov 5: found by their coins (CHAMELEON → montramarkets.xyz; VOLTA → volta.family, 1B supply, burns)
  "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15": "Montra",
  "0x3ab88ddc3cf2a012af88b60828edb4553697e5dc": "Volta",
  "0x5f702244f102183313e1b035fa846632c8b7e49f": "Eleos",
  "0xe954a18cffb3205f9452bd968ef27b9e84e8850d": "Stockium",
  "0x1cb9e9093c940d027c08c63bf7321e146ba0656c": "Elyxa",
  // Nov 7: Mesa v4 (Agora shows the MESA coin 0xd1fe…0197 with the "Mesa v4" badge); its hook is also its maker
  "0xe928f2336051cbd5b9d4531c25eadd13f9a82aec": "Mesa",
  "0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec": "Montra", // Nov 7: second Montra contract (e.g. FULCRUM), Agora lists it as Montra
  // Nov 7: more makers, confirmed on Agora (BRIDGOOR → "Eleos v4", ETF → "ElysPump v4")
  "0x9c73d179b2911e89a4edc47cfd78765990bc6761": "Eleos",
  "0xbacf71bf02b8cfe171853c5ec4a060ba2ac1e0cc": "ElysPump",
  // Nov 12: ElyScreener's own ETH launcher on Robinhood Chain (coins launched from elyscreener.com)
  "0xbfdf97855cae452339811a74789bd167238c7a4a": "ElyScreener",
  // Nov 12: ElyScreener's BNB launcher on BNB Chain
  "0x179cd8a5fa18a75499e5e8a327f0c7e61df55e25": "ElyScreener",
};

/** Runs async jobs, `n` at a time. */
async function pool(jobs, n) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    while (i < jobs.length) await jobs[i++]();
  }));
}
const hex = (n) => "0x" + n.toString(16);
const word = (data, i) => data.slice(2 + i * 64, 2 + (i + 1) * 64);
const uintAt = (data, i) => BigInt("0x" + word(data, i));
const intAt = (data, i, bits = 256) => BigInt.asIntN(bits, BigInt("0x" + word(data, i)));
const addrTopic = (t) => "0x" + t.slice(26).toLowerCase();
const addrWord = (data, i) => "0x" + word(data, i).slice(24).toLowerCase();
const lc = (a) => String(a || "").toLowerCase();

function decodeString(res) {
  if (!res || res === "0x") return "";
  try {
    if (res.length >= 130) {
      const off = Number(BigInt("0x" + res.slice(2, 66)));
      const len = Number(BigInt("0x" + res.slice(2 + off * 2, 2 + off * 2 + 64)));
      const body = res.slice(2 + off * 2 + 64, 2 + off * 2 + 64 + len * 2);
      return Buffer.from(body, "hex").toString("utf8").replace(/\0/g, "").trim();
    }
    return Buffer.from(res.slice(2), "hex").toString("utf8").replace(/\0/g, "").trim(); // bytes32 names
  } catch {
    return "";
  }
}

export const OWN_RPC = "https://arkhampad.com/api/ely-rpc";
// always in the list, whatever ELYSIUM_RPC says
const EXTRA_RPCS = ["https://rpc-live.elysp.com", "https://rpc-live.boxa.club", "https://rpc.ronspad.fun"];

export function makeRpc(urls, log = console.log, plain = false) {
  // our own Cloudflare doorway is always the last backup, so one node blocking us never stops the indexer
  // plain: other chains (BNB, Base) must never fall back to the Elysium nodes
  const list = [...new Set([...String(urls).split(",").map((u) => u.trim()).filter(Boolean), ...(plain ? [] : [...EXTRA_RPCS, OWN_RPC])])];
  let id = 0;
  let at = 0;
  let since = Date.now();
  let main = 0; // the node with the newest head, re-checked every minute (a stuck node still answers, just with old blocks)
  let checked = 0;
  const pickMain = async () => {
    checked = Date.now();
    const heads = await Promise.all(list.map(async (u) => {
      try {
        const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }), signal: AbortSignal.timeout(5_000) });
        const j = await r.json();
        return j.result ? Number(BigInt(j.result)) : -1;
      } catch { return -1; }
    }));
    const best = Math.max(...heads);
    if (best < 0) return;
    const pick = heads.findIndex((h) => h >= best - 2);
    if (pick !== main) log(`rpc: now using ${list[pick]} (heads ${list.map((u, i) => `${new URL(u).host}=${heads[i]}`).join(", ")})`);
    main = pick; at = pick; since = Date.now();
  };
  const rpcOne = async function rpc(method, params = []) {
    let last;
    if (Date.now() - checked > 60_000) await pickMain().catch(() => {});
    // after a fail-over, go back to the main node every 2 minutes
    if (at !== main && Date.now() - since > 120_000) { at = main; since = Date.now(); }
    // a log read gets one round over the nodes (the caller retries with a smaller range right away);
    // other calls get three rounds
    const rounds = method === "eth_getLogs" ? 1 : 3;
    let lagTries = 0;
    for (let i = 0; i < list.length * rounds; i++) {
      const url = list[(at + i) % list.length];
      try {
        const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }), signal: AbortSignal.timeout(method === "eth_getLogs" ? 12_000 : 8_000) });
        const j = await r.json();
        if (j.error) throw new Error(`${method}: ${j.error.message}` + (method === "eth_getLogs" && params[0] ? ` [${params[0].fromBlock}>${params[0].toBlock} ${String((params[0].topics || [])[0] || "").slice(0, 10)} ${String(params[0].address || "").slice(0, 10)}]` : ""));
        if (at !== (at + i) % list.length) since = Date.now();
        at = (at + i) % list.length;
        return j.result;
      } catch (e) {
        last = e;
        // Nov 12 (Robinhood): a node behind the tip answers "invalid block range params" for a range that starts at its
        // head. That is not about the size, so shrinking the range only made the scan crawl (15 blocks per read, 1,200
        // behind). Ask the same node again in a moment (another backend answers), then the next node.
        if (method === "eth_getLogs" && /invalid block range/i.test(e.message)) {
          if (lagTries++ < 3) { await new Promise((r) => setTimeout(r, 400)); i--; }
          continue;
        }
        // a contract call that reverts (token without tokenURI, not a token at all...) answers the same on every node:
        // fail at once instead of walking all nodes three times with waits (that made 2 new pools cost ~75 s)
        if (method === "eth_call" && /revert|invalid opcode|out of gas|abi/i.test(e.message)) throw e;
        // a node that is a few blocks behind says "beyond current head": just ask the next node
        if (/beyond current head|header not found|unknown block/i.test(e.message)) continue;
        // a node that is busy / rate limiting us: the next node (it's not about the range)
        // (BNB's public nodes answer "limit exceeded" and Base's "request limit reached" when they are busy, whatever the range: the next node)
        if (/rate limit|server busy|retry shortly|too many requests|capacity|^[a-zA-Z_]+: limit exceeded|request limit/i.test(e.message)) continue;
        // the range is too big for this node: the caller asks again with a smaller one
        if (/range|too many|limit|exceed/i.test(e.message) && method === "eth_getLogs") throw e;
        if (i % list.length === list.length - 1) await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
    throw last;
  };
  // Many calls in one HTTP request (public nodes count requests, not calls). Returns the raw answers in
  // order (null where one is missing). Throws when no node takes a batch.
  const rawBatch = async (calls) => {
    let last;
    for (let i = 0; i < list.length; i++) {
      const url = list[(at + i) % list.length];
      try {
        const body = calls.map((c, k) => ({ jsonrpc: "2.0", id: k, method: c.method, params: c.params || [] }));
        const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
        const j = await r.json();
        if (!Array.isArray(j)) throw new Error(j?.error?.message || "batch refused");
        const out = new Array(calls.length).fill(null);
        for (const x of j) if (x && x.id >= 0 && x.id < calls.length) out[x.id] = x;
        return out;
      } catch (e) { last = e; }
    }
    throw last;
  };
  // Single calls made at the same moment (a dozen pools being read in parallel, each asking a handful of
  // questions) are sent together, up to 50 in one request; an answer that is an error, or a batch the node
  // refuses, goes through the normal one-call path (with its fail-over), so nothing gets less reliable.
  // Log reads are never batched.
  const BATCHABLE = new Set(["eth_call", "eth_getTransactionByHash", "eth_getBlockByNumber", "eth_getTransactionReceipt"]);
  let queue = [];
  let timer = null;
  let batchOff = 0; // no node took a batch: ask one call at a time for a minute
  const flush = () => {
    timer = null;
    const items = queue; queue = [];
    for (let i = 0; i < items.length; i += 50) {
      const part = items.slice(i, i + 50);
      const single = (x) => rpcOne(x.method, x.params).then(x.resolve, x.reject);
      if (part.length === 1) { single(part[0]); continue; }
      rawBatch(part.map((x) => ({ method: x.method, params: x.params })))
        .then((res) => part.forEach((x, k) => { const r = res[k]; if (r && !r.error && "result" in r) x.resolve(r.result); else single(x); }))
        .catch(() => { batchOff = Date.now() + 60_000; part.forEach(single); });
    }
  };
  const rpc = (method, params = []) => {
    if (!BATCHABLE.has(method) || Date.now() < batchOff) return rpcOne(method, params);
    return new Promise((resolve, reject) => {
      queue.push({ method, params, resolve, reject });
      if (queue.length >= 50) { if (timer) clearTimeout(timer); flush(); } else if (!timer) timer = setTimeout(flush, 4);
    });
  };
  rpc.batch = async (calls) => (await rawBatch(calls)).map((x) => (x && !x.error && x.result != null ? x.result : null));
  return rpc;
}

/** Price of `token` in HYPE from a pool's sqrtPriceX96 (raw units: token1 per token0). */
export function priceFromSqrt(sqrtX96, tokenIs0, decToken = 18, decHype = 18) {
  const s = Number(sqrtX96) / 2 ** 96;
  const p = s * s; // token1 per token0, raw
  if (!(p > 0)) return 0;
  const raw = tokenIs0 ? p : 1 / p;
  return raw * 10 ** (decToken - decHype);
}

/**
 * The indexer. store: { getState(k), setState(k,v), tokens(): Map addr->token, upsertToken(t),
 * addTrades(list), applyTransfers(list), refreshStats(), setMeta(k,v) }.
 * cfg: { rpc, launcher?, startBlock?, step?, log? }
 */
export function makeElysium(cfg, store) {
  const rpc = typeof cfg.rpc === "function" ? cfg.rpc : makeRpc(cfg.rpc, undefined, !!cfg.launcherOnly);
  const log = cfg.log || console.log;
  const step = cfg.step || 1000; // one public node refuses log reads over 1,000 blocks
  let progressLogAt = 0;
  let speedLogAt = 0;
  let spd = { pools: 0, trades: 0, transfers: 0, steps: 0, blocks: 0, nTrades: 0, poolLogs: 0, poolJobs: 0, nPools: 0 };
  let span = step; // blocks per read right now: shrinks when the nodes are busy, grows back after
  const launcher = lc(cfg.launcher);
  // version 2 of the launcher ("25K" fee rules); its coins are ArkhamPad's too
  const launcher2 = lc(cfg.launcher2);
  const isOurs = (maker) => !!maker && ((!!launcher && maker === launcher) || (!!launcher2 && maker === launcher2));
  const symbolCache = new Map(); // address -> symbol ("" when not a token)
  const isHypeWrap = new Map(); // address -> bool (a WHYPE: symbol WHYPE and wraps native)
  // USD stablecoins some launchpads pair with instead of HYPE (Ascend: USDC). Env ELY_USD_QUOTES (comma list).
  // Such a pool's prices and trade sizes are turned into HYPE with the current HYPE price, so every list,
  // chart and stat stays in HYPE.
  const usdQuotes = new Set(String(process.env.ELY_USD_QUOTES || "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^0x[0-9a-f]{40}$/.test(x)));
  // Coins some launchpads pair with another token instead of HYPE (Montra: KNTQ). Env ELY_TOKEN_QUOTES (comma list).
  // A pool with such a token on one side is a coin pool; its prices and trade sizes are turned into HYPE with that
  // token's own HYPE price (taken from its HYPE pool, which is indexed like any other coin).
  const tokenQuotes = new Set(String(process.env.ELY_TOKEN_QUOTES || "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^0x[0-9a-f]{40}$/.test(x)));
  // which side of a pool is the quote: a WHYPE (or a USD quote, for the pool types that allow it) wins, then one of the token quotes
  async function quoteSide(c0, c1, allowUsd) {
    const a = (allowUsd && usdQuotes.has(c0)) || (await hypeWrap(c0)), b = (allowUsd && usdQuotes.has(c1)) || (await hypeWrap(c1));
    if (a && b) return null;
    if (a) return 0;
    if (b) return 1;
    const x = tokenQuotes.has(c0), y = tokenQuotes.has(c1);
    if (x === y) return null; // neither, or both
    return x ? 0 : 1;
  }
  const quoteDec = new Map();
  let usdPerHype = 0;
  async function decOf(a) {
    if (!quoteDec.has(a)) { const d = await call(a, SEL.decimals); quoteDec.set(a, d && d !== "0x" ? Number(BigInt(d)) : 18); }
    return quoteDec.get(a);
  }
  async function hypePerQuote(q) {
    if (tokenQuotes.has(q)) { const p = Number(store.tokens().get(q)?.price_hype); return p > 0 ? p : 0; }
    if (!usdQuotes.has(q)) return 1;
    if (!(usdPerHype > 0)) await hypeUsd();
    return usdPerHype > 0 ? 1 / usdPerHype : 0;
  }
  const txTo = new Map(); // tx hash -> to (who made the pool)
  const txFrom = new Map(); // tx hash -> from (the trader)
  const launchpadOf = new Map(Object.entries(KNOWN_CONTRACTS)); // contract -> name
  if (launcher) launchpadOf.set(launcher, "ArkhamPad");
  if (launcher2) launchpadOf.set(launcher2, "ArkhamPad");
  // ElyScreener's own launcher: its coins are labelled "ElyScreener" and are not counted as ArkhamPad's
  for (const a of String(process.env.ELY_LAUNCHER_ES || "0x11969d62B732d7d2082Cb439Eb2723E8E68e40Fe").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) launchpadOf.set(a, "ElyScreener");
  // Ascend (Elysium's partner launchpad) contracts, so its coins are labelled "Ascend": pool managers and
  // launchpads, comma-separated (testnet addresses until Nov 9, then mainnet's)
  for (const a of String(process.env.ASCEND_CONTRACTS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) launchpadOf.set(a, "Ascend");
  const poolIndex = new Map(); // v3 pool address or v4 "manager:id" -> token address

  const call = (to, data) => rpc("eth_call", [{ to, data }, "latest"]).catch(() => "0x");
  async function symbol(a) {
    if (!symbolCache.has(a)) {
      const v = decodeString(await call(a, SEL.symbol));
      if (!v) return v; // a node that hasn't seen the token yet: don't remember the blank
      symbolCache.set(a, v);
    }
    return symbolCache.get(a);
  }
  async function hypeWrap(a) {
    if (a === ZERO) return true; // v4 native HYPE
    if (!isHypeWrap.has(a)) isHypeWrap.set(a, (cfg.wrapRe || /^W?HYPE$/i).test(await symbol(a)));
    return isHypeWrap.get(a);
  }
  async function txField(map, hash, field) {
    if (!map.has(hash)) {
      // a node a little behind may not have the transaction yet: ask again before giving up (and never
      // remember a miss, or a brand-new ArkhamPad coin would be filed as "not ours")
      let tx = null;
      for (let i = 0; i < 4 && !tx; i++) {
        if (i) await new Promise((r) => setTimeout(r, 1500 * i));
        tx = await rpc("eth_getTransactionByHash", [hash]).catch(() => null);
      }
      if (!tx) return null;
      txTo.set(hash, lc(tx.to));
      txFrom.set(hash, lc(tx.from));
    }
    return map.get(hash);
  }
  const blockTime = new Map();
  // Old blocks (catching up) get their time interpolated inside the scanned window and their trader
  // from the event itself; only recent blocks cost an extra call each.
  let tipNow = 0;
  let win = null; // { from, to, tFrom, tTo }
  const recent = (b) => tipNow - b < (cfg.liveBlocks ?? 300);
  // Who traded. Near the chain tip: the transaction's sender. Further back (catching up after a busy spell)
  // the event's own address saves a lookup per trade, but for a trade through a router that address is the
  // router, not the person: then the sender is looked up anyway (Nov 5: "Your entry" was missing for
  // ArkhamPad trades indexed while the indexer was behind).
  const ROUTERS = new Set([...String(process.env.ELY_ROUTERS || "").split(","), "0xb1eecb952d4853eafcd219c0060218eac6f2150a", lc(cfg.router || "")].map((x) => x.trim().toLowerCase()).filter((x) => /^0x[0-9a-f]{40}$/.test(x)));
  async function traderOf(l) {
    const t1 = l.topics[1] ? addrTopic(l.topics[1]) : null;
    const t2 = l.topics[2] ? addrTopic(l.topics[2]) : null;
    if (recent(Number(l.blockNumber)) || ROUTERS.has(t1) || ROUTERS.has(t2)) return (await txField(txFrom, l.transactionHash, "from")) ?? t2;
    return t2;
  }
  // Near the tip every trade needs its sender and every block its time: ask for them in batches of 50
  // (a few requests instead of hundreds), keep them in the same caches the single calls use.
  async function prefetchLive(logs) {
    if (!rpc.batch || !logs.length) return;
    const txs = new Set(), blks = new Set();
    for (const l of logs) {
      const b = Number(l.blockNumber);
      const t1 = l.topics[1] ? addrTopic(l.topics[1]) : null;
      const t2 = l.topics[2] ? addrTopic(l.topics[2]) : null;
      if ((recent(b) || ROUTERS.has(t1) || ROUTERS.has(t2)) && !txFrom.has(l.transactionHash)) txs.add(l.transactionHash);
      const interp = !recent(b) && win && b >= win.from && b <= win.to && win.to > win.from;
      if (!interp && !blockTime.has(b)) blks.add(b);
    }
    const chunk = (arr) => { const o = []; for (let i = 0; i < arr.length; i += 50) o.push(arr.slice(i, i + 50)); return o; };
    const jobs = [];
    for (const ch of chunk([...txs])) jobs.push(async () => {
      try {
        const res = await rpc.batch(ch.map((h) => ({ method: "eth_getTransactionByHash", params: [h] })));
        ch.forEach((h, i) => { const t = res[i]; if (t && t.from) { txTo.set(h, lc(t.to)); txFrom.set(h, lc(t.from)); } });
      } catch {}
    });
    for (const ch of chunk([...blks])) jobs.push(async () => {
      try {
        const res = await rpc.batch(ch.map((b) => ({ method: "eth_getBlockByNumber", params: [hex(b), false] })));
        ch.forEach((b, i) => { const k = res[i]; if (k && k.timestamp) blockTime.set(b, Number(k.timestamp) * 1000); });
      } catch {}
    });
    await pool(jobs, 4);
  }
  async function timeOf(b) {
    if (!recent(b) && win && b >= win.from && b <= win.to && win.to > win.from) {
      return Math.round(win.tFrom + ((b - win.from) / (win.to - win.from)) * (win.tTo - win.tFrom));
    }
    if (!blockTime.has(b)) {
      const blk = await rpc("eth_getBlockByNumber", [hex(b), false]).catch(() => null);
      blockTime.set(b, blk ? Number(blk.timestamp) * 1000 : Date.now());
      if (blockTime.size > 5000) blockTime.delete(blockTime.keys().next().value);
    }
    return blockTime.get(b);
  }

  /** Picture and description from a token's metadata URI (data: JSON, https or ipfs). Never throws. */
  async function readMeta(uri) {
    if (!uri) return {};
    try {
      let j;
      if (uri.startsWith("data:application/json")) {
        const body = uri.slice(uri.indexOf(",") + 1);
        j = JSON.parse(uri.includes(";base64,") ? Buffer.from(body, "base64").toString("utf8") : decodeURIComponent(body));
      } else if (/^(https?|ipfs):\/\//.test(uri)) {
        const url = uri.replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/");
        const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!r.ok || Number(r.headers.get("content-length") || 0) > 300_000) return {};
        const type = r.headers.get("content-type") || "";
        if (type.startsWith("image/")) return { image: url };
        j = await r.json();
      } else return {};
      let image = typeof j?.image === "string" ? j.image.replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/") : null;
      if (image && !/^(https:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/.test(image)) image = null;
      if (image && image.length > 120_000) image = null;
      const description = typeof j?.description === "string" ? j.description.slice(0, 600) : null;
      return { image, description };
    } catch {
      return {};
    }
  }

  async function tokenInfo(a, fresh = true) {
    let [name, sym, dec, sup, uri] = await Promise.all([call(a, SEL.name), symbol(a), call(a, SEL.decimals), call(a, SEL.totalSupply), call(a, SEL.tokenURI)]);
    // brand-new token on a node that's a few blocks behind: wait and read again
    for (let i = 1; fresh && i <= 3 && !sym && !decodeString(name); i++) {
      await new Promise((r) => setTimeout(r, 2000 * i));
      [name, sym, dec, sup, uri] = await Promise.all([call(a, SEL.name), symbol(a), call(a, SEL.decimals), call(a, SEL.totalSupply), call(a, SEL.tokenURI)]);
    }
    // chains with noTokenUri (Robinhood) only trust a metadata JSON stored inside the coin itself (ElyScreener launcher coins)
    if (cfg.noTokenUri && !decodeString(uri).startsWith("data:application/json")) uri = "0x";
    return {
      name: decodeString(name) || sym || "Unknown",
      symbol: sym || "?",
      decimals: dec && dec !== "0x" ? Number(BigInt(dec)) : 18,
      supply: sup && sup !== "0x" ? BigInt(sup).toString() : "0",
      uri: decodeString(uri) || null,
      ...(await readMeta(decodeString(uri) || null)),
    };
  }

  /**
   * Every 2 minutes: coins from the last 2 days saved without a name or without who made them (read from a
   * node that hadn't caught up yet) are read again, so a new ArkhamPad coin gets its name and its place on
   * the board.
   */
  let repairAt = 0;
  async function repairTokens() {
    if (Date.now() - repairAt < 120_000) return;
    repairAt = Date.now();
    const since = Date.now() - 2 * 86_400_000;
    const todo = [...store.tokens().values()].filter((t) => (t.symbol === "?" || t.name === "Unknown" || !t.maker) && Date.parse(t.created_at || 0) > since).slice(0, 30);
    let fixed = 0;
    for (const t of todo) {
      const info = t.symbol === "?" || t.name === "Unknown" ? await tokenInfo(t.address).catch(() => null) : null;
      const tx = t.created_block ? await rpc("eth_getLogs", [{ fromBlock: hex(Number(t.created_block)), toBlock: hex(Number(t.created_block)), address: t.manager, topics: [[T.v3PoolCreated, T.v4Initialize, T.clInitialize]] }]).catch(() => []) : [];
      const hash = tx.find((l) => (l.topics || []).some((x) => x && x.toLowerCase().includes(t.address.slice(2).toLowerCase())) || (l.topics?.[1] || "").toLowerCase() === String(t.pool).toLowerCase())?.transactionHash;
      const maker = !t.maker && hash ? await txField(txTo, hash, "to") : t.maker;
      const creator = !t.creator && hash ? await txField(txFrom, hash, "from") : t.creator;
      const next = { ...t };
      if (info && info.symbol && info.symbol !== "?") Object.assign(next, info);
      if (maker) { next.maker = maker; next.ours = isOurs(maker); next.launchpad = launchpadFor(maker, t.manager); }
      if (creator) next.creator = creator;
      if (next.symbol !== t.symbol || next.maker !== t.maker || next.creator !== t.creator) { await store.upsertToken(next); fixed++; }
    }
    if (fixed) log(`elysium: repaired ${fixed} new coins (name / maker)`);
  }

  /** Once per start: pictures for tokens indexed before metadata was read. */
  let metaDone = false;
  async function backfillMeta() {
    if (metaDone) return;
    metaDone = true;
    const todo = [...store.tokens().values()].filter((t) => t.uri && t.image == null && !t.metaTried);
    await pool(todo.map((t) => async () => {
      t.metaTried = true;
      const m = await readMeta(t.uri);
      if (m.image || m.description) await store.upsertToken({ ...t, ...m });
    }), 6);
  }

  /**
   * Pictures for coins whose launchpad keeps them off-chain. Public token pages / APIs of Elysium
   * launchpads show each coin's logo; we look it up once (a few coins a minute, politely) and store
   * only the picture's URL. Coins launched on ArkhamPad carry their picture on-chain and skip this.
   */
  const IMG_HOSTS = /^https:\/\/[^"'\s]+\.(?:png|jpe?g|webp|gif)(?:\?[^"'\s]*)?$|^https:\/\/(?:[a-z0-9-]+\.public\.blob\.vercel-storage\.com|stokx\.b-cdn\.net|elysp\.com\/api\/img|elyspump\.com\/api\/img|elysiumpump\.com\/api\/img|ipfs\.[a-z.]+\/ipfs)\//i;
  const imgTried = new Map(); // address -> last try (ms)
  const UA = { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36", accept: "text/html,application/json,*/*" };
  function findImg(v, depth = 0) {
    if (depth > 5 || v == null) return null;
    if (typeof v === "string") return IMG_HOSTS.test(v) && !/\/api\/(share|v1\/card)\//.test(v) ? v : null;
    if (Array.isArray(v)) { for (const x of v) { const r = findImg(x, depth + 1); if (r) return r; } return null; }
    if (typeof v === "object") {
      for (const k of ["image", "imageUrl", "image_url", "logo", "logoUrl", "logo_url", "icon", "avatar", "pfp", "img"]) { const r = findImg(v[k], depth + 1); if (r) return r; }
      for (const x of Object.values(v)) { const r = findImg(x, depth + 1); if (r) return r; }
    }
    return null;
  }
  async function lookupImage(a) {
    try {
      const r = await fetch(`https://ronspad.fun/api/v1/token/${a}`, { headers: UA, signal: AbortSignal.timeout(6000) });
      if (r.ok) { const img = findImg(await r.json()); if (img) return img; }
    } catch {}
    try {
      const r = await fetch(`https://boxa.club/token/${a}`, { headers: UA, signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const html = (await r.text()).slice(0, 2_000_000);
        // the coin's own record: "image":"…" near its address
        const at = html.toLowerCase().indexOf(a);
        const near = at >= 0 ? html.slice(Math.max(0, at - 3000), at + 3000) : html;
        for (const m of near.matchAll(/"(?:image|imageUrl|image_url|logo|icon)\\?"\s*:\s*\\?"(https:[^"\\]+)/g)) if (findImg(m[1])) return m[1];
      }
    } catch {}
    return null;
  }
  /**
   * Launchpad front pages ship their coin list (address + picture URL) in the page and its scripts.
   * We read them every 30 minutes and pair each picture URL with the nearest coin address before it.
   */
  const bulk = new Map(); // address -> image
  let bulkAt = 0;
  async function readBulk() {
    if (Date.now() - bulkAt < 10 * 60_000) return;
    bulkAt = Date.now();
    const known = store.tokens();
    const take = (addr, obj) => {
      const a = String(addr || "").toLowerCase();
      if (!known.has(a) || bulk.has(a)) return;
      const img = findImg(obj);
      if (img && !/\/api\/(share|v1\/card)\//.test(img)) bulk.set(a, img);
    };
    const getJson = async (u) => {
      try {
        const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15_000) });
        if (!r.ok) { log(`elysium: pictures: ${u} answered ${r.status}`); return null; }
        return await r.json();
      } catch (e) { log(`elysium: pictures: ${u} ${String(e.message).slice(0, 60)}`); return null; }
    };
    // 1) token list APIs (address + picture in each record)
    let seen = 0;
    for (let off = 0; off < 3000; off += 100) {
      const j = await getJson(`https://ronspad.fun/api/v1/tokens?limit=100&offset=${off}`);
      const list = j?.tokens ?? [];
      seen += list.length;
      for (const t of list) take(t.address, t);
      if (!list.length || (j?.total && off + list.length >= j.total)) break;
    }
    const afterList = bulk.size;
    const bx = await getJson("https://boxa.club/api/tokens");
    for (const t of bx?.tokens ?? []) take(t.address, t);
    log(`elysium: pictures: list 1 gave ${seen} coins (${afterList} with a picture), list 2 gave ${(bx?.tokens ?? []).length}`);
    // 2) boxa's front page carries every coin's record with a "marketImage": split it by coin address
    try {
      const r = await fetch("https://boxa.club/", { headers: UA, signal: AbortSignal.timeout(15_000) });
      if (r.ok) {
        const html = await r.text();
        const hits = [...html.matchAll(/"address":"(0x[0-9a-fA-F]{40})"/g)].filter((m) => known.has(m[1].toLowerCase()));
        for (let i = 0; i < hits.length; i++) {
          const seg = html.slice(hits[i].index, i + 1 < hits.length ? hits[i + 1].index : hits[i].index + 20_000);
          const img = seg.match(/"(?:marketImage|image|imageUrl|logo)":"(https:[^"]+)"/)?.[1];
          if (img) take(hits[i][1], img);
        }
      } else log(`elysium: pictures: boxa.club answered ${r.status}`);
    } catch {}
    log(`elysium: picture list read, ${bulk.size} coins matched`);
  }

  let imgAt = 0;
  async function backfillImages() {
    if (Date.now() - imgAt < 60_000) return;
    imgAt = Date.now();
    const now = Date.now();
    const todo = [...store.tokens().values()]
      .filter((t) => !t.ours && !t.image && now - (imgTried.get(t.address) || 0) > 6 * 3600_000)
      .sort((x, y) => (y.vol24_hype || 0) - (x.vol24_hype || 0))
      .slice(0, 8);
    await readBulk().catch(() => {});
    // everything the front pages gave us, at once
    let found = 0;
    for (const [a, image] of bulk) {
      const t = store.tokens().get(a);
      // the launchpad's own picture wins over an older guess (e.g. a dead IPFS link from metadata)
      if (t && !t.ours && t.image !== image) { t.image = image; found++; await store.upsertToken({ ...t, image }).catch(() => {}); }
    }
    // Robinhood: many coins keep their picture in tokenURI (ipfs:// or https:// JSON). Read them in bulk, 6 at a time,
    // biggest volume first (the one-by-one list below only does 8 a minute).
    if (cfg.noTokenUri) {
      const need = [...store.tokens().values()]
        .filter((t) => !t.ours && !t.image && now - (imgTried.get("uri" + t.address) || 0) > 6 * 3600_000)
        .sort((x, y) => (y.vol24_hype || 0) - (x.vol24_hype || 0))
        .slice(0, 60);
      await pool(need.map((t) => async () => {
        imgTried.set("uri" + t.address, now);
        const own = await call(t.address, SEL.tokenURI).then((r) => readMeta(decodeString(r))).catch(() => ({}));
        if (own.image) { t.image = own.image; found++; await store.upsertToken({ ...t, image: own.image }).catch(() => {}); }
      }), 6);
    }
    // chains without a launchpad picture source (Robinhood): DexScreener has the picture for coins that have a profile there
    if (cfg.noTokenUri) {
      const need = [...store.tokens().values()]
        .filter((t) => !t.ours && !t.image && now - (imgTried.get("dex" + t.address) || 0) > 3 * 3600_000)
        .sort((x, y) => (y.vol24_hype || 0) - (x.vol24_hype || 0))
        .slice(0, 90);
      for (let i = 0; i < need.length; i += 30) {
        const part = need.slice(i, i + 30);
        part.forEach((t) => imgTried.set("dex" + t.address, now));
        try {
          const r = await fetch(`https://api.dexscreener.com/tokens/v1/${cfg.dexChain || "robinhood"}/${part.map((t) => t.address).join(",")}`, { headers: UA, signal: AbortSignal.timeout(8000) });
          if (!r.ok) continue;
          const arr = await r.json();
          const got = new Map();
          for (const pr of Array.isArray(arr) ? arr : []) {
            const img = pr?.info?.imageUrl;
            const ad = lc(pr?.baseToken?.address);
            if (ad && typeof img === "string" && /^https:\/\//.test(img) && !got.has(ad)) got.set(ad, img);
          }
          for (const t of part) {
            const img = got.get(lc(t.address));
            if (img) { t.image = img; found++; await store.upsertToken({ ...t, image: img }).catch(() => {}); }
          }
        } catch {}
      }
    }
    for (const t of todo) {
      if (t.image) continue;
      imgTried.set(t.address, now);
      // coins that keep their own picture inside tokenURI (ElyScreener launcher)
      const own = await call(t.address, SEL.tokenURI).then((r) => readMeta(decodeString(r))).catch(() => ({}));
      if (own.image) { t.image = own.image; found++; await store.upsertToken({ ...t, image: own.image }).catch(() => {}); continue; }
      const image = await lookupImage(t.address);
      if (image) { t.image = image; found++; await store.upsertToken({ ...t, image }).catch(() => {}); }
    }
    if (todo.length || found) log(`elysium: pictures: ${found} found (${todo.length} looked up one by one)`);
  }

  function launchpadFor(maker, venue) {
    return launchpadOf.get(maker) || launchpadOf.get(venue) || null;
  }

  /**
   * Launchpads whose every coin has its own contract (a bonding curve per coin, which later makes the
   * pool) never repeat a "maker" address, so the address map above can't learn them: their coins fell
   * into "Other". Same pad = same contract code, though. So each maker's code gets a fingerprint; a
   * fingerprint seen on a labelled pad's maker labels every other maker with that code.
   */
  const codeFp = new Map(); // maker address -> fingerprint ("" = not a contract)
  const fpPad = new Map(); // fingerprint -> launchpad
  async function fingerprint(addr) {
    if (!addr || addr === ZERO) return "";
    if (codeFp.has(addr)) return codeFp.get(addr);
    const code = await rpc("eth_getCode", [addr, "latest"]).catch(() => null);
    if (code == null) return ""; // unknown right now: don't cache, ask again later
    const fp = code && code !== "0x" ? createHash("sha256").update(code).digest("hex").slice(0, 32) : "";
    codeFp.set(addr, fp);
    return fp;
  }
  let relabelAt = 0;
  async function relabelOnce() {
    if (Date.now() - relabelAt < 10 * 60_000) return;
    relabelAt = Date.now();
    const all = [...store.tokens().values()];
    // coins made by a launcher we know by address (e.g. ElyScreener's) that were saved before it was known
    for (const t of all) {
      const pad = t.maker && launchpadOf.get(String(t.maker).toLowerCase());
      if (pad && t.launchpad !== pad) { t.launchpad = pad; await store.upsertToken({ ...t, launchpad: pad }).catch(() => {}); }
    }
    // learn: every labelled coin's maker contract teaches its fingerprint
    const learn = all.filter((t) => t.launchpad && t.launchpad !== "Other" && t.maker && t.maker !== t.manager);
    await pool(learn.map((t) => async () => { const fp = await fingerprint(t.maker); if (fp && !fpPad.has(fp)) fpPad.set(fp, t.launchpad); }), 4);
    if (!fpPad.size) return;
    // apply: unlabelled coins whose maker has a known fingerprint
    const todo = all.filter((t) => !t.launchpad && t.maker && t.maker !== t.manager).slice(0, 400);
    let fixed = 0;
    await pool(todo.map((t) => async () => {
      const fp = await fingerprint(t.maker);
      const pad = fp && fpPad.get(fp);
      if (!pad) return;
      launchpadOf.set(t.maker, pad);
      await store.upsertToken({ ...t, launchpad: pad });
      fixed++;
    }), 4);
    if (fixed) log(`elysium: labelled ${fixed} coins by contract fingerprint (${[...new Set([...fpPad.values()])].join(", ")})`);
  }

  // Bonding-curve launchpad (cfg.curve = { factory, launchpad }): each coin has its own curve contract that trades it
  // until it graduates into a Uniswap v4 pool (then addPool takes over). Only coins paired with native ETH are listed.
  const curveCfg = cfg.curve && cfg.curve.factory ? { factory: lc(cfg.curve.factory), launchpad: cfg.curve.launchpad || "Pons", hook: lc(cfg.curve.hook) } : null;
  async function addCurve(l) {
    const token = addrTopic(l.topics[1]);
    const curve = addrTopic(l.topics[2]);
    const deployer = addrTopic(l.topics[3]);
    if (addrWord(l.data, 0) !== ZERO) return; // paired with a token other than ETH: not priced here
    if (store.tokens().get(token)) return;
    const info = await tokenInfo(token);
    const block = Number(l.blockNumber);
    await store.upsertToken({
      address: token,
      ...info,
      venue: "curve",
      pool: curve,
      manager: curve,
      whype: ZERO,
      token_is0: false, // not used for a curve; the column can't be empty
      fee: 100,
      tick_spacing: null,
      hooks: null,
      maker: curveCfg.factory,
      creator: deployer,
      launchpad: curveCfg.launchpad,
      ours: false,
      created_block: block,
      created_at: new Date(await timeOf(block)).toISOString(),
      price_hype: null,
    });
    poolIndex.set(curve, token);
    if (newSink) newSink.push({ token, block });
  }

  async function addPool(p) {
    if (p.hype !== ZERO && !quoteDec.has(p.hype) && !usdQuotes.has(p.hype) && !tokenQuotes.has(p.hype)) quoteDec.set(p.hype, 18); // WHYPE
    // p: { token, hype, venue: 'v3'|'v4', pool, manager, fee, tickSpacing, hooks, tokenIs0, block, tx, sqrt }
    const tokens = store.tokens();
    const known = tokens.get(p.token);
    if (known && known.pool && known.venue !== "curve") return; // first pool wins (the launch pool)
    // a bonding-curve coin (Pons) that just graduated: its first real pool replaces the curve; name, launchpad, maker and birth stay
    const fromCurve = !!known && known.venue === "curve";
    const info = fromCurve ? { name: known.name, symbol: known.symbol, decimals: known.decimals, supply: known.supply, uri: known.uri, image: known.image, description: known.description } : await tokenInfo(p.token, recent(p.block));
    // p.external: a coin that already trades somewhere (listed from a DEX list, no creation transaction to read)
    const maker = fromCurve ? known.maker : p.external ? null : await txField(txTo, p.tx, "to");
    const creator = fromCurve ? known.creator : p.external ? null : await txField(txFrom, p.tx, "from");
    // learn launchpads from known tokens
    for (const k of KNOWN_TOKENS) {
      if (p.token.startsWith(k.prefix) && p.token.endsWith(k.suffix)) {
        if (maker && maker !== p.manager) launchpadOf.set(maker, k.launchpad);
        if (!launchpadOf.has(p.manager)) launchpadOf.set(p.manager, k.launchpad);
      }
    }
    const t = {
      address: p.token,
      ...info,
      venue: p.venue,
      pool: p.pool,
      manager: p.manager,
      whype: p.hype,
      token_is0: p.tokenIs0,
      fee: p.fee,
      tick_spacing: p.tickSpacing,
      hooks: p.hooks || null,
      maker,
      creator,
      launchpad: p.launchpad ? p.launchpad : fromCurve ? known.launchpad : curveCfg && curveCfg.hook && p.hooks && lc(p.hooks) === curveCfg.hook ? curveCfg.launchpad : launchpadFor(maker, p.manager),
      ours: fromCurve ? false : isOurs(maker),
      created_block: fromCurve ? known.created_block : p.block,
      created_at: fromCurve ? known.created_at : p.createdAt ? new Date(p.createdAt).toISOString() : new Date(await timeOf(p.block)).toISOString(),
      price_hype: p.sqrt ? priceFromSqrt(p.sqrt, p.tokenIs0, info.decimals, p.hype === ZERO ? 18 : await decOf(p.hype)) * (await hypePerQuote(p.hype)) : null,
    };
    poolIndex.set(p.venue === "v3" ? p.pool : `${p.manager}:${p.pool}`, p.token);
    await store.upsertToken(t);
    if (newSink && !fromCurve) newSink.push({ token: p.token, block: p.block });
  }

  // only: { factory } = just ArkhamPad's own pool factory (the fast lane), else every launchpad
  async function scanPools(from, to, only) {
    const q = { fromBlock: hex(from), toBlock: hex(to) };
    const pt0 = Date.now();
    const [v3, v4, cl] = only?.logs
      ? [only.logs.v3, only.logs.v4, only.logs.cl]
      : only
      ? [only.factory ? await rpc("eth_getLogs", [{ ...q, address: only.factory, topics: [T.v3PoolCreated] }]) : [], [], []]
      : await Promise.all([rpc("eth_getLogs", [{ ...q, topics: [T.v3PoolCreated] }]), rpc("eth_getLogs", [{ ...q, topics: [T.v4Initialize] }]), rpc("eth_getLogs", [{ ...q, topics: [T.clInitialize] }]).catch(() => [])]);
    // bonding-curve launches (address-filtered: cheap)
    const cv = !only && curveCfg ? await rpc("eth_getLogs", [{ ...q, address: curveCfg.factory, topics: [T.curveLaunched] }]).catch(() => []) : [];
    const pt1 = Date.now();
    if (!only) { spd.poolLogs += pt1 - pt0; spd.nPools += v3.length + v4.length + cl.length + cv.length; }
    const jobs = [];
    for (const l of cv) jobs.push(() => addCurve(l));
    for (const l of v3) jobs.push(async () => {
      const t0 = addrTopic(l.topics[1]);
      const t1 = addrTopic(l.topics[2]);
      const qs = await quoteSide(t0, t1, false);
      if (qs === null) return; // not a token/HYPE pool
      const h0 = qs === 0, h1 = qs === 1;
      const token = h0 ? t1 : t0;
      const pool = addrWord(l.data, 1);
      const slot0 = await call(pool, SEL.slot0);
      const sqrt = slot0 && slot0.length >= 66 ? BigInt("0x" + slot0.slice(2, 66)) : null;
      await addPool({ token, hype: h0 ? t0 : t1, venue: "v3", pool, sqrt, manager: lc(l.address), fee: Number(BigInt(l.topics[3])), tickSpacing: Number(intAt(l.data, 0)), tokenIs0: !h0, block: Number(l.blockNumber), tx: l.transactionHash });
    });
    for (const l of v4) jobs.push(async () => {
      const c0 = addrTopic(l.topics[2]);
      const c1 = addrTopic(l.topics[3]);
      const qs = await quoteSide(c0, c1, false);
      if (qs === null) return;
      const h0 = qs === 0, h1 = qs === 1;
      const token = h0 ? c1 : c0;
      await addPool({ token, hype: h0 ? c0 : c1, venue: "v4", pool: l.topics[1].toLowerCase(), manager: lc(l.address), fee: Number(uintAt(l.data, 0)), tickSpacing: Number(intAt(l.data, 1)), hooks: addrWord(l.data, 2), sqrt: uintAt(l.data, 3), tokenIs0: !h0, block: Number(l.blockNumber), tx: l.transactionHash });
    });
    // PancakeSwap Infinity CL: data = hooks, fee, parameters (tick spacing in bits 16..39), sqrtPriceX96, tick
    for (const l of cl) jobs.push(async () => {
      const c0 = addrTopic(l.topics[2]);
      const c1 = addrTopic(l.topics[3]);
      const qs = await quoteSide(c0, c1, true);
      if (qs === null) return;
      const h0 = qs === 0, h1 = qs === 1;
      const token = h0 ? c1 : c0;
      const params = uintAt(l.data, 2);
      const spacing = Number(BigInt.asIntN(24, (params >> 16n) & 0xffffffn));
      await addPool({ token, hype: h0 ? c0 : c1, venue: "cl", pool: l.topics[1].toLowerCase(), manager: lc(l.address), fee: Number(uintAt(l.data, 1)), tickSpacing: spacing, hooks: addrWord(l.data, 0), sqrt: uintAt(l.data, 3), tokenIs0: !h0, block: Number(l.blockNumber), tx: l.transactionHash });
    });
    // WHYPE symbols first (shared by many pools), then the pools in parallel
    const timed = jobs.map((j) => async () => { const t0 = Date.now(); try { return await j(); } finally { const d = Date.now() - t0; if (d > 8000) log(`elysium: slow pool job ${d} ms`); } });
    await pool(timed, Number(process.env.ELY_POOL_CONC || 40));
    if (!only) spd.poolJobs += Date.now() - pt1;
  }

  // only: { pools } = just these v3 pools (ArkhamPad's, the fast lane), else every pool on the chain
  // public nodes allow only a few addresses per eth_getLogs (Base: 10): read long address lists in small groups
  const logsIn = async (q, addrs, topics) => { const out = []; for (let i = 0; i < addrs.length; i += 8) out.push(...(await rpc("eth_getLogs", [{ ...q, address: addrs.slice(i, i + 8), topics }]))); return out; };
  async function scanTrades(from, to, only) {
    const q = { fromBlock: hex(from), toBlock: hex(to) };
    if (only && !only.pools.length && !(only.v4 && only.v4.length)) return 0;
    // only.v4: [{ manager, ids }] = just these v4 pools (Base: coins listed from outside)
    const [v3, v4, cl] = only
      ? [only.pools.length ? await logsIn(q, only.pools, [T.v3Swap]) : [], (await Promise.all((only.v4 || []).map((g) => rpc("eth_getLogs", [{ ...q, address: g.manager, topics: [T.v4Swap, g.ids] }])))).flat(), []]
      : await Promise.all([rpc("eth_getLogs", [{ ...q, topics: [T.v3Swap] }]), rpc("eth_getLogs", [{ ...q, topics: [T.v4Swap] }]), rpc("eth_getLogs", [{ ...q, topics: [T.clSwap] }]).catch(() => [])]);
    const tokens = store.tokens();
    await prefetchLive([...v3.filter((l) => poolIndex.has(lc(l.address))), ...v4.concat(cl).filter((l) => l.topics[1] && poolIndex.has(`${lc(l.address)}:${l.topics[1].toLowerCase()}`))]);
    const out = [];
    const add = async (l, token, tokenDelta, hypeDelta, sqrt, userSideNegativeIsPaid) => {
      const t = tokens.get(token);
      if (!t) return;
      // v3 amounts are the pool's side (positive = pool received); v4 the swapper's side (negative = paid)
      const sold = userSideNegativeIsPaid ? tokenDelta < 0n : tokenDelta > 0n;
      const abs = (x) => (x < 0n ? -x : x);
      const q = t.whype || ZERO;
      const qDec = q === ZERO ? 18 : await decOf(q);
      const toHype = await hypePerQuote(q);
      const hype = (Number(abs(hypeDelta)) / 10 ** qDec) * toHype;
      const amount = Number(abs(tokenDelta)) / 10 ** (t.decimals ?? 18);
      if (!(hype > 0) || !(amount > 0)) return;
      out.push({
        token,
        tx: l.transactionHash,
        log_index: Number(l.logIndex),
        block: Number(l.blockNumber),
        at: new Date(await timeOf(Number(l.blockNumber))).toISOString(),
        side: sold ? "sell" : "buy",
        hype,
        amount,
        price_hype: priceFromSqrt(sqrt, t.token_is0, t.decimals ?? 18, qDec) * toHype,
        trader: await traderOf(l),
      });
    };
    const jobs = [];
    for (const l of v3) {
      const token = poolIndex.get(lc(l.address));
      if (!token) continue;
      const t = tokens.get(token);
      const a0 = intAt(l.data, 0);
      const a1 = intAt(l.data, 1);
      jobs.push(() => add(l, token, t.token_is0 ? a0 : a1, t.token_is0 ? a1 : a0, uintAt(l.data, 2), false));
    }
    for (const l of v4) {
      const token = poolIndex.get(`${lc(l.address)}:${l.topics[1].toLowerCase()}`);
      if (!token) continue;
      const t = tokens.get(token);
      const a0 = intAt(l.data, 0);
      const a1 = intAt(l.data, 1);
      jobs.push(() => add(l, token, t.token_is0 ? a0 : a1, t.token_is0 ? a1 : a0, uintAt(l.data, 2), true));
    }
    // CL swaps: same first three words as v4 (amount0, amount1, sqrtPriceX96), swapper's side like v4
    for (const l of cl) {
      const token = poolIndex.get(`${lc(l.address)}:${l.topics[1].toLowerCase()}`);
      if (!token) continue;
      const t = tokens.get(token);
      const a0 = intAt(l.data, 0);
      const a1 = intAt(l.data, 1);
      jobs.push(() => add(l, token, t.token_is0 ? a0 : a1, t.token_is0 ? a1 : a0, uintAt(l.data, 2), true));
    }
    // bonding-curve trades: price = what the curve actually received per coin (fee and snipe tax taken off a buy / added to a sell)
    if (!only && curveCfg) {
      const cvl = await rpc("eth_getLogs", [{ ...q, topics: [[T.curveBuy, T.curveSell]] }]).catch(() => []);
      await prefetchLive(cvl.filter((l) => poolIndex.has(lc(l.address))));
      for (const l of cvl) {
        const token = poolIndex.get(lc(l.address));
        if (!token) continue;
        const t = tokens.get(token);
        if (!t || t.venue !== "curve") continue;
        const buy = l.topics[0] === T.curveBuy;
        // CurveBuy data: quoteIn, tokensOut, fee, tax. CurveSell data: tokensIn, quoteOut, fee, tax.
        const a = uintAt(l.data, 0), b = uintAt(l.data, 1), fee = uintAt(l.data, 2), tax = uintAt(l.data, 3);
        const net = buy ? Number(a - fee - tax) / 1e18 : Number(b + fee + tax) / 1e18;
        const amount = Number(buy ? b : a) / 10 ** (t.decimals ?? 18);
        if (!(net > 0) || !(amount > 0)) continue;
        jobs.push(async () => {
          out.push({
            token,
            tx: l.transactionHash,
            log_index: Number(l.logIndex),
            block: Number(l.blockNumber),
            at: new Date(await timeOf(Number(l.blockNumber))).toISOString(),
            side: buy ? "buy" : "sell",
            hype: net,
            amount,
            price_hype: net / amount,
            trader: await traderOf(l),
          });
        });
      }
    }
    await pool(jobs, 16);
    out.sort((a, b) => a.block - b.block || a.log_index - b.log_index);
    if (out.length) await store.addTrades(out);
    return out.length;
  }

  // Balances are added up, so each transfer must be counted exactly once: once the fast lane runs, it
  // alone counts ArkhamPad coins' transfers and the full scan skips them.
  let fastOn = false;
  let newSink = null; // while a skipped stretch is filled in: the coins found there (they were unknown to the live scan)
  // coins the fast lane follows: ArkhamPad's own and ElyScreener-launched ones (not "ours" for stats)
  const extPads = new Set(cfg.extLaunchpads || []); // coins listed from outside (Base: Uniswap v3, Aerodrome): trades only, no holder scan
  const inFast = (t) => !!t && (t.ours || t.launchpad === "ElyScreener" || extPads.has(t.launchpad));
  async function scanTransfers(from, to, only, pick) {
    if (only && !only.tokens.length) return 0;
    const logs = only ? await logsIn({ fromBlock: hex(from), toBlock: hex(to) }, only.tokens, [T.transfer]) : await rpc("eth_getLogs", [{ fromBlock: hex(from), toBlock: hex(to), topics: [T.transfer] }]);
    const tokens = store.tokens();
    const list = [];
    for (const l of logs) {
      const token = lc(l.address);
      if (!tokens.has(token) || l.topics.length < 3) continue;
      if (pick && !pick(token)) continue;
      if (!only && fastOn && inFast(tokens.get(token))) continue;
      list.push({ token, from: addrTopic(l.topics[1]), to: addrTopic(l.topics[2]), value: BigInt(l.data === "0x" ? 0 : l.data).toString() });
    }
    if (list.length) await store.applyTransfers(list);
    return list.length;
  }

  // ArkhamPad Genesis badge holders (for the airdrop's 2x): the contract's Transfer logs, own cursor,
  // never allowed to break the trade scan. Env ELY_GENESIS overrides the address.
  const GENESIS = lc(process.env.ELY_GENESIS || "0x43c9234bb8be8e4f5aa03d14ee3d12213ef92562");
  const ZERO = "0x0000000000000000000000000000000000000000";
  let genesisAt = 0;
  async function scanGenesis(tip) {
    if (cfg.noGenesis || !/^0x[0-9a-f]{40}$/.test(GENESIS) || !store.addGenesis) return;
    if (Date.now() - genesisAt < 30_000) return;
    genesisAt = Date.now();
    let last = Number((await store.getState("ely_genesis_block")) ?? (cfg.startBlock ?? 0) - 1);
    let gspan = 2000;
    while (last < tip) {
      const to = Math.min(tip, last + gspan);
      let logs;
      try {
        logs = await rpc("eth_getLogs", [{ fromBlock: hex(last + 1), toBlock: hex(to), address: GENESIS, topics: [T.transfer] }]);
      } catch (e) {
        if (gspan > 50) { gspan = Math.floor(gspan / 2); continue; }
        throw e;
      }
      const add = [], del = [];
      for (const l of logs) {
        if (l.topics.length < 3) continue;
        const from = addrTopic(l.topics[1]), to2 = addrTopic(l.topics[2]);
        if (to2 !== ZERO) add.push(to2);
        if (from !== ZERO) del.push(from);
      }
      if (del.length) await store.delGenesis(del.filter((a) => !add.includes(a)));
      if (add.length) await store.addGenesis([...new Set(add)]);
      last = to;
      await store.setState("ely_genesis_block", last);
    }
  }

  async function hypeUsd() {
    // another chain (Robinhood Chain) brings its own price source for its quote coin (cfg.priceFn)
    if (typeof cfg.priceFn === "function") {
      try { const v = Number(await cfg.priceFn()); if (v > 0) { usdPerHype = v; await store.setMeta("hype_usd", v); } return v || null; } catch { return null; }
    }
    try {
      const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), signal: AbortSignal.timeout(10_000) });
      const j = await r.json();
      const v = Number(j?.HYPE);
      if (v > 0) { usdPerHype = v; await store.setMeta("hype_usd", v); }
      return v;
    } catch {
      return null;
    }
  }

  /** One pass: from the saved block to the chain tip (in steps), then stats. Returns blocks done. */
  async function syncOnce() {
    for (const t of store.tokens().values()) poolIndex.set(t.venue === "v3" || t.venue === "curve" ? t.pool : `${t.manager}:${t.pool}`, t.address);
    let tip = Number(await rpc("eth_blockNumber"));
    tipNow = tip;
    const liveSince = Date.now();
    let last = Number((await store.getState("ely_block")) ?? (cfg.startBlock ?? 0) - 1);
    const startAt = last;
    // Nov 9 (mainnet night): the chain made blocks faster than this scan could read them and the lag grew past
    // an hour, so other launchpads' coins showed stale trades. Far behind: jump to just behind the tip, keep the
    // skipped stretch as a "gap" and fill it in the background (gapPass); the live end is current right away.
    if (tip - last > LAG_MAX) {
      const jumpTo = tip - LIVE_KEEP;
      const gaps = await readGaps();
      const same = gaps.find((g) => g.from === last + 1 && g.cur === g.from);
      if (same) same.to = jumpTo; else gaps.push({ from: last + 1, to: jumpTo, cur: last + 1 });
      await saveGaps(gaps);
      log(`elysium: ${tip - last} blocks behind, skipping ahead to block ${jumpTo}; ${jumpTo - last} blocks are filled in later`);
      last = jumpTo;
      await store.setState("ely_block", last);
    }
    for (;;) {
      // caught up: look at the chain again instead of ending the pass (the rest of the loop, gap filling and
      // stats, takes a minute or more, and the newest trades would wait for all of it); up to 90 s of live reading
      if (last >= tip) {
        if (Date.now() - liveSince > Number(process.env.ELY_LIVE_MS || 90_000)) break;
        const t2 = Number(await rpc("eth_blockNumber"));
        if (t2 - last < 20) break;
        tip = t2; tipNow = t2;
      }
      // near the tip: small steps, so each piece of new trades reaches the database as soon as it is read
      let to = Math.min(tip, last + (tip - last <= 1500 ? Math.min(span, 300) : span));
      if (!recent(to)) {
        const [a, b] = await Promise.all([rpc("eth_getBlockByNumber", [hex(last + 1), false]), rpc("eth_getBlockByNumber", [hex(to), false])]);
        win = { from: last + 1, to, tFrom: Number(a.timestamp) * 1000, tTo: Number(b.timestamp) * 1000 };
      }
      try {
        const m0 = Date.now();
        await scanPools(last + 1, to);
        const m1 = Date.now();
        const nTr = await scanTrades(last + 1, to);
        const m2 = Date.now();
        await scanTransfers(last + 1, to);
        const m3 = Date.now();
        spd.pools += m1 - m0; spd.trades += m2 - m1; spd.transfers += m3 - m2; spd.steps++; spd.blocks += to - last; spd.nTrades += nTr || 0;
      } catch (e) {
        // Oct 31: the chain got busy, every 2,000-block read was refused or timed out and the indexer
        // stood still for hours. Now a failed read is retried right away with half the blocks (down to
        // 10), and the size grows back once reads go through again.
        if (span > 10) {
          span = Math.max(10, Math.floor(span / 2));
          log(`elysium: reading ${span} blocks at a time (${e.message})`);
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        throw e;
      }
      if (span < step) span = Math.min(step, Math.ceil(span * 1.5));
      last = to;
      await store.setState("ely_block", last);
      // while catching up, one line a minute so the logs show it moving
      // once a minute: how fast the scan is and where the time goes (so a slow spell can be traced)
      if (Date.now() - speedLogAt > 60_000) { speedLogAt = Date.now(); log(`elysium: speed: ${spd.blocks} blocks, ${spd.nTrades} trades in ${spd.steps} steps; pools ${spd.pools} ms (${spd.nPools} new, log reads ${spd.poolLogs} ms, per-pool work ${spd.poolJobs} ms), trades ${spd.trades} ms, transfers ${spd.transfers} ms; ${tip - last} behind`); spd = { pools: 0, trades: 0, transfers: 0, steps: 0, blocks: 0, nTrades: 0, poolLogs: 0, poolJobs: 0, nPools: 0 }; }
      if (tip - last > 50 && Date.now() - progressLogAt > 60_000) { progressLogAt = Date.now(); log(`elysium: catching up, block ${last} of ${tip} (${tip - last} to go, ${span} per read)`); }
      if (cfg.progress) log(`elysium: block ${last}/${tip}, ${store.tokens().size} tokens`);
    }
    return last - startAt;
  }

  // ---------------------------------------------------------------- skipped stretches ("gaps")
  const LAG_MAX = Number(process.env.ELY_LAG_MAX || 6000); // blocks behind the tip before the scan skips ahead
  const LIVE_KEEP = Number(process.env.ELY_LIVE_KEEP || 1500); // blocks left to the normal scan after a skip
  const readGaps = async () => { try { return JSON.parse((await store.getState("ely_gaps")) || "[]"); } catch { return []; } };
  const saveGaps = (g) => store.setState("ely_gaps", JSON.stringify(g));
  let gapSpan = 500;
  async function setWin(from, to) {
    if (recent(to) || to <= from) { win = null; return; }
    const [a, b] = await Promise.all([rpc("eth_getBlockByNumber", [hex(from), false]), rpc("eth_getBlockByNumber", [hex(to), false])]);
    win = { from, to, tFrom: Number(a.timestamp) * 1000, tTo: Number(b.timestamp) * 1000 };
  }
  /**
   * Fills the skipped stretches, oldest first, for at most `budgetMs` per call (the live scan goes first).
   * Pools, trades and transfers of each piece are read once. Coins created inside the gap were unknown while
   * the live part was scanned, so when a gap is done its live part is read again for them: trades again
   * (rows are written once, repeats are ignored) and transfers only for those coins (balances are added up).
   */
  // Pools created before a token quote was configured (Montra's KNTQ pairs) are found once, by asking for just the pool
  // logs that have the quote on one side (cheap: a handful of pools, not 7 a second). The nodes allow ~1000 blocks per
  // log read, so it walks back in 1000-block pieces, a few at a time, and remembers how far it got (a restart carries on).
  // It is only marked done when every piece was read.
  let bfBusy = false;
  async function quoteBackfill() {
    if (!tokenQuotes.size || bfBusy) return;
    bfBusy = true; try { await quoteBackfill1(); } finally { bfBusy = false; }
  }
  async function quoteBackfill1() {
    const key = [...tokenQuotes].sort().join(",");
    if ((await store.getState("ely_quote_bf")) === key) return;
    const tip = Number(await rpc("eth_blockNumber"));
    const back = Number(process.env.ELY_QUOTE_BACK || 1_200_000), span = Number(process.env.ELY_QUOTE_SPAN || 1000);
    const saved = JSON.parse((await store.getState("ely_quote_bf_cur")) || "null");
    let next = saved && saved.key === key ? saved.next : Math.max(0, tip - back);
    log(`elysium: quote backfill starts for ${key} at block ${next} (tip ${tip})`);
    const pad = (a) => "0x" + "0".repeat(24) + a.slice(2);
    let found = 0, failed = 0;
    const piece = async (from) => {
      const to = Math.min(tip, from + span - 1), q = { fromBlock: hex(from), toBlock: hex(to) };
      const logs = { v3: [], v4: [], cl: [] };
      for (const a of tokenQuotes) {
        const p = pad(a);
        const get = async (topics) => { try { return await rpc("eth_getLogs", [{ ...q, topics }]); } catch (e) { failed++; if (failed <= 3) log(`elysium: quote backfill ${from}: ${e.message}`); return []; } };
        // v3 PoolCreated(token0, token1, fee), v4/CL Initialize(id, currency0, currency1): the quote on either side
        const r = await Promise.all([get([T.v3PoolCreated, p]), get([[T.v3PoolCreated, T.v4Initialize, T.clInitialize], null, p]), get([[T.v4Initialize, T.clInitialize], null, null, p])]);
        for (const l of [...r[0], ...r[1], ...r[2]]) { const t0 = l.topics[0]; (t0 === T.v3PoolCreated ? logs.v3 : t0 === T.v4Initialize ? logs.v4 : logs.cl).push(l); }
      }
      const n = logs.v3.length + logs.v4.length + logs.cl.length; found += n;
      if (n) { await setWin(from, to); try { await scanPools(from, to, { logs }); } finally { win = null; } }
    };
    for (let from = next; from <= tip;) {
      const batch = []; for (let k = 0; k < 4 && from <= tip; k++, from += span) batch.push(from);
      const f0 = failed; await Promise.all(batch.map(piece));
      if (failed > f0) { log(`elysium: quote backfill paused (${failed} reads failed), will retry`); return; }
      await store.setState("ely_quote_bf_cur", JSON.stringify({ key, next: from }));
    }
    await store.setState("ely_quote_bf", key);
    log(`elysium: quote backfill done, ${found} pools paired with ${[...tokenQuotes].join(",")}`);
  }
  async function gapPass(budgetMs) {
    const t0 = Date.now();
    let gaps = await readGaps();
    while (gaps.length && Date.now() - t0 < budgetMs) {
      const g = gaps[0];
      const newToks = new Set(JSON.parse((await store.getState("ely_gap_new")) || "[]"));
      if (g.cur <= g.to) {
        const from = g.cur, to = Math.min(g.to, from + gapSpan - 1);
        newSink = [];
        try {
          await setWin(from, to);
          await scanPools(from, to);
          await scanTrades(from, to);
          // a history backfill (g.back) overlaps stretches that were already read live: count transfers only for coins found inside it
          await scanTransfers(from, to, undefined, g.back ? (tk) => newToks.has(tk) || newSink.some((x) => x.token === tk) : undefined);
        } catch (e) {
          newSink = null;
          if (gapSpan > 20) { gapSpan = Math.max(20, Math.floor(gapSpan / 2)); log(`elysium: gap reading ${gapSpan} blocks (${e.message})`); continue; }
          // a piece that still fails at the smallest size: try it a few times, then step over it so the backfill never stands still
          gapFails[from] = (gapFails[from] || 0) + 1;
          if (gapFails[from] < 4) throw e;
          log(`elysium: gap piece ${from}-${to} skipped after 4 tries (${e.message})`);
          g.cur = to + 1; await saveGaps(gaps); continue;
        }
        for (const x of newSink) if (x.block >= from && x.block <= to) newToks.add(x.token);
        newSink = null;
        if (gapSpan < 500) gapSpan = Math.min(500, Math.ceil(gapSpan * 1.5));
        g.cur = to + 1;
        await store.setState("ely_gap_new", JSON.stringify([...newToks]));
        await saveGaps(gaps);
      } else {
        const liveFrom = g.to + 1;
        const liveEnd = gaps[1] ? gaps[1].from - 1 : Number((await store.getState("ely_block")) ?? g.to);
        for (let a = liveFrom; a <= liveEnd; a += 500) {
          const b = Math.min(liveEnd, a + 499);
          await setWin(a, b);
          await scanTrades(a, b);
          if (newToks.size) await scanTransfers(a, b, undefined, (t) => newToks.has(t));
        }
        gaps.shift();
        await saveGaps(gaps);
        await store.setState("ely_gap_new", "[]");
        log(`elysium: skipped stretch ${g.from}-${g.to} filled in (${newToks.size} coins found there); ${gaps.length} left`);
      }
      if (!gaps.length) break;
    }
    if (gaps.length && Date.now() - gapLogAt > 5 * 60_000) { gapLogAt = Date.now(); log(`elysium: filling skipped blocks: ${gaps.reduce((n, g) => n + Math.max(0, g.to - g.cur + 1), 0)} left in ${gaps.length} stretch(es)`); }
  }
  let gapLogAt = 0;
  const gapFails = {};

  let statsAt = 0;
  let pageStatsAt = 0;

  // ---------------------------------------------------------------- fast lane: ArkhamPad's own coins
  // Oct 31: the chain got busy and the public nodes refused the full scan (every swap of every pool), so
  // for hours nothing new showed on the site, ArkhamPad's own coins included. This lane reads only our
  // factory, our pools and our coins: tiny reads the nodes answer even when busy, every 2 seconds. A coin
  // launched here shows up with its trades and holders within seconds, however far the full scan lags.
  const factoryOf = () => cfg.factory || [...store.tokens().values()].find((t) => t.ours && t.venue === "v3" && t.manager)?.manager || null;
  let fastSpan = 1000;
  let esChecked = false;
  let esStart = 0;
  const esFlagged = new Set();
  let fastLogAt = 0;
  async function fastOnce() {
    const tip = Number(await rpc("eth_blockNumber"));
    if (tip > tipNow) tipNow = tip;
    let last = Number((await store.getState("ely_fast_block")) ?? (await store.getState("ely_block")) ?? -1);
    if (last < 0) return;
    fastOn = true;
    // ElyScreener coins joined the fast lane later: read each one's history once (flag per coin), so its
    // first buy and holders are counted exactly once even though the full scan now skips them.
    const esToks = () => [...store.tokens().values()].filter((t) => t.launchpad === "ElyScreener" && t.venue === "v3" && t.pool);
    if (!esChecked) {
      esChecked = true;
      esStart = last;
      for (const t of esToks()) {
        const key = `es_bf_${t.address}`;
        if (await store.getState(key)) { esFlagged.add(t.address); continue; }
        let from = Number(t.created_block || last + 1);
        while (from <= last) {
          const to = Math.min(last, from + 199);
          await scanTrades(from, to, { pools: [t.pool] });
          await scanTransfers(from, to, { tokens: [t.address] });
          from = to + 1;
        }
        await store.setState(key, 1);
        esFlagged.add(t.address);
        log(`elysium: backfilled ElyScreener coin ${t.symbol || t.address}`);
      }
    }
    while (last < tip) {
      const to = Math.min(tip, last + fastSpan);
      try {
        if (cfg.launcherOnly) {
          // BNB Chain: far too many pools to read them all. Only the pools ElyScreener's launcher made: its Launched
          // events (address-filtered, tiny), then the factory's PoolCreated log of that very block, kept for that pool.
          const ll = await rpc("eth_getLogs", [{ fromBlock: hex(last + 1), toBlock: hex(to), address: lc(cfg.esLauncher), topics: [T.esLaunched] }]);
          const v3 = [];
          for (const b of [...new Set(ll.map((l) => l.blockNumber))]) {
            const pools = new Set(ll.filter((l) => l.blockNumber === b).map((l) => addrWord(l.data, 0)));
            const pc = await rpc("eth_getLogs", [{ fromBlock: b, toBlock: b, address: cfg.factory, topics: [T.v3PoolCreated] }]);
            for (const l of pc) if (pools.has(addrWord(l.data, 1))) v3.push(l);
          }
          if (v3.length) await scanPools(last + 1, to, { logs: { v3, v4: [], cl: [] } });
        } else await scanPools(last + 1, to, { factory: factoryOf() });
        const ours = [...store.tokens().values()].filter((t) => inFast(t) && t.venue === "v3" && t.pool);
        const v4g = new Map();
        for (const t of store.tokens().values()) if (inFast(t) && t.venue === "v4" && t.pool && t.manager) (v4g.get(t.manager) || v4g.set(t.manager, []).get(t.manager)).push(t.pool);
        await scanTrades(last + 1, to, { pools: ours.map((t) => t.pool), v4: [...v4g].map(([manager, ids]) => ({ manager, ids })) });
        await scanTransfers(last + 1, to, { tokens: ours.filter((t) => !extPads.has(t.launchpad)).map((t) => t.address) });
        // pictures and descriptions of new coins (normally filled after a full scan, which may be lagging)
        backfillMeta().catch(() => {});
      } catch (e) {
        if (fastSpan > 20) { fastSpan = Math.max(20, Math.floor(fastSpan / 2)); log(`elysium: fast lane reading ${fastSpan} blocks (${e.message})`); await new Promise((r) => setTimeout(r, 300)); continue; }
        throw e;
      }
      if (fastSpan < 1000) fastSpan = Math.min(1000, Math.ceil(fastSpan * 1.5));
      last = to;
      await store.setState("ely_fast_block", last);
      for (const t of esToks()) if (!esFlagged.has(t.address) && Number(t.created_block || 0) > esStart) { esFlagged.add(t.address); await store.setState(`es_bf_${t.address}`, 1); }
      if (tip - last > 30 && Date.now() - fastLogAt > 60_000) { fastLogAt = Date.now(); log(`elysium: fast lane at block ${last} of ${tip}`); }
    }
    if (Date.now() - fastLogAt > 10 * 60_000) { fastLogAt = Date.now(); log(`elysium: fast lane up to date (block ${last})`); }
    scanGenesis(tip).catch((e) => log(`elysium: genesis ${e.message}`));
    // the lists' numbers (market cap, volume, holders) can't wait for the full scan either
    if (Date.now() - statsAt > 60_000) {
      statsAt = Date.now();
      await hypeUsd();
      await store.refreshStats();
    }
  }
  async function fastLoop() {
    log("elysium: fast lane for ArkhamPad coins on");
    for (;;) {
      try { await fastOnce(); } catch (e) { log(`elysium: fast lane ${e.message}`); await new Promise((r) => setTimeout(r, 5000)); }
      await new Promise((r) => setTimeout(r, cfg.fastMs || 2000)); // Base / BNB: a slower beat keeps a keyed RPC inside its free quota
    }
  }
  // Watchdog: the saved block must keep moving (or be at the chain tip). If it hasn't for 10 minutes,
  // the process exits and Railway starts it fresh (Oct 31: it stood still for 3 hours, unnoticed).
  let movedAt = Date.now();
  let seen = -1;
  const STUCK_MS = 10 * 60_000;
  // Nov 14: the full scan stood still for 3 hours while the fast lane kept moving, so the check below never fired and every
  // other launchpad's coins (Montra, fomo...) showed old prices and flat charts. The full scan gets its own check.
  let scanSeen = -1, scanMovedAt = Date.now();
  const startWatch = () => { const watch = setInterval(async () => {
    try {
      const sb = Number((await store.getState("ely_block")) ?? -1);
      if (sb !== scanSeen) { scanSeen = sb; scanMovedAt = Date.now(); }
      else if (tipNow && tipNow - sb > 600 && Date.now() - scanMovedAt > 8 * 60_000) {
        log(`elysium: WATCHDOG full scan stuck at block ${sb} for ${Math.round((Date.now() - scanMovedAt) / 60_000)} min (tip ${tipNow}); restarting`);
        clearInterval(watch); setTimeout(() => process.exit(1), 500); return;
      }
    } catch {}
    try {
      // either lane moving counts (the full scan may crawl on a busy chain while ours keeps up)
      const at = Number((await store.getState("ely_block")) ?? -1) + Number((await store.getState("ely_fast_block")) ?? 0) * 1e9;
      const fast = Number((await store.getState("ely_fast_block")) ?? -1);
      if (at !== seen || (tipNow && (fast >= tipNow - 50))) { seen = at; movedAt = Date.now(); return; }
    } catch {}
    if (Date.now() - movedAt > STUCK_MS) {
      log(`elysium: WATCHDOG no progress for ${Math.round((Date.now() - movedAt) / 60_000)} min (tip ${tipNow}); restarting`);
      clearInterval(watch);
      setTimeout(() => process.exit(1), 500);
    }
  }, 60_000); };
  async function loop() {
    log(cfg.launcherOnly ? `elysium: indexing only ${cfg.esLauncher} coins` : `elysium: indexing every HYPE pair (launcher ${launcher || "not set"})`);
    startWatch();
    if (launcher || cfg.launcherOnly) fastLoop();
    if (cfg.launcherOnly) {
      // no full scan: the side jobs (pictures, labels, details) run on a timer instead
      for (;;) {
        try { backfillMeta().catch(() => {}); backfillImages().catch(() => {}); relabelOnce().catch(() => {}); } catch {}
        await new Promise((r) => setTimeout(r, 60_000));
      }
    }
    if (tokenQuotes.size) { const bf = () => quoteBackfill().catch((e) => log(`elysium: quote backfill: ${e.message}`)); bf(); setInterval(bf, 300_000); }
    for (;;) {
      try {
        const n = await syncOnce();
        await gapPass(Number(process.env.ELY_GAP_BUDGET_MS || 30_000)).catch((e) => log(`elysium: gap ${e.message}`));
        backfillMeta().catch(() => {});
        backfillImages().catch(() => {});
        repairTokens().catch((e) => log(`elysium: repair ${e.message}`));
        relabelOnce().catch((e) => log(`elysium: relabel ${e.message}`));
        // list stats once a minute (each run reads the database; keeps Supabase disk use low)
        if (Date.now() - statsAt > 60_000) {
          statsAt = Date.now();
          await hypeUsd();
          await store.refreshStats();
        }
        if (store.saveStats && Date.now() - pageStatsAt > 5 * 60_000) {
          pageStatsAt = Date.now();
          await store.saveStats().catch((e) => log(`elysium: stats ${e.message}`));
        }
        if (n > 500) log(`elysium: ${n} blocks, ${store.tokens().size} tokens`);
      } catch (e) {
        log(`elysium: ${e.message}`);
        await new Promise((r) => setTimeout(r, 10_000));
      }
      await new Promise((r) => setTimeout(r, cfg.pollMs || 3000));
    }
  }

  return { syncOnce, loop, hypeUsd, launchpadOf, addExternal: (p) => addPool({ ...p, external: true }), backfillPool: (t, from, to) => scanTrades(from, to, t.venue === "v4" ? { pools: [], v4: [{ manager: t.manager, ids: [t.pool] }] } : { pools: [t.pool] }), rpc };
}
