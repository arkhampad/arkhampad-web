// Data threads for @elyscreener (Nov 30 style): five posts, each with its own card, built only from MEASURED numbers
// (GeckoTerminal, public, no key). Three kinds x four chains; the last ones used are skipped so no two threads repeat.
import { card, R } from "./escards2.mjs";

export const CHAINS = [
  { id: "base", tag: "$Base", ht: "#Base" },
  { id: "eth", tag: "$ETH", ht: "#Ethereum" },
  { id: "solana", tag: "$SOL", ht: "#Solana" },
  { id: "bsc", tag: "$BNB", ht: "#BNBChain" },
];
export const KINDS = ["turnover", "busiest", "movers"];
export const COMBOS = KINDS.flatMap((k, ki) => CHAINS.map((c, ci) => ({ kind: k, chain: c, idx: ki * CHAINS.length + ci })));

const n = (v) => Number(v) || 0;
const money = (v) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}K` : `$${Math.round(v)}`);
const count = (v) => Math.round(v).toLocaleString("en-US");
const xs = (v) => (v >= 10 ? `${Math.round(v)}x` : `${v.toFixed(1)}x`);
const pct = (v) => `${v >= 0 ? "+" : "-"}${Math.abs(v) >= 100 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1)}%`;
const cut = (s, m = 20) => {
  if (s.length <= m) return s;
  const b = s.replace(/\s+\d+(\.\d+)?%$/, ""); // drop the fee tier before cutting
  return b.length > m ? b.slice(0, m - 1) + "…" : b;
};
const fit = (s, m = 275) => (s.length <= m ? s : s.replace(/\s+#\w+(\s+#\w+)*\s*$/, "").slice(0, m));

async function pools(net, pages = 1) {
  const out = [];
  for (let p = 1; p <= pages; p++) {
    const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/${net}/pools?sort=h24_volume_usd_desc&page=${p}`, { headers: { accept: "application/json;version=20230302" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`geckoterminal ${net} ${r.status}`);
    const j = await r.json();
    for (const d of j.data || []) {
      const a = d.attributes || {};
      out.push({ name: String(a.name || "").trim(), vol: n(a.volume_usd?.h24), liq: n(a.reserve_in_usd), tx: n(a.transactions?.h24?.buys) + n(a.transactions?.h24?.sells), chg: n(a.price_change_percentage?.h24) });
    }
    if (p < pages) await new Promise((r) => setTimeout(r, 2500));
  }
  const seen = new Set();
  return out.filter((p) => p.name && p.vol > 0 && p.liq > 0 && !seen.has(p.name + p.liq) && seen.add(p.name + p.liq));
}

const brandCta = (tag, extra) => card({ tag: "· TRY IT", label: "CHECK ANY POOL", lines: ["Volume vs", "liquidity, live."], hl: 1, sub: ["Spot thin pools before", "you size a trade."], panel: R.cta(`What you get on ElyScreener`, extra || ["Every pool on every chain, live", "Liquidity next to every volume", "Buy and sell inside the site"], "elyscreener.com") });
const CTA_TEXT = (ht) => `Volume without depth means slippage. ElyScreener shows liquidity next to every volume number, on every chain we track, live. Check any pool before you size a trade: elyscreener.com ${ht} #DeFi`;

