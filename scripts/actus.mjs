/* Récupère les titres F1 des flux publics et les écrit dans data/actus.json.
   Tourne sur GitHub Actions, pas dans le navigateur : les flux RSS ne
   renvoient aucun en-tête CORS, une page web ne peut donc pas les lire.
   On ne retient que titre, lien, date et source — jamais le texte des
   articles, qui ne nous appartient pas. */

import { writeFileSync, readFileSync, existsSync } from "node:fs";

/* Le flux Sky 12040 est « SkySports | News », pas un flux F1 : il
   remonte du football. On ne garde donc que les articles dont le lien
   passe par la rubrique F1. Les deux autres flux sont déjà cadrés. */
const FEEDS = [
  { src: "Motorsport.com", url: "https://www.motorsport.com/rss/f1/news/" },
  { src: "Autosport",      url: "https://www.autosport.com/rss/f1/news/" },
  { src: "Sky Sports F1",  url: "https://www.skysports.com/rss/12040", only: /\/f1\// }
];

const MAX = 30;

const unwrap = s => (s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&(amp|lt|gt|quot|apos|#39);/g,
    m => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&#39;": "'" }[m] || m))
  .replace(/<[^>]+>/g, "")
  .replace(/\s+/g, " ")
  .trim();

const field = (block, tag) => {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? unwrap(m[1]) : "";
};

/* Les liens traînent des paramètres de campagne qui n'apportent rien
   et rendent deux fois le même article différent. */
const clean = u => { try { const x = new URL(u); [...x.searchParams.keys()]
  .filter(k => /^utm_|^ref$|^source$/i.test(k)).forEach(k => x.searchParams.delete(k));
  return x.toString(); } catch { return u; } };

async function pull(feed) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 20000);
  try {
    const r = await fetch(feed.url, { signal: c.signal, headers: { "user-agent": "F1-Companion/1.0 (+https://kanjalex-dev.github.io/F1-Companion/)" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const xml = await r.text();
    const items = xml.split(/<item[\s>]/i).slice(1);
    return items.map(b => {
      const title = field(b, "title");
      const link = field(b, "link");
      const date = field(b, "pubDate") || field(b, "published") || field(b, "dc:date");
      const d = date ? new Date(date) : null;
      if (!title || !link || !d || isNaN(d)) return null;
      if (feed.only && !feed.only.test(link)) return null;
      return { t: title, u: clean(link), d: d.toISOString(), s: feed.src };
    }).filter(Boolean);
  } finally { clearTimeout(t); }
}

const all = [];
for (const f of FEEDS) {
  try { const got = await pull(f); all.push(...got); console.log(`${f.src}: ${got.length}`); }
  catch (e) { console.log(`${f.src}: ECHEC ${e.message}`); }
}

if (!all.length) { console.log("aucun article recupere, fichier inchange"); process.exit(0); }

const seen = new Set();
const items = all
  .sort((a, b) => new Date(b.d) - new Date(a.d))
  .filter(x => { const k = x.t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
  .slice(0, MAX);

const out = { at: new Date().toISOString(), items };
const path = "data/actus.json";
const before = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;

/* On ne réécrit que si la liste a vraiment changé : sinon chaque heure
   produirait un commit vide dont l'horodatage est le seul contenu. */
if (before && JSON.stringify(before.items) === JSON.stringify(items)) {
  console.log("aucun changement");
  process.exit(0);
}
writeFileSync(path, JSON.stringify(out, null, 1));
console.log(`ecrit ${items.length} titres`);
