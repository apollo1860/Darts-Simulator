// Majors & Events (DOM-frei): Qualifikation/Felder, World-Cup-Teams, Premier-League-Tabelle.
// Felder werden in der Event-Woche einmal berechnet und in state.qual[Jahr][eventId] gespeichert.
import { orderOfMerit, moneyOf } from './rankings.js';
import { playersOfTier, getPlayer, secondaryOrder, addAmateurs } from './world.js';
import { overall, targetAverage } from './player.js';
import { RNG, hashSeed } from './rng.js';
import { nationName, NATIONS } from '../data/nations.js';
import { WM_QUALIFIERS } from '../data/tournaments.js';
import { OOM_2025 } from '../data/players.js';
import { clamp } from './util.js';
import { seedOrder } from './bracket.js';

export const MAJOR_CATS = ['major', 'ws', 'pl'];
// Anzahl gesetzter Spieler (Rest wird zugelost)
const SEEDS = { masters: 16, matchplay: 16, wgp: 16, ec: 32, pcf: 32, ukopen: 999, wm: 32, ws: 8, wsf: 8, wcod: 999, plf: 4, wmq: 0, gsq: 0, pln: 8, gsod: 32 };

export const RULE_TEXT = {
  masters: 'Top 24 der PDC Order of Merit (Tour-Modus: alle Tourcard-Holder, Vorrunden)', ukopen: 'Tourcard, Top 8 Challenge-/Dev-Tour-OOM oder Riley’s-Amateur-Qualifier',
  matchplay: 'Top 16 PDC OOM oder Top 16 Pro Tour OOM', wgp: 'Top 16 PDC OOM oder Top 16 Pro Tour OOM',
  ec: 'Top 32 der European-Tour-Wertung', pcf: 'Top 64 der Players-Championship-OOM', gsod: "Finale eines TV-Majors (12 Monate), Pro-Tour-Titel, Jugend-Weltmeister, Top 2 Challenge Tour, Top 2 Women's Series oder Grand-Slam-Qualifier",
  gsq: 'Tourcard ohne direkten Grand-Slam-Platz',
  wmq: 'Tourcard ohne direkten WM-Platz', wm: 'Top 40 PDC, Top 40 Pro Tour, Jugend-Weltmeister, Platz 2–4 CT/Dev, internationaler Qualifier oder Tour Card Holder Qualifier',
  ws: 'Einladung: Premier-League-Spieler und weitere Top-Stars (+ 8 regionale Spieler)', wsf: 'Top 24 der World-Series-Wertung',
  pln: 'Einladung: Top 8 der PDC OOM zu Saisonbeginn', plf: 'Top 4 der Premier-League-Tabelle', wcod: 'Unter den 2 Besten einer der 40 World-Cup-Nationen',
};

const idsOf = list => list.map(x => x.p.id);
const take = (src, n, used) => {
  const out = [];
  for (const id of src) { if (out.length >= n) break; if (!used.has(id)) { out.push(id); used.add(id); } }
  return out;
};
const fieldRng = (state, ev) => new RNG(hashSeed(state.seed, 'field', ev.id, state.date.year));
export const qualOf = state => ((state.qual ??= {})[state.date.year] ??= {});

// WM: direkte Startplätze (Top 40 PDC + 40 Pro Tour) – wird zur WM-Quali fixiert
function wmAuto(state) {
  const q = qualOf(state);
  if (!q.wmAuto) {
    const used = new Set();
    const pdc = idsOf(orderOfMerit(state, 'pdc'));
    q.wmOrder = pdc;                                           // Version 201: PDC-OOM zum Stichtag (Setzliste/Gruppen der WM)
    q.wmAuto = [...take(pdc, 40, used), ...take(idsOf(orderOfMerit(state, 'protour')), 40, used)];
  }
  return q.wmAuto;
}