function turnover(ch, all) {
  const ps = all.filter((p) => p.liq >= 200e3 && p.vol >= 1e6).slice(0, 25).map((p) => ({ ...p, t: p.vol / p.liq }));
  if (ps.length < 6) return null;
  const rk = [...ps].sort((a, b) => b.t - a.t);
  const [a, b, c, d] = rk;
  const deep = [...ps].sort((x, y) => y.liq - x.liq)[0];
  if (deep === a) return null;
  const tag = ch.tag;
  const row = (p) => ({ name: cut(p.name, 17), sub: `${money(p.vol)} vol · ${money(p.liq)} liq`, val: xs(p.t), chg: pct(p.chg) });
  const texts = [
    fit(`Everyone watches price. But who works hardest per dollar on ${tag}? We divided 24h volume by pool liquidity across the busiest pools. The winner turned over ${xs(a.t)} in a single day 🧵👇 ${ch.ht} #DeFi #onchain`),
    `No. 1: ${a.name} moved ${money(a.vol)} in 24h on just ${money(a.liq)} of liquidity. ${count(a.tx)} trades. Thin pool, loud volume.`,
    `Next in line. ${b.name}: ${money(b.vol)} on ${money(b.liq)} (${xs(b.t)}). ${c.name}: ${money(c.vol)} on ${money(c.liq)} (${xs(c.t)}). Same story, different pair.`,
    `The opposite end: ${deep.name} holds ${money(deep.liq)} of liquidity and turns over ${xs(deep.t)}. The deepest pool is usually the quietest one.`,
    fit(CTA_TEXT(ch.ht)),
  ];
  const cards = [
    card({ tag: `· ${tag.toUpperCase()}`, label: "24H · VOLUME ÷ LIQUIDITY", lines: ["Who works", "hardest per", `dollar on ${tag}?`], hl: 2, sub: ["We divided 24h volume", "by pool liquidity."], panel: R.rows(`Top ${tag} pools · turnover`, rk.slice(0, 5).map(row), "live") }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "NO. 1 · THE HAMSTER WHEEL", lines: [xs(a.t), "in one day."], hl: 0, sub: [`${cut(a.name, 26)}: ${money(a.vol)} traded`, `on just ${money(a.liq)} of liquidity.`], panel: R.bigstat(`${cut(a.name, 22)} · ${tag}`, money(a.vol), `24h volume · ${count(a.tx)} trades`, null, 1, false) }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "NO. 2 AND NO. 3", lines: ["Next in line,", "same story."], hl: 1, sub: ["Thin pools, big volume."], panel: R.rows(`Runners-up · ${tag}`, [b, c, d].map(row), "24h") }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "THE OPPOSITE END", lines: ["The deepest pool", "barely moves."], hl: 1, sub: [`${cut(deep.name, 26)}: ${money(deep.liq)} deep,`, `turns over ${xs(deep.t)}.`], panel: R.bars("Turnover · volume ÷ liquidity", [a, b, c, deep].map((p, i) => ({ name: cut(p.name, 15), val: xs(p.t), v: Math.max(p.t, 0.05), hot: i === 0 })), "live") }),
    brandCta(tag),
  ];
  return { texts, cards };
}

function busiest(ch, all) {
  const ps = all.filter((p) => p.liq >= 100e3).slice(0, 8);
  if (ps.length < 6) return null;
  const [a, b, c, d, e] = ps;
  const mv = [...ps].sort((x, y) => Math.abs(y.chg) - Math.abs(x.chg))[0];
  const tag = ch.tag;
  const row = (p) => ({ name: cut(p.name, 17), sub: `${count(p.tx)} trades · ${money(p.liq)} liq`, val: money(p.vol), chg: pct(p.chg) });
  const texts = [
    fit(`The busiest pool on ${tag} moved ${money(a.vol)} in the last 24 hours. We ranked the top 5 by volume, with liquidity and trades next to each 🧵👇 ${ch.ht} #onchain #crypto`),
    `No. 1: ${a.name}. ${money(a.vol)} traded, ${count(a.tx)} trades, ${money(a.liq)} of liquidity, price ${pct(a.chg)} on the day.`,
    `No. 2 is ${b.name} with ${money(b.vol)}. No. 3 is ${c.name} with ${money(c.vol)}. The gap between them tells you where the flow really sits.`,
    `Biggest 24h move among the top 8 pools: ${mv.name}, ${pct(mv.chg)} on ${money(mv.vol)} of volume and ${money(mv.liq)} of liquidity.`,
    fit(`Rank any chain by volume, gainers or new pools, with liquidity and trades next to every number. Live on elyscreener.com ${ch.ht} #DeFi`),
  ];
  const cards = [
    card({ tag: `· ${tag.toUpperCase()}`, label: "24H · RANKED BY VOLUME", lines: [`The busiest`, `pools on ${tag}.`], hl: 1, sub: ["Top 5 by 24h volume,", "with liquidity and trades."], panel: R.rows(`Top ${tag} pools · 24h volume`, ps.slice(0, 5).map(row), "live") }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "NO. 1", lines: [money(a.vol), "in 24 hours."], hl: 0, sub: [`${cut(a.name, 26)}`, `${count(a.tx)} trades on ${money(a.liq)} of liquidity.`], panel: R.bigstat(`${cut(a.name, 22)} · ${tag}`, money(a.vol), `24h volume · ${count(a.tx)} trades`, pct(a.chg), 1, false) }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "NO. 2 TO NO. 4", lines: ["Where the flow", "really sits."], hl: 1, sub: ["The next three pools,", "side by side."], panel: R.rows(`Next up · ${tag}`, [b, c, d].map(row), "24h") }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "VOLUME COMPARED", lines: ["How big is", "the gap?"], hl: 1, sub: [`No. 1 vs No. 5 on ${tag}.`], panel: R.bars("24h volume by pool", [a, b, c, d, e].map((p, i) => ({ name: cut(p.name, 15), val: money(p.vol), v: p.vol, hot: i === 0 })), "live") }),
    brandCta(tag),
  ];
  return { texts, cards };
}

