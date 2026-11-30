// ElyScreener X cards, thread style (Nov 30): Robland-like layout, ElyScreener brand colours. 1600x900 PNG via resvg.
import { Resvg } from "@resvg/resvg-js";
import { fileURLToPath } from "node:url";
const here=(p)=>fileURLToPath(new URL(p,import.meta.url));
const FONTS=["InterDisplay-Bold","InterDisplay-ExtraBold","Inter-SemiBold","Inter-Bold","Inter-Medium"].map(f=>here(`fonts/es/${f}.otf`)).concat(here("fonts/JetBrainsMono_700Bold.ttf"));
const W=1600,H=900,LIME="url(#mh)",BG="#0B0A14",INK="#F4F2FF",MUT="#A9A6C9",DIM="#6E6A90",UP="#2BD9A0",DN="#FF5C7A",PAN="#13102A",LN="#2A2450";
const D="Inter Display",T="Inter";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const defs=`<defs><linearGradient id="mh" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1600" y2="0"><stop offset="0" stop-color="#FF4FA3"/><stop offset=".5" stop-color="#9B5CFF"/><stop offset="1" stop-color="#4CC9FF"/></linearGradient><linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF4FA3"/><stop offset=".55" stop-color="#9B5CFF"/><stop offset="1" stop-color="#4CC9FF"/></linearGradient>
<radialGradient id="glow" cx="78%" cy="8%" r="70%"><stop offset="0" stop-color="#3a1c78" stop-opacity=".7"/><stop offset=".5" stop-color="#17102f" stop-opacity=".6"/><stop offset="1" stop-color="${BG}" stop-opacity="0"/></radialGradient>
<pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#ffffff" stroke-opacity=".035" stroke-width="1"/></pattern>
<linearGradient id="fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9B5CFF" stop-opacity=".35"/><stop offset="1" stop-color="#9B5CFF" stop-opacity="0"/></linearGradient></defs>`;
const logo=(x,y,s=44)=>{const r=s*.11,g=s*.09,h=(s-2*g)/3,w=[1,.72,.88];let o="";for(let i=0;i<3;i++)o+=`<rect x="${x}" y="${y+i*(h+g)}" width="${s*w[i]}" height="${h}" rx="${r}" fill="url(#m)"/>`;return o+`<circle cx="${x+s*.87}" cy="${y+h/2}" r="${h*.22}" fill="${BG}"/>`};
function frame(body,tag){return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs}
<rect width="${W}" height="${H}" fill="${BG}"/><rect width="${W}" height="${H}" fill="url(#grid)"/><rect width="${W}" height="${H}" fill="url(#glow)"/>
${logo(80,70)}<text x="140" y="102" font-family="${T}" font-weight="700" font-size="32" fill="${INK}">ElyScreener</text><text x="316" y="102" font-family="${T}" font-weight="700" font-size="32" fill="${LIME}">${esc(tag)}</text>
${body}
<text x="80" y="840" font-family="${T}" font-weight="500" font-size="26" fill="${DIM}">elyscreener.com · live on-chain data</text>
<text x="1520" y="840" text-anchor="end" font-family="${T}" font-weight="500" font-size="26" fill="${DIM}">not financial advice</text></svg>`;}
function head({label,lines,hl=-1,sub}){ // left column
 let o=`<text x="80" y="250" font-family="${T}" font-weight="700" font-size="24" letter-spacing="3" fill="${LIME}">${esc(label)}</text>`;
 lines.forEach((l,i)=>{o+=`<text x="80" y="${340+i*92}" font-family="${D}" font-weight="800" font-size="84" letter-spacing="-2" fill="${i===hl?LIME:INK}">${esc(l)}</text>`});
 o+=`<text x="80" y="${340+lines.length*92+10}" font-family="${T}" font-weight="500" font-size="30" fill="${MUT}">${sub.map((s,i)=>`<tspan x="80" dy="${i?42:0}">${esc(s)}</tspan>`).join("")}</text>`;return o;}
const panel=(x,y,w,h,inner)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="34" fill="${PAN}" stroke="${LN}" stroke-width="2"/>${inner}`;
const chg=v=>{const s=String(v);return s.startsWith("+")?UP:s.startsWith("-")?DN:LIME};
function rows(title,items,sub){ // right panel list
 const x=870,y=150,w=650,h=640;let o=`<text x="${x+40}" y="${y+66}" font-family="${T}" font-weight="700" font-size="30" fill="${INK}">${esc(title)}</text><text x="${x+w-40}" y="${y+66}" text-anchor="end" font-family="${T}" font-weight="500" font-size="24" fill="${DIM}">${esc(sub||"")}</text><line x1="${x+40}" x2="${x+w-40}" y1="${y+96}" y2="${y+96}" stroke="${LN}" stroke-width="2"/>`;
 const rh=Math.min(112,(h-130)/items.length);
 items.forEach((r,i)=>{const cy=y+96+i*rh;o+=`<text x="${x+40}" y="${cy+rh*.46}" font-family="${D}" font-weight="800" font-size="40" fill="${INK}">${esc(r.name)}</text><text x="${x+40}" y="${cy+rh*.46+34}" font-family="${T}" font-weight="500" font-size="24" fill="${MUT}">${esc(r.sub||"")}</text><text x="${x+w-40}" y="${cy+rh*.46}" text-anchor="end" font-family="${T}" font-weight="700" font-size="38" fill="${INK}">${esc(r.val)}</text>${r.chg?`<text x="${x+w-40}" y="${cy+rh*.46+34}" text-anchor="end" font-family="${T}" font-weight="700" font-size="26" fill="${chg(r.chg)}">${esc(r.chg)}</text>`:""}${i<items.length-1?`<line x1="${x+40}" x2="${x+w-40}" y1="${cy+rh}" y2="${cy+rh}" stroke="${LN}" stroke-width="2"/>`:""}`});
 return panel(x,y,w,h,o);}