// WM: alle Plätze außer dem Tour Card Holder Qualifier – Top 40 PDC + 40 Pro Tour (rücken nach), Jugend-Weltmeister,
// Dev/CT-OOM Platz 2–4 und Women's Series Platz 2–5 (ohne Karte), 21 Qualifier (22 Plätze), danach die Touren ohne bereits
// Qualifizierte: Asian Tour 5, PDCNB Pro Tour 2, CDC bester US-Amerikaner + bester Kanadier, ADA Tour 1, DPNZ 1.
// Doppelt Qualifizierte rücken NICHT nach → mehr TCHQ-Plätze.
export function wmDirect(state) {
  const q = qualOf(state), used = new Set(wmAuto(state)), out = [...used];
  const add = ids => { for (const id of ids) if (id && !used.has(id)) { used.add(id); out.push(id); } };
  const best = (ids, n) => add(ids.filter(id => !used.has(id)).slice(0, n));
  const noCard = ids => ids.filter(id => (id === 'P' ? state.player.tour !== 'tour' : getPlayer(state, id)?.tier !== 'tour'));
  add([q.wmYouth]);
  add(noCard(idsOf(orderOfMerit(state, 'dev'))).slice(1, 4));
  add(noCard(idsOf(orderOfMerit(state, 'challenge'))).slice(1, 4));
  add(secondaryOrder(state, 'women').slice(1, 5));
  for (const x of WM_QUALIFIERS) add(q.wmReg?.[x.key] ?? []);
  const cdc = n => secondaryOrder(state, 'cdc').filter(id => getPlayer(state, id)?.nation === n);
  best(secondaryOrder(state, 'asia'), 5); best(secondaryOrder(state, 'nb'), 2);
  best(cdc('US'), 1); best(cdc('CA'), 1);
  best(secondaryOrder(state, 'dpa'), 1); best(secondaryOrder(state, 'dpnz'), 1);
  return out.slice(0, 126);
}
export const wmTchqSlots = state => 128 - wmDirect(state).length;

// ---- Grand Slam of Darts (KW 46) ----
// 1. Sieger + Finalisten aller TV-Majors der letzten 12 Monate, 2. offene Plätze (bis 16): meiste Pro-Tour-Titel (PC/ET) des Jahres,
// 3. Nebentouren: Jugend-Weltmeister, Top 2 Challenge Tour (ohne Karte), Top 2 Women's Series, 4. Rest: Tour Card Holder Qualifier (KW 45)
const GS_TV = ['masters', 'uk-open', 'matchplay', 'wgp', 'ec', 'gsod', 'pcf', 'wm', 'pl-final', 'ws-final'];
// 48 Spieler (ab 2026): bis 40 direkt (höchstens 35 über TV-Finale/Pro-Tour-Titel/Rangliste + 5 Nebentouren), mindestens 8 über den Qualifier
const GS_PDC = 35, GS_SECONDARY = 5, GS_WEEK = 46, GS_FIELD = 48, GS_MIN_QUAL = 8;
const active = (state, id) => id === 'P' || (getPlayer(state, id) && getPlayer(state, id).tier !== 'retired');
export function gsDirect(state) {
  const q = qualOf(state), y = state.date.year;
  if (q.gsDirect) return q.gsDirect;
  const ch = [...(state.champions?.[y - 1] ?? []).filter(c => c.week >= GS_WEEK), ...(state.champions?.[y] ?? []).filter(c => c.week < GS_WEEK)];
  const tv = ch.filter(c => GS_TV.includes(c.eventId)), used = new Set();
  const pdc = take([...tv.map(c => c.id), ...tv.map(c => c.runnerUp)].filter(id => id && active(state, id)), GS_PDC, used);
  const titles = {};
  for (const c of state.champions?.[y] ?? []) if ((c.cat === 'pc' || c.cat === 'et') && c.week < GS_WEEK) titles[c.id] = (titles[c.id] ?? 0) + 1;
  const ptMoney = id => moneyOf(state, 'protour', id);
  pdc.push(...take(Object.keys(titles).filter(id => active(state, id)).sort((a, b) => titles[b] - titles[a] || ptMoney(b) - ptMoney(a)), GS_PDC - pdc.length, used));
  pdc.push(...take(holderIds(state, idsOf(orderOfMerit(state, 'pdc'))), GS_PDC - pdc.length, used));   // Rest: Platzierung in der PDC-Rangliste
  const ct = idsOf(orderOfMerit(state, 'challenge')).filter(id => id === 'P' ? state.player.tour !== 'tour' : getPlayer(state, id)?.tier !== 'tour');
  const sec = [...take([q.wmYouth].filter(Boolean), 1, used), ...take(ct, 2, used), ...take(secondaryOrder(state, 'women', y), 2, used)];
  const out = { pdc, sec };
  if (state.date.week >= GS_WEEK - 1 && q.wmYouth) q.gsDirect = out;   // fixiert, sobald der Jugend-Weltmeister feststeht
  return out;
}
// Restplätze für den Qualifier (Jugend-Weltmeister-Platz ist immer reserviert)
export const gsQualSlots = state => Math.max(GS_MIN_QUAL, GS_FIELD - gsDirect(state).pdc.length - GS_SECONDARY);
const holderIds = (state, ids) => ids.filter(id => (id === 'P' ? state.player.tour === 'tour' : getPlayer(state, id)?.tier === 'tour'));