function movers(ch, all) {
  const ps = all.filter((p) => p.liq >= 300e3 && p.vol >= 1e6);
  if (ps.length < 8) return null;
  const up = [...ps].sort((x, y) => y.chg - x.chg);
  const [a, b, c, d, e] = up;
  const low = up[up.length - 1];
  if (a.chg <= 0 || low.chg >= 0) return null;
  const tag = ch.tag;
  const row = (p) => ({ name: cut(p.name, 17), sub: `${money(p.vol)} vol · ${money(p.liq)} liq`, val: pct(p.chg), chg: pct(p.chg) });
  const texts = [
    fit(`Among the busiest pools on ${tag}, the top gainer is ${pct(a.chg)} in 24h. The biggest drop is ${pct(low.chg)}. We filtered out the dust: $1M+ volume and $300K+ liquidity 🧵👇 ${ch.ht} #onchain #crypto`),
    `Top gainer: ${a.name}, ${pct(a.chg)}. ${money(a.vol)} of volume, ${count(a.tx)} trades, ${money(a.liq)} in the pool. Check the liquidity before you chase a candle.`,
    `Behind it: ${b.name} ${pct(b.chg)} and ${c.name} ${pct(c.chg)}. Both with real volume (${money(b.vol)} and ${money(c.vol)}).`,
    `And the other side: ${low.name}, ${pct(low.chg)} on ${money(low.vol)} of volume. Every board has a bottom row too.`,
    fit(`Gainers, losers and new pools on every chain, filtered for real liquidity. Live on elyscreener.com ${ch.ht} #DeFi`),
  ];
  const cards = [
    card({ tag: `· ${tag.toUpperCase()}`, label: "24H · FILTERED GAINERS", lines: ["Top gainers", `on ${tag},`, "no dust."], hl: 0, sub: ["$1M+ volume,", "$300K+ liquidity."], panel: R.rows(`Gainers · ${tag} · 24h`, [a, b, c, d, e].map(row), "live") }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "NO. 1 MOVER", lines: [pct(a.chg), "in 24 hours."], hl: 0, sub: [`${cut(a.name, 26)}`, `${money(a.vol)} volume, ${money(a.liq)} liquidity.`], panel: R.bigstat(`${cut(a.name, 22)} · ${tag}`, pct(a.chg), `24h move · ${count(a.tx)} trades`, null, Math.min(1, a.vol / (a.liq * 20)), false) }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "NO. 2 AND NO. 3", lines: ["Real volume", "behind them."], hl: 1, sub: ["Not just a thin candle."], panel: R.rows(`Next up · ${tag}`, [b, c, d].map(row), "24h") }),
    card({ tag: `· ${tag.toUpperCase()}`, label: "THE OTHER SIDE", lines: ["Every board", "has a bottom row."], hl: 1, sub: [`${cut(low.name, 26)} is ${pct(low.chg)}.`], panel: R.rows(`Biggest drop · ${tag}`, [row(low), { name: "Pools checked", sub: "after the filter", val: String(ps.length) }], "24h") }),
    brandCta(tag, ["Gainers and losers, filtered", "Liquidity next to every move", "Buy and sell inside the site"]),
  ];
  return { texts, cards };
}

/** Build one thread. `recent` = combo idx values used lately (skipped). Returns {idx, texts[5], cards[5]} or null. */
export async function buildDataThread(recent = [], dayNo = Math.floor(Date.now() / 86400e3)) {
  const order = COMBOS.map((_, i) => (i + dayNo) % COMBOS.length).filter((i) => !recent.includes(i));
  const cache = new Map();
  for (const i of order.slice(0, 5)) {
    const { kind, chain } = COMBOS[i];
    try {
      if (!cache.has(chain.id)) cache.set(chain.id, await pools(chain.id, 2));
      const t = { turnover, busiest, movers }[kind](chain, cache.get(chain.id));
      if (t) return { idx: i, kind, chain: chain.id, ...t };
    } catch (e) { console.log(new Date().toISOString(), "esdata:", kind, chain.id, e.message); }
  }
  return null;
}