function bigstat(title,big,unit,chg_,foot,spark){const x=870,y=150,w=650,h=640;
 let o=`<text x="${x+40}" y="${y+66}" font-family="${T}" font-weight="700" font-size="30" fill="${INK}">${esc(title)}</text>
 <text x="${x+40}" y="${y+260}" font-family="${D}" font-weight="800" font-size="150" letter-spacing="-4" fill="${LIME}">${esc(big)}</text>
 <text x="${x+40}" y="${y+316}" font-family="${T}" font-weight="600" font-size="34" fill="${MUT}">${esc(unit)}</text>`;
 if(chg_)o+=`<rect x="${x+40}" y="${y+350}" width="${chg_.length*24+48}" height="56" rx="28" fill="${chg(chg_)}" fill-opacity=".16"/><text x="${x+64}" y="${y+388}" font-family="${T}" font-weight="700" font-size="30" fill="${chg(chg_)}">${esc(chg_)}</text>`;
 if(spark===false){if(typeof foot==="number"){const by=y+h-170;o+=`<rect x="${x+40}" y="${by}" width="${w-80}" height="44" rx="22" fill="#1b1740"/><rect x="${x+40}" y="${by}" width="${Math.max(44,(w-80)*foot)}" height="44" rx="22" fill="url(#mh)"/>`}return panel(x,y,w,h,o)}
 const pts=spark||[3,4,3.5,5,4.6,6,5.4,7,6.4,8.2];const mx=Math.max(...pts),mn=Math.min(...pts);const px=i=>x+40+i*(w-80)/(pts.length-1),py=v=>y+h-60-(v-mn)/(mx-mn)*130;
 const path=pts.map((v,i)=>`${i?"L":"M"}${px(i)} ${py(v)}`).join(" ");
 o+=`<path d="${path} L${px(pts.length-1)} ${y+h-40} L${px(0)} ${y+h-40}Z" fill="url(#fl)"/><path d="${path}" fill="none" stroke="${LIME}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/><text x="${x+40}" y="${y+h-0}" font-size="1" fill="none"></text>`;
 return panel(x,y,w,h,o);}
function bars(title,items,sub){const x=870,y=150,w=650,h=640;const mx=Math.max(...items.map(i=>i.v));let o=`<text x="${x+40}" y="${y+66}" font-family="${T}" font-weight="700" font-size="30" fill="${INK}">${esc(title)}</text><text x="${x+w-40}" y="${y+66}" text-anchor="end" font-family="${T}" font-weight="500" font-size="24" fill="${DIM}">${esc(sub||"")}</text>`;
 const rh=(h-150)/items.length;
 items.forEach((r,i)=>{const cy=y+120+i*rh,bw=Math.max(40,(w-80)*r.v/mx);o+=`<text x="${x+40}" y="${cy+30}" font-family="${D}" font-weight="800" font-size="36" fill="${INK}">${esc(r.name)}</text><text x="${x+w-40}" y="${cy+30}" text-anchor="end" font-family="${T}" font-weight="700" font-size="34" fill="${r.hot?LIME:INK}">${esc(r.val)}</text><rect x="${x+40}" y="${cy+52}" width="${w-80}" height="26" rx="13" fill="#1b1740"/><rect x="${x+40}" y="${cy+52}" width="${bw}" height="26" rx="13" fill="${r.hot?LIME:"#4a3d86"}"/>${r.chg?`<text x="${x+40}" y="${cy+112}" font-family="${T}" font-weight="700" font-size="26" fill="${chg(r.chg)}">${esc(r.chg)} 24h</text>`:""}`});
 return panel(x,y,w,h,o);}
function cta(title,pills,btn){const x=870,y=150,w=650,h=640;let o=`<text x="${x+40}" y="${y+66}" font-family="${T}" font-weight="700" font-size="30" fill="${INK}">${esc(title)}</text>`;
 pills.forEach((p,i)=>{const cy=y+120+i*96;o+=`<rect x="${x+40}" y="${cy}" width="${w-80}" height="76" rx="22" fill="#1a1640" stroke="${LN}" stroke-width="2"/><circle cx="${x+84}" cy="${cy+38}" r="12" fill="${LIME}"/><text x="${x+116}" y="${cy+49}" font-family="${T}" font-weight="700" font-size="32" fill="${INK}">${esc(p)}</text>`});
 o+=`<rect x="${x+40}" y="${y+h-130}" width="${w-80}" height="88" rx="26" fill="${LIME}"/><text x="${x+w/2}" y="${y+h-72}" text-anchor="middle" font-family="${D}" font-weight="800" font-size="40" fill="#fff">${esc(btn)}</text>`;return panel(x,y,w,h,o);}
export const R={rows,bigstat,bars,cta};
export function card({tag="LIVE",label,lines,hl,sub,panel:p}){const svg=frame(head({label,lines,hl,sub})+p,tag);return new Resvg(svg,{font:{fontFiles:FONTS,loadSystemFonts:false,defaultFontFamily:"Inter"}}).render().asPng();}