// ---- UK Open: 160 Spieler = alle Holder nach Rangliste + Top 8 CT/Dev-OOM (ohne Karte, Vorjahr) + Riley's-Amateure ----
const UK_NATIONS = ['ENG', 'SCO', 'WAL', 'NIR', 'IRL'];
function ukOpenField(state, rng) {
  const y = state.date.year, used = new Set();
  const holders = take(holdersByRank(state), 160, used), k = Math.min(8, Math.floor((160 - used.size) / 2));   // alle Holder spielen
  const noCard = ids => ids.filter(id => id !== 'P' && getPlayer(state, id)?.tier !== 'tour');
  const ct = take(noCard(idsOf(orderOfMerit(state, 'challenge', y - 1))), k, used), dev = take(noCard(idsOf(orderOfMerit(state, 'dev', y - 1))), k, used);
  const need = 160 - used.size;
  const ams = () => playersOfTier(state, 'amateur').filter(p => !p.woman && UK_NATIONS.includes(p.nation) && !used.has(p.id));
  if (ams().length < need) addAmateurs(state, 'ENG', need - ams().length);
  return [...holders, ...ct, ...dev, ...take(rng.shuffle(ams().map(p => p.id)), need, used)];
}

// ---- World Cup (KW 24): 40 Nationen à 2 Spieler (Vorlage/Auffüll-Vorrang: echte Liste unten, Quoten Europa 25, Asien 9, Nordamerika 2, Ozeanien 2, Afrika 1, Südamerika 1) ----
// Je Nation die 2 Besten aus allen Pools (Holder nach PDC-Rang, sonst Spielstärke); fehlen Spieler → schwache fiktive Amateure.
export const WC_NATIONS = [
  'ENG', 'NL', 'WAL', 'SCO', 'NIR', 'IRL', 'DE', 'BE', 'AT', 'CH', 'PL', 'CZ', 'HU', 'LV', 'LT', 'EE', 'SE', 'DK', 'NO', 'FI', 'FR', 'ES', 'PT', 'IT', 'HR',
  'JP', 'PH', 'CN', 'HK', 'IN', 'SG', 'MY', 'TH', 'BH',
  'US', 'CA', 'AU', 'NZ', 'ZA', 'AR',
];
// Version 283: erst alle Nationen mit Tourcard-Holder (inkl. dir), dann weltweit auffüllen – zuerst je Kontinent bis zur Quote
// (Afrika, Südamerika, Nordamerika, Ozeanien, Asien, Europa), danach nach Stärke; bekannte World-Cup-Nationen haben Vorrang.
// Nationen ohne (genug) Spieler bekommen sehr schwache erfundene Amateure (Ø 58–72).
export const WC_SIZE = 40;
const CONT = { AF: ['ZA', 'KE', 'NG', 'UG', 'ZW', 'NA', 'BW', 'EG', 'MA', 'TN', 'DZ'], SAM: ['AR', 'BR', 'CL', 'CO', 'GY'], NAM: ['US', 'CA', 'MX', 'BS', 'TT', 'JM', 'CR'],
  OC: ['AU', 'NZ'], AS: ['JP', 'PH', 'CN', 'HK', 'IN', 'SG', 'MY', 'TH', 'BH', 'SA', 'MO', 'TW', 'MN', 'BN', 'LB'] };
export const contOf = n => Object.keys(CONT).find(c => CONT[c].includes(n)) ?? 'EU';
const WC_QUOTA = [['AF', 1], ['SAM', 1], ['NAM', 2], ['OC', 2], ['AS', 9], ['EU', 25]];
export function wcNations(state) {
  const { score, cands } = wcPool(state), p = state.player, strength = {};
  const str = n => (strength[n] ??= cands(n).map(score).sort((a, b) => b - a).slice(0, 2).reduce((a, v) => a + v, 0));
  const meIn = cands(p.nation).some(x => x.id === 'P');
  let chosen = [...new Set([...playersOfTier(state, 'tour').map(x => x.nation), ...(meIn ? [p.nation] : [])])].sort((a, b) => str(b) - str(a));
  if (chosen.length > WC_SIZE) chosen = [...(meIn ? [p.nation] : []), ...chosen.filter(n => !(meIn && n === p.nation))].slice(0, WC_SIZE);
  const rank = n => (WC_NATIONS.includes(n) ? 1e6 : 0) + str(n), pool = Object.keys(NATIONS).filter(n => !chosen.includes(n)).sort((a, b) => rank(b) - rank(a));
  for (const [c, quota] of WC_QUOTA) for (const n of pool) {
    if (chosen.length >= WC_SIZE || chosen.filter(x => contOf(x) === c).length >= quota) break;
    if (contOf(n) === c && !chosen.includes(n)) chosen.push(n);
  }
  for (const n of pool) { if (chosen.length >= WC_SIZE) break; if (!chosen.includes(n)) chosen.push(n); }
  return chosen;
}
export function wcTeams(state) {
  const q = qualOf(state);
  if (q.wcTeams) return q.wcTeams;
  const { score, cands } = wcPool(state), teams = {};
  for (const nat of wcNations(state)) {
    let list = cands(nat);
    if (list.length < 2) { addAmateurs(state, nat, 2 - list.length); list = cands(nat); }
    const t = wcTeam(nat, list.sort((a, b) => score(b) - score(a)).slice(0, 2), score);
    teams[t.id] = t;
  }
  return (q.wcTeams = teams);
}
const wcPool = (state, withP = true) => {
  const p = state.player, rankP = idsOf(orderOfMerit(state, 'pdc'));
  const score = x => { const r = rankP.indexOf(x.id); return r >= 0 ? 1000 - r : overall(x.attrs); };
  const cands = nat => [...playersOfTier(state, 'tour', 'challenge', 'dev', 'secondary', 'ddv', 'local', 'amateur'), ...(withP && (p.tour === 'tour' || p.qschoolYear === state.date.year) ? [p] : [])]
    .filter(x => x.nation === nat && !x.rival);   // Version 283: Rivale spielt nicht für deine Nation · Version 284: auch Spielerinnen (nach Stärke)
  return { score, cands };
};
function wcTeam(nat, two, score) {
  const id = two.some(x => x.id === 'P') ? 'P' : `W:${nat}`;
  const avg = k => Math.round((two[0].attrs[k] + two[1].attrs[k]) / 2);
  return { id, nation: nat, name: `Team ${nationName(nat)}`, members: two.map(x => x.id), age: '–',
    attrs: { sco: avg('sco'), fin: avg('fin'), men: avg('men'), foc: avg('foc'), cal: avg('cal') },
    exp: Math.round(((two[0].exp ?? 0) + (two[1].exp ?? 0)) / 2), strength: score(two[0]) + score(two[1]) };
}
// Version 305: Mission „Für dein Land“ – eigenes Nationalteam erzwingen (du + Partner); fehlt deine Nation, fliegt das schwächste Team raus
export function wcForceTeam(state, partnerId) {
  const q = qualOf(state), teams = wcTeams(state), { score } = wcPool(state, false), p = state.player;
  for (const [id, t] of Object.entries(teams)) if (t.nation === p.nation || t.members.includes('P') || t.members.includes(partnerId)) delete teams[id];
  while (Object.keys(teams).length >= WC_SIZE) delete teams[Object.values(teams).sort((a, b) => a.strength - b.strength)[0].id];
  const t = wcTeam(p.nation, [p, getPlayer(state, partnerId)], score);
  teams[t.id] = t; delete q.wcod;
  return t;
}
// Version 163: Ausfall (schwere Rückenschmerzen) in der World-Cup-Woche – dein Team spielt mit einem Nachrücker deiner Nation
export function wcWithdraw(state) {
  const q = qualOf(state), teams = wcTeams(state), t = teams.P;
  if (!t) return null;
  const { score, cands } = wcPool(state, false), partner = t.members.find(id => id !== 'P');
  let list = cands(t.nation).filter(x => x.id !== partner);
  if (!list.length) { addAmateurs(state, t.nation, 1); list = cands(t.nation).filter(x => x.id !== partner); }
  const sub = list.sort((a, b) => score(b) - score(a))[0], mate = getPlayer(state, partner);
  const nt = wcTeam(t.nation, [mate, sub].sort((a, b) => score(b) - score(a)), score);
  delete teams.P; teams[nt.id] = nt;
  if (q.wcod) q.wcod = q.wcod.map(id => (id === 'P' ? nt.id : id));   // schon fixiertes Feld
  return sub;
}

// ---- Premier League ----
export function plState(state) {
  const pl = ((state.pl ??= {})[state.date.year] ??= { players: null, points: {}, legs: {}, nights: 0 });
  if (!pl.players) pl.players = idsOf(orderOfMerit(state, 'pdc')).slice(0, 8);
  pl.nw ??= {}; pl.mw ??= {};   // Version 224: gewonnene Spieltage / gewonnene Matches (Tie-Breaker)
  for (const id of pl.players) { pl.points[id] ??= 0; pl.legs[id] ??= 0; pl.nw[id] ??= 0; pl.mw[id] ??= 0; }
  return pl;
}
// Version 224: Viertelfinal-Paarungen wie echt – Spieltag 1–7 jeder gegen jeden (Rundenturnier, Reihenfolge je Jahr fest ausgelost),
// 9–15 wiederholen 1–7, an Spieltag 8 und 16 nach Tabelle (1–8, 4–5, 3–6, 2–7 → Halbfinale 1/8 gegen 4/5, 3/6 gegen 2/7).
export function plPairs(state, night) {
  const pl = plState(state);
  if (night === 8 || night === 16) { const t = plTable(state).map(x => x.id); return [[t[0], t[7]], [t[3], t[4]], [t[2], t[5]], [t[1], t[6]]]; }
  pl.order ??= new RNG(hashSeed(state.seed, 'plorder', state.date.year)).shuffle([...pl.players]);
  const o = pl.order.filter(id => pl.players.includes(id)), k = (night <= 7 ? night - 1 : night - 9) % 7;
  const rest = o.slice(1), arr = [o[0], ...rest.slice(k), ...rest.slice(0, k)];   // Kreismethode: einer fest, die anderen rotieren
  return [0, 1, 2, 3].map(i => [arr[i], arr[7 - i]]);
}
// Paarungen → Feldreihenfolge für buildRounds (Position s spielt gegen 9 − s; Halbfinale = Sieger benachbarter Viertelfinals)
function plNightField(state, night) {
  const flat = plPairs(state, night).flat(), so = seedOrder(8), out = Array(8);
  so.forEach((seed, j) => { out[seed - 1] = flat[j]; });
  return out;
}
// Version 77: Die Aufstellung steht zum Jahreswechsel fest (season.js: `announcePl`); die reine Anzeige (Ranglisten) friert nichts ein –
// solange sie noch offen ist (alte Spielstände, Startjahr), zeigt sie nur eine Vorschau der aktuellen Top 8.
export function plTable(state) {
  const fixed = state.pl?.[state.date.year]?.players;
  if (!fixed) return idsOf(orderOfMerit(state, 'pdc')).slice(0, 8).map(id => ({ id, pts: 0, legs: 0 }));
  const pl = plState(state);
  return pl.players.map(id => ({ id, pts: pl.points[id], legs: pl.legs[id], nw: pl.nw[id], mw: pl.mw[id] }))
    .sort((a, b) => b.pts - a.pts || b.nw - a.nw || b.mw - a.mw || b.legs - a.legs);   // Version 224: Punkte, gewonnene Spieltage, gewonnene Matches
}
// Spieltag gewertet: Sieger 5, Finalist 3, Halbfinalisten 2 Punkte; Leg-Differenz für die Tabelle
export function scorePlNight(state, inst) {
  const pl = plState(state);
  const pts = { W: 5, F: 3, SF: 2 };
  for (const r of inst.rounds) for (const m of r.matches) {
    if (!m.score || m.bye) continue;
    pl.legs[m.a] = (pl.legs[m.a] ?? 0) + m.score[0] - m.score[1];
    pl.legs[m.b] = (pl.legs[m.b] ?? 0) + m.score[1] - m.score[0];
    if (m.winner) pl.mw[m.winner] = (pl.mw[m.winner] ?? 0) + 1;
  }
  for (const [id, place] of Object.entries(inst.places ?? {})) if (place === 'W') pl.nw[id] = (pl.nw[id] ?? 0) + 1;
  for (const [id, place] of Object.entries(inst.places ?? {})) pl.points[id] = (pl.points[id] ?? 0) + (pts[place] ?? 0);
  pl.nights++;
}

// ---- Winmau World Masters: Vorrunde ----
// Holder nach PDC-Rangliste (inkl. Spieler mit Karte)
const holdersByRank = state => idsOf(orderOfMerit(state, 'pdc')).filter(id => (id === 'P' ? state.player.tour === 'tour' : getPlayer(state, id)?.tier === 'tour'));
// Gesetzt (K.-o.): Platz 25–56. Gruppenphase (Version 238): Holder ab Platz 57 + Top 8 des Vorjahres von Challenge und Development Tour
// + je Top 4 von Women's Series, Nordic & Baltic, Asian Tour, CDC, DPA, DPNZ, African Darts Group, CDLC + 4 JDC-Talente (max. 128 → Vierergruppen).
// Doppelt Qualifizierte zählen einmal, ohne Nachrücker (dann vereinzelt Dreiergruppen).
const PRELIM_SEC = ['women', 'nb', 'asia', 'cdc', 'dpa', 'dpnz', 'adg', 'cdlc'];
// Version 238 (Nutzerwunsch): höchstens 128 in der Gruppenphase → 32 Gruppen à 4 (vereinzelt 3): Holder ab Platz 57 (72) + CT/Dev je Top 8
// + 8 Nebentouren je Top 4 + 4 JDC, ohne Nachrücker
export const PRELIM_SEC_TOP = 4;
export function mastersPrelimField(state, withPlayer) {
  const h = holdersByRank(state).filter(id => withPlayer || id !== 'P');
  const seeds = h.slice(24, 56), used = new Set(h);
  const pool = h.slice(56), y = state.date.year - 1;
  const ok = id => id && (withPlayer || id !== 'P');
  const add = (ids, n = 8) => ids.filter(ok).slice(0, n).forEach(id => { if (!used.has(id)) { used.add(id); pool.push(id); } });   // ohne Nachrücker
  // Version 232: für das Vorjahr 2025 die echten Top 8 (Nutzerliste, nach Namen); ohne Liste (ADG) wie bisher
  const norm = n => String(n ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const real = key => y === 2025 && OOM_2025[key] ? OOM_2025[key].map(n => Object.values(state.world.players).find(p => p.tier !== 'retired' && norm(p.name) === norm(n))?.id ?? (norm(state.player.name) === norm(n) ? 'P' : null)).filter(Boolean) : null;
  // Version 239: CT/Dev/Women's Series = Top ohne Tourcard (junge Holder spielen die Dev Tour mit und sind ohnehin über die Holder-Rangliste dabei)
  const noCard = id => (id === 'P' ? state.player.tour !== 'tour' : getPlayer(state, id)?.tier !== 'tour');
  for (const type of ['challenge', 'dev']) add(real(type) ?? idsOf(orderOfMerit(state, type, y)).filter(noCard));
  // African Darts Group (Version 233, Nutzerwunsch): die 8 nach Average besten Afrikaner des Pools (Südliches Afrika + übriges Afrika, ohne Karte)
  const adg = () => Object.values(state.world.players).filter(p => ['safrica', 'africa'].includes(p.circuit) && p.tier === 'secondary').sort((a, b) => b.avg - a.avg).map(p => p.id);
  for (const c of PRELIM_SEC) add(real(c) ?? (c === 'adg' ? adg() : secondaryOrder(state, c, y).filter(noCard)), PRELIM_SEC_TOP);   // Version 238: Nebentouren je Top 4 (ohne Tourcard)
  const jdc = real('jdc');   // 2026: JDC-Vertreter 2025 (Liste mit Nachrücker), sonst die 4 stärksten Talente bis 18
  if (jdc) jdc.filter(id => !used.has(id)).slice(0, 4).forEach(id => { used.add(id); pool.push(id); });   // Version 235: 4 Plätze, schon Qualifizierte überspringen
  else playersOfTier(state, 'dev').filter(p => p.age <= 18 && !used.has(p.id)).sort((a, b) => b.avg - a.avg).slice(0, 4).forEach(p => { used.add(p.id); pool.push(p.id); });
  return { seeds, pool };
}

// ---- World Series (Version 137) ----
// 8 PDC-Einladungen: die Premier-League-Spieler des Jahres (sonst Top 8 PDC), davon 0–2 durch andere Top-16-Spieler ersetzt (nie du);
// dazu 8 regionale Spieler: die aktuell stärksten (Average) der Region – egal ob Tourcard, Challenge Tour oder Nebentour.
export const WS_REGIONS = {
  'ws-bah': { label: 'Asien', nations: ['JP', 'CN', 'HK', 'MO', 'PH', 'SG', 'MY', 'TH', 'IN', 'BH'] },
  'ws-sau': { label: 'Asien', nations: ['JP', 'CN', 'HK', 'MO', 'PH', 'SG', 'MY', 'TH', 'IN', 'BH'] },
  'ws-nor': { label: 'Skandinavien & Baltikum', nations: ['DK', 'SE', 'NO', 'FI', 'EE', 'LV', 'LT'] },
  'ws-us': { label: 'USA & Kanada', nations: ['US', 'CA'] },
  'ws-aus': { label: 'Australien & Neuseeland', nations: ['AU', 'NZ'], min: { NZ: 1 } },
  'ws-nz': { label: 'Australien & Neuseeland', nations: ['AU', 'NZ'], min: { NZ: 4 } },
};
const WS_SWAP = [0.3, 0.45, 0.25];                     // Chance auf 0 / 1 / 2 Nicht-PL-Spieler unter den Einladungen
export function wsInvites(state, rng, pdc = idsOf(orderOfMerit(state, 'pdc'))) {
  const pl = state.pl?.[state.date.year]?.players?.length === 8 ? [...state.pl[state.date.year].players] : pdc.slice(0, 8);
  const r = rng.float(0, 1), n = r < WS_SWAP[0] ? 0 : r < WS_SWAP[0] + WS_SWAP[1] ? 1 : 2;
  const others = rng.shuffle(pdc.slice(0, 16).filter(id => !pl.includes(id)));
  const out = rng.shuffle(pl.filter(id => id !== 'P')).slice(n).concat(pl.includes('P') ? ['P'] : []);
  return [...out, ...others.slice(0, 8 - out.length)];
}
const wsStrength = p => p.avg ?? targetAverage(p.attrs ?? { sco: 0 });
export function wsLocals(state, evId, used) {
  const reg = WS_REGIONS[evId];
  if (!reg) return [];
  const cands = [...Object.values(state.world.players), state.player]
    .filter(p => reg.nations.includes(p.nation) && !used.has(p.id) && !['retired', 'amateur'].includes(p.tier) && (p.id !== 'P' || p.tour === 'tour'))
    .sort((a, b) => wsStrength(b) - wsStrength(a));
  const out = [];
  for (const [nat, k] of Object.entries(reg.min ?? {})) cands.filter(p => p.nation === nat).slice(0, k).forEach(p => out.push(p.id));
  for (const p of cands) { if (out.length >= 8) break; if (!out.includes(p.id)) out.push(p.id); }
  out.forEach(id => used.add(id));
  return out.sort((a, b) => wsStrength(getPlayer(state, b)) - wsStrength(getPlayer(state, a)));
}

// ---- Felder ----
function computeField(state, ev) {
  const rng = fieldRng(state, ev), y = state.date.year;
  const pdc = idsOf(orderOfMerit(state, 'pdc')), pt = idsOf(orderOfMerit(state, 'protour'));
  const used = new Set();
  switch (ev.fmt) {
    case 'masters': {                        // Tour-Modus: Top 24 + 8 Qualifikanten der Vorrunde (fehlen sie noch: Platz 25–32)
      if (state.mode !== 'nsd') return pdc.slice(0, 24);
      const top = holdersByRank(state).slice(0, 24);
      top.forEach(id => used.add(id));
      return [...top, ...take(qualOf(state).mastersQ ?? [], 8, used), ...take(holdersByRank(state).slice(24), 32 - used.size, used)];
    }
    case 'matchplay': case 'wgp': return [...take(pdc, 16, used), ...take(pt, 16, used)];
    case 'ec': return idsOf(orderOfMerit(state, 'eto')).slice(0, 32);
    case 'pcf': return idsOf(orderOfMerit(state, 'pco')).slice(0, 64);
    case 'ukopen': return ukOpenField(state, rng);
    case 'ws': {                             // Version 137: 8 Einladungen (gesetzt) + 8 regionale Spieler
      const inv = wsInvites(state, rng, pdc).sort((a, b) => pdc.indexOf(a) - pdc.indexOf(b));
      inv.forEach(id => used.add(id));
      const loc = wsLocals(state, ev.id, used);
      return [...inv, ...loc, ...take(pdc.slice(16, 64), 16 - inv.length - loc.length, used)];   // zu wenige Regionale: PDC 17–64
    }
    case 'wsf': {
      const ws = orderOfMerit(state, 'ws').filter(x => x.money > 0).map(x => x.p.id);
      return [...take(ws, 24, used), ...take(pdc, 24 - used.size, used)];
    }
    case 'gsq': {                            // alle Holder ohne direkten Grand-Slam-Platz
      const d = gsDirect(state), direct = new Set([...d.pdc, ...d.sec]);
      return holderIds(state, pdc).filter(id => !direct.has(id));
    }
    case 'gsod': {                           // Töpfe nach PDC-Rangliste, Nebentouren zuletzt
      const d = gsDirect(state);
      [...d.pdc, ...d.sec].forEach(id => used.add(id));
      const main = [...d.pdc, ...take(qualOf(state).gsqSurvivors ?? [], GS_FIELD - used.size, used)];
      main.push(...take(holderIds(state, pdc), GS_FIELD - used.size, used));      // fehlende Plätze: PDC-Rangliste
      const rk = id => { const i = pdc.indexOf(id); return i < 0 ? 999 : i; };
      return [...main.sort((a, b) => rk(a) - rk(b)), ...d.sec];
    }
    case 'wmq': {                            // Last Chance: alle Holder ohne WM-Platz
      const direct = new Set(wmDirect(state));
      return pdc.filter(id => !direct.has(id) && (id === 'P' ? state.player.tour === 'tour' : getPlayer(state, id)?.tier === 'tour'));
    }
    case 'wm': {
      const q = qualOf(state), direct = wmDirect(state);
      direct.forEach(id => used.add(id));
      const tchq = take(q.wmqSurvivors ?? [], 128 - used.size, used);
      const all = [...direct, ...tchq, ...take(pdc, 128 - used.size, used)];   // fehlende Plätze: PDC-Rangliste
      const ord = q.wmOrder ?? pdc, rk = id => { const i = ord.indexOf(id); return i < 0 ? 1e4 + all.indexOf(id) : i; };
      return all.sort((a, b) => rk(a) - rk(b));                                // Version 201: nach PDC-Platz (für Gruppe A/B/C)
    }
    case 'pln': return plNightField(state, ev.plNight ?? 1);
    case 'plf': return plTable(state).slice(0, 4).map(x => x.id);
    case 'wcod': return Object.values(wcTeams(state)).sort((a, b) => b.strength - a.strength).map(t => t.id);
    default: return [];
  }
}

// Gesetzte zuerst, Rest zugelost
function arrange(state, ev, ids) {
  const n = SEEDS[ev.fmt] ?? 0;
  // Version 201 – neuer WM-Modus (128): Gruppe A = Top 32 der qualifizierten Spieler nach PDC-OOM (gesetzt, Setzpositionen),
  // Gruppe B = Platz 33–64 (zufällig auf die Positionen 33–64), Gruppe C = übrige 64 (zufällig auf 65–128). Mit der Setzreihenfolge
  // (Position s spielt gegen 129 − s) trifft in Runde 1 jeder A- und jeder B-Spieler auf einen C-Spieler; Runde 2: Sieger A/C gegen Sieger B/C.
  if (ev.fmt === 'wm' && ids.length === 128) { const r = fieldRng(state, ev); return [...ids.slice(0, 32), ...r.shuffle(ids.slice(32, 64)), ...r.shuffle(ids.slice(64))]; }
  return [...ids.slice(0, n), ...fieldRng(state, ev).shuffle(ids.slice(n))];
}

// Feld abrufen; ab der Event-Woche fixiert. withPlayer=false → Spieler wird durch Nachrücker ersetzt
// (Ausnahme Premier League / World Cup: dort spielt er automatisch mit).
export function majorField(state, ev, withPlayer) {
  const q = qualOf(state);
  let field = q[ev.id];
  if (!field) {
    field = arrange(state, ev, computeField(state, ev));
    if (state.date.week >= ev.week) q[ev.id] = field;
  }
  if (withPlayer || !field.includes('P') || ev.cat === 'pl' || ev.team) return [...field];
  // Version 221: Holder-Qualifier (WM/Grand Slam) – Nachrücker nur aus dem Qualifier-Kreis, nie direkt Qualifizierte aus der Rangliste
  const all = ['wmq', 'gsq'].includes(ev.fmt) ? computeField(state, ev) : computeField(state, ev).concat(idsOf(orderOfMerit(state, 'pdc')));
  const reserve = all.find(id => id !== 'P' && !field.includes(id) && !String(id).startsWith('W:'));
  return field.map(id => (id === 'P' ? reserve : id)).filter(Boolean);
}

export const autoPlayer = (state, ev) => (ev.cat === 'pl' || ev.team) && majorField(state, ev, true).includes('P');

const RANK_NOTE = { pcf: [['pco', 'PC-OOM-Platz']], ec: [['eto', 'ET-OOM-Platz']], matchplay: [['pdc', 'PDC-Platz'], ['protour', 'Pro-Tour-Platz']], wgp: [['pdc', 'PDC-Platz'], ['protour', 'Pro-Tour-Platz']] };
export function majorEligibility(state, ev) {
  const field = majorField(state, ev, true);
  if (field.includes('P')) return { ok: true };
  const rule = RULE_TEXT[ev.fmt] ?? 'Qualifikation nötig';
  const p = state.player;
  const types = RANK_NOTE[ev.fmt] ?? [['pdc', 'PDC-Platz']];     // die Rangliste(n), nach denen sich das Feld richtet
  const rank = p.tour === 'tour' ? ` (du: ${types.map(([t, l]) => `${l} ${orderOfMerit(state, t).findIndex(x => x.p.id === 'P') + 1}`).join(' · ')})` : '';
  return { ok: false, reason: `${rule}${rank}` };
}

// Team-/Spielerobjekt für World-Cup-IDs
export function teamOf(state, id) { return qualOf(state).wcTeams?.[id] ?? null; }
export const teamPrizeShare = 0.5;
export const clampRank = r => clamp(r, 1, 999);
export { moneyOf };
