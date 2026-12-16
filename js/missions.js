// New Star Darts (DOM-frei, Version 273): Missionen – feste Ausgangslagen mit Hintergrundgeschichte und klarem Ziel (statt freier Karriere).
// Jede Mission baut ihren Spielstand selbst (teils mit vorab simulierter Saison), `missionCheck` prüft nach jeder Navigation Erfolg/Scheitern.
// Laufende Mission liegt im eigenen Slot 'M'; Karriere-Missionen lassen sich nach Erfolg als normale Karriere weiterspielen.
import { newNsdCareer, newRealCareer, realPlayers, realStartFor, realStartSkills, syncAttrs, TRAINABLE, SKILL_LEVELS, NSD_START, DROP_FOR_PLAYER } from './nsd.js';
import { nextWeek } from './season.js';
import { eventsInWeek, shownTo, findEvent } from './calendar.js';
import { eventStatus, enterEvent, simulateRest, nextSub, closeEvent, newInstance, simulateRoundAI, nextRound, startManualMatch, playerMatch } from './tournaments.js';
import { orderOfMerit, rankOf } from './rankings.js';
import { plState, plTable, wcForceTeam } from './majors.js';
import { weekIndex } from './career.js';
import { getPlayer, addAmateurs } from './world.js';
import { attrsForAverage } from './player.js';
import { nationName } from '../data/nations.js';
import { addNews } from './news.js';
import { achievementCtx } from './life.js';
import { ACHIEVEMENTS } from '../data/achievements.js';
import { RNG, hashSeed } from './rng.js';
import { randomName } from '../data/names.js';
import { clampAngle, ANGLE_DEFAULT } from './obstruction.js';

export const MISSION_SLOT = 'M';
// Version 311: echte Premier-League-Teilnehmer 2026 (Mission „Play-off-Jagd“)
export const PL_REAL_2026 = ['Luke Littler', 'Luke Humphries', 'Gian van Veen', 'Stephen Bunting', 'Gerwyn Price', 'Josh Rock', 'Jonny Clayton', 'Michael van Gerwen'];
const fill = v => Array.from({ length: SKILL_LEVELS }, (_, i) => Math.max(0, Math.min(3, v - 3 * i)));
export function setSkills(p, v) { for (const t of TRAINABLE) p.skills[t.key] = fill(typeof v === 'object' ? v[t.key] : v); syncAttrs(p); }
const setStar = (p, lvl) => { p.star = { level: lvl, xp: 0 }; p.starSeen = { level: lvl, xp: 0 }; syncAttrs(p); };
const clearPopups = s => { s.interview = null; s.lifeEvent = null; s.dilemma = null; s.articles = []; };
const before = (s, y, w) => s.date.year < y || (s.date.year === y && s.date.week < w);
// Version 278: auch als realer Spieler (Name/Nation des Profis; die Ausgangslage der Mission bleibt) und mit eigenem Einsteckwinkel
const realOf = form => (form.real ? realPlayers().find(r => r.name === form.real) ?? null : null);
const nameOf = form => {
  const r = realOf(form); if (r) { const [first, ...rest] = r.name.split(' '); return { first, last: rest.join(' '), nation: r.nation, woman: !!r.woman }; }
  return { first: (form.first || 'Max').trim(), last: (form.last || 'Mustermann').trim(), nation: form.nation || 'DE' };
};
// Den KI-Doppelgänger des gewählten Profis umbenennen (fiktiver Name, Daten/Platz bleiben) – kein zweiter Spieler mit deinem Namen
function claimIdentity(s, form) {
  const n = nameOf(form), p = s.player, name = `${n.first} ${n.last}`;
  Object.assign(p, { name, first: n.first, last: n.last, nation: n.nation, angle: Math.round(clampAngle(form.angle ?? p.angle ?? ANGLE_DEFAULT)) });
  if (n.woman) p.woman = true; else delete p.woman;
  if (!realOf(form)) return s;
  const used = new Set(Object.values(s.world.players).map(x => x.name)), rng = new RNG(hashSeed('mission-real', name));
  for (const x of Object.values(s.world.players)) if (x.name === name && x.id !== 'P') { x.name = randomName(rng, x.nation, used, !!x.woman); x.twinOf = name; }   // twinOf: Version 305 (kein Teampartner)
  return s;
}
const base = (form, opts) => claimIdentity(newNsdCareer({ ...nameOf(form), ...opts }), form);

// Eine Woche automatisch spielen (für vorab simulierte Saisons): passende Turniere melden und komplett simulieren
function autoWeek(s, cats) {
  for (const ev of eventsInWeek(s, s.date.year, s.date.week)) {
    if (!cats.includes(ev.cat) || !shownTo(s, ev) || !eventStatus(s, ev).playable) continue;
    s.player.energy = 100;
    try { enterEvent(s, ev.id); } catch { continue; }
    for (;;) { simulateRest(s); if (!s.activeEvent.hasNext) break; nextSub(s); }
    closeEvent(s); clearPopups(s);
  }
}
// Bis zu Jahr/Woche weiterspielen (optional mit automatisch gespielten Turnieren)
export function simulateUntil(s, year, week, cats = null) {
  for (let n = 0; n < 400 && before(s, year, week) && !s.ended; n++) {
    clearPopups(s);
    if (cats) autoWeek(s, cats);
    if (s.activeEvent) { simulateRest(s); closeEvent(s); }
    clearPopups(s);
    if (!nextWeek(s)) break;
  }
  clearPopups(s); s.player.energy = 100;
  return s;
}
// Realen Spieler nach Ranglistenplatz übernehmen und auf den eigenen Namen umbenennen (Daten/Platz bleiben)
function realByRank(form, seed, pick) {
  const tmp = newNsdCareer({ first: 'X', last: 'Y', nation: 'DE', seed, base: true }), names = new Set(realPlayers().map(r => r.name));
  const oom = orderOfMerit(tmp, 'pdc').filter(x => x.p.id !== 'P' && names.has(x.p.name));
  const hit = pick(oom, tmp) ?? oom[1];
  const s = newRealCareer({ name: hit.p.name, seed });
  s.player.real = null; claimIdentity(s, form);
  s.news = [];
  return s;
}
const finish = (s, def, form) => {
  Object.assign(s, { slot: MISSION_SLOT, mission: { id: def.id, status: 'active', started: { ...s.date }, form: { ...nameOf(form), real: form.real ?? null, angle: s.player.angle } } });
  s.player.assessed = true; clearPopups(s); s.news = (s.news ?? []).slice(0, 5);
  const ctx = achievementCtx(s); s.achievements ??= {};                  // Startwerte zählen nicht als frische Meilensteine (keine Einblendungen)
  for (const a of ACHIEVEMENTS) if (!s.achievements[a.id] && a.check(ctx)) s.achievements[a.id] = { year: s.date.year, week: s.date.week, mission: true };
  s.msQueue = [];
  addNews(s, 'info', `🎯 Mission: ${def.name}`, def.goal);
  return s;
};

// Version 276: bereits gespielte Legs (Comeback-König) mit glaubwürdiger Statistik – zählt ganz normal in die Match-Statistik
const band = (st, sc) => { if (sc === 180) st.s180++; else if (sc >= 140) st.s140++; else if (sc >= 100) st.s100++; };
function visitScore(rng, avg, rem, win) {
  let sc = rng.chance(Math.max(0, avg - 60) / 650) ? 180 : Math.round(Math.max(0, Math.min(177, rng.normal(avg + 8 + (avg - 85) * 0.15, 19))));
  if (rem <= 170) sc = Math.min(sc, rem - 2 * rng.int(8, 20));     // Ansage auf ein Doppel
  return Math.max(0, Math.min(sc, rem - 2));
}
export function fakeLeg(rng, sts, avgs, w, starter) {
  const rem = [501, 501], vis = [0, 0], darts = [0, 0];
  for (let t = starter, tries = 0; ; t = 1 - t) {
    const st = sts[t]; let sc, d = 3;
    if (rem[t] <= 100 && rem[t] > 1) {
      if (t === w && (tries >= 2 || rng.chance((rem[t] <= 40 ? 0.8 : 0.62) + (avgs[t] - 85) * 0.012))) {   // Checkout
        d = rng.int(1, 3); sc = rem[t]; st.coAtt += rng.int(1, d); st.coHit++; st.hiFinish = Math.max(st.hiFinish, sc);
      } else if (rem[t] <= 50 || t === w) { if (t === w) tries++; st.coAtt += rng.int(1, 2); sc = rem[t] > 40 ? rem[t] - 2 * rng.int(8, 20) : 0; sc = Math.max(0, sc); }
      else sc = Math.max(0, rem[t] - 2 * rng.int(8, 20));
    } else sc = visitScore(rng, avgs[t], rem[t], t === w);
    if (vis[t] < 3) { st.f9p = (st.f9p ?? 0) + sc; st.f9d = (st.f9d ?? 0) + d; }
    band(st, sc); rem[t] -= sc; vis[t]++; darts[t] += d; st.points += sc; st.darts += d;
    if (rem[t] === 0) break;
  }
  const sw = sts[w]; sw.legsWon++; if (!sw.bestLeg || darts[w] < sw.bestLeg) sw.bestLeg = darts[w];
}

// ---------- Missionen ----------
export const MISSIONS = [
  {
    id: 'comeback', name: 'Comeback-König', kind: 'Match', icon: '👑',
    story: 'WM-Finale im Ally Pally gegen einen gleich starken Gegner. Die Nerven haben dich im Stich gelassen – 0:5 in Sätzen, im sechsten Satz liegst du 0:2 in Legs zurück. Er steht bei gut 100 Rest, du bei knapp 80 – und du bist am Wurf. Die Halle ist still, die Buchmacher haben dich abgeschrieben.',
    goal: 'Gewinne das WM-Finale trotz 0:5-Satz- und 0:2-Leg-Rückstand.',
    setup(form, seed) {
      const s = base(form, { age: 30, seed }), p = s.player;
      setSkills(p, 45); setStar(p, 45); p.rel.fans = 70; p.satisfaction = 60; s.stars = 400;
      simulateUntil(s, NSD_START.year, 51);                         // eine Saison ist vorab gelaufen
      const wm = findEvent(s, 'wm'), inst = newInstance(s, wm, 0, false, new RNG(s.rng));
      const top = orderOfMerit(s, 'pdc').map(x => x.p.id).filter(id => id !== 'P'), swap = inst.seedIds?.[1] ?? top[1];
      for (const m of inst.rounds[0].matches) { if (m.a === swap) m.a = 'P'; if (m.b === swap) m.b = 'P'; }
      if (inst.seedIds) inst.seedIds = inst.seedIds.map(id => (id === swap ? 'P' : id));
      Object.assign(inst, { withPlayer: true, playerAlive: true, big: top.slice(0, 16) });
      s.activeEvent = inst; s.week = { ...s.week, played: true, eventId: 'wm' };
      const rng = new RNG(s.rng);
      while (inst.current < inst.rounds.length - 1) {              // dein Weg ins Finale (gesetzt)
        const pm = playerMatch(inst), f = inst.rounds[inst.current].format;
        if (pm && !pm.winner) { const to = f.sets ?? f.legs, l = rng.int(0, to - 1); pm.winner = 'P'; pm.score = pm.a === 'P' ? [to, l] : [l, to]; }
        simulateRoundAI(s); nextRound(s);
      }
      // Version 274: du bist genau so stark wie dein Finalgegner; doppelt so viele Spielszenen
      const fm = inst.rounds.at(-1).matches[0], oppId = fm.a === 'P' ? fm.b : fm.a, sk = realStartSkills(getPlayer(s, oppId)?.avg ?? 98);
      setSkills(p, sk); setStar(p, Math.max(1, sk.men)); inst.sceneMult = 2;
      const live = startManualMatch(s), lm = live.m, me = live.me;
      lm.sets[me] = 0; lm.sets[1 - me] = 5; lm.legs[me] = 0; lm.legs[1 - me] = 2;
      // Version 276/279: die 5 verlorenen Sätze + 2 Legs mit echter Statistik – du Ø 76–81, Gegner Ø 98–103 (zählt in den End-Average)
      const tgt = []; tgt[me] = rng.int(76, 81); tgt[1 - me] = rng.int(98, 103);
      const avgOf = x => x.points / x.darts * 3;
      let best = null, legNo = 0;
      for (let tries = 0; tries < 400; tries++) {                    // so lange würfeln, bis beide Averages die Vorgabe treffen
        const st = lm.stats.map(x => ({ ...x })); let n = 0;
        for (let set = 0; set <= 5; set++) {
          const mine = set < 5 ? (rng.chance(0.5) ? 0 : rng.chance(0.7) ? 1 : 2) : 0, order = rng.shuffle([...Array(mine).fill(me), 1 - me, 1 - me]);
          if (set < 5) order.push(1 - me);                          // letztes Leg des Satzes gewinnt der Gegner
          for (const w of order) fakeLeg(rng, st, tgt, w, n++ % 2);
        }
        const err = Math.max(...[0, 1].map(i => Math.abs(avgOf(st[i]) - tgt[i])));
        if (!best || err < best.err) best = { st, err, n };
        if (err <= 0.6) break;
      }
      best.st.forEach((x, i) => Object.assign(lm.stats[i], x)); legNo = best.n;
      // Leg läuft schon: Gegner steht bei 100–105, du bei 77–82 (noch kein Dart aufs Doppel) – du bist am Wurf
      const rem = [0, 0]; rem[me] = rng.int(77, 82); rem[1 - me] = rng.int(100, 105);
      for (const i of [0, 1]) {
        let left = 501 - rem[i]; const v = [];
        for (let k = 0; k < 4; k++) { const sc = k === 3 ? left : Math.min(180, Math.max(26, Math.round(left / (4 - k) + rng.int(-25, 25)))); v.push({ score: sc, bust: false, rem: 501 - (501 - left) - sc }); left -= sc; }
        let r = 501; for (const x of v) { r -= x.score; x.rem = r; }
        lm.legVisits[i] = v; lm.legDarts[i] = 12; lm.legPoints[i] = 501 - rem[i]; lm.rem[i] = rem[i];
        lm.stats[i].points += 501 - rem[i]; lm.stats[i].darts += 12;
        for (const [k, x] of v.entries()) { band(lm.stats[i], x.score); if (k < 3) { lm.stats[i].f9p = (lm.stats[i].f9p ?? 0) + x.score; lm.stats[i].f9d = (lm.stats[i].f9d ?? 0) + 3; } }
      }
      lm.legIdx = legNo; lm.legStarter = 1 - me; lm.turn = me; lm.visit = { darts: [], start: lm.rem[me] };
      return finish(s, this, form);
    },
    check(s) {
      const i = s.activeEvent?.eventId === 'wm' ? s.activeEvent : null;
      if (i?.done) return i.place === 'W' ? 'won' : 'lost';
      const r = s.results?.find(x => x.eventId === 'wm');
      return r ? (r.place === 'W' ? 'won' : 'lost') : null;
    },
    progress(s) { const lm = s.activeEvent?.live?.m, me = s.activeEvent?.live?.me ?? 0; return lm ? `Sätze ${lm.sets[me]}:${lm.sets[1 - me]} · Legs ${lm.legs[me]}:${lm.legs[1 - me]}` : 'WM-Finale'; },
  },
  {
    id: 'playoff', name: 'Play-off-Jagd', kind: 'Turnier', icon: '🎤',
    realOnly: PL_REAL_2026,                                         // Version 312: nur als einer der echten acht PL-Spieler spielbar
    story: 'Premier League, Halbzeit. Nach acht Spieltagen bist du Tabellenletzter – die Fans spotten schon, du seist nur wegen deines Namens eingeladen worden. Acht Abende bleiben.',
    goal: 'Erreiche nach Spieltag 16 einen Play-off-Platz (Top 4 der Premier-League-Tabelle). Melde dich für jeden Spieltag an – an den PL-Abenden gibt es doppelt so viele Spielszenen.',
    setup(form, seed) {
      const s = base(form, { age: 29, seed }), p = s.player;
      setSkills(p, 40); setStar(p, 35); p.rel.fans = 55; p.satisfaction = 45; s.stars = 300;
      // Version 311: echte Premier-League-Aufstellung 2026 (keine fiktiven Spieler) – als realer PL-Profi nimmst du deinen eigenen Platz ein,
      // sonst ersetzt du den in der PDC-Rangliste Schwächsten der acht
      const pl = plState(s), ws = Object.values(s.world.players), oom = orderOfMerit(s, 'pdc').map(x => x.p.id), rk = id => (oom.indexOf(id) + 1) || 999;
      const ids = PL_REAL_2026.map(n => (n === p.name ? 'P' : ws.find(x => x.name === n && x.id !== 'P' && !x.twinOf && x.tier !== 'retired')?.id)).filter(Boolean);
      for (const id of oom) if (ids.length < 8 && id !== 'P' && !ids.includes(id) && !getPlayer(s, id)?.twinOf) ids.push(id);   // Absicherung
      if (!ids.includes('P')) ids.splice(ids.indexOf([...ids].sort((a, b) => rk(b) - rk(a))[0]), 1, 'P');
      Object.assign(pl, { players: ids.slice(0, 8), points: {}, legs: {}, nw: {}, mw: {} }); delete pl.order; plState(s);
      simulateUntil(s, NSD_START.year, 14);                         // Spieltage 1–8 laufen automatisch
      const t = plTable(s).filter(x => x.id !== 'P'), min = Math.min(...t.map(x => pl.points[x.id]));
      pl.points.P = Math.max(0, min - 2); pl.nw.P = 0; pl.mw.P = Math.min(pl.mw.P ?? 0, Math.min(...t.map(x => pl.mw[x.id] ?? 0)));
      pl.legs.P = Math.min(pl.legs.P ?? 0, Math.min(...t.map(x => pl.legs[x.id] ?? 0)));
      finish(s, this, form); s.mission.scenes = { cats: ['pl'], mult: 2 };   // Version 275: an PL-Abenden doppelt so viele Spielszenen
      s.mission.only = ['pl'];                                      // Version 311: Wochenansicht/Spielplan zeigen nur Premier-League-Spieltage
      return s;
    },
    check(s) {
      const pl = s.pl?.[NSD_START.year];
      if (!pl || pl.nights < 16) return null;
      const pos = plTable(s).findIndex(x => x.id === 'P');
      return pos >= 0 && pos < 4 ? 'won' : 'lost';
    },
    progress(s) {
      const pl = s.pl?.[NSD_START.year]; if (!pl) return '';
      const pos = plTable(s).findIndex(x => x.id === 'P') + 1;
      return `Spieltag ${pl.nights}/16 · Platz ${pos} · ${pl.points.P ?? 0} Punkte`;
    },
  },
  {
    id: 'patrone', name: 'Letzte Patrone', kind: 'Karriere', icon: '🎯', cont: true,
    story: 'Dein letztes Tourcard-Jahr. Die Form ist weg, das Selbstvertrauen auch, und in der Rangliste bist du weit abgeschlagen. Wenn du die Karte jetzt nicht rettest, war es das mit dem Profidarts.',
    goal: 'Sichere dir die Tourcard über das Jahr 2027 hinaus – über die Top 64 der Order of Merit oder notfalls über die Q-School.',
    setup(form, seed) {
      const s = base(form, { age: 31, seed }), p = s.player;
      setSkills(p, 8); setStar(p, 6);
      simulateUntil(s, NSD_START.year + 1, 3, ['pc']);              // Saison 2026 ist gelaufen (nur Players Championships)
      p.cardUntil = NSD_START.year + 1;                             // letztes Kartenjahr
      setSkills(p, 3); p.satisfaction = 8; p.rel.fans = 8; p.momentum = -4; s.stars = Math.min(s.stars ?? 0, 25);
      return finish(s, this, form);
    },
    check(s) {
      const y = NSD_START.year + 1;
      if (s.ended || (s.date.year > y && !s.lastChance && s.player.tour !== 'tour' && s.date.week > 2)) return 'lost';   // Version 295: ohne Karte nach der Last Chance
      if (s.date.year > y && !s.lastChance && s.player.tour === 'tour' && (s.player.cardUntil ?? 0) > y) return 'won';
      return null;
    },
    progress(s) { return `PDC-Rang ${rankOf(s, 'pdc', 'P') ?? '–'} · Top 64 sichert die Karte`; },
  },
  {
    id: 'rueckkehr', name: 'Rückkehr des Champions', kind: 'Karriere', icon: '🏆', cont: true,
    story: 'Zweimal Weltmeister, dann der Absturz: Verletzungen, Frust, Rücktritt. Drei Jahre später juckt es wieder. Bei der Q-School hast du die Karte knapp verpasst – also Challenge Tour, mit rostigem Arm, aber mit dem Kopf eines Champions.',
    goal: 'Gewinne bis Ende 2028 einen Major-Titel und beende 2028 in den Top 16 der Order of Merit.',
    setup(form, seed) {
      const s = base(form, { age: 38, seed }), p = s.player, y = NSD_START.year;
      setSkills(p, 22); setStar(p, 30); p.rel.fans = 50; p.satisfaction = 40; s.stars = 60; p.exp = 10;
      Object.assign(p, { tour: 'none', cardUntil: null, cardVia: null, qschoolYear: y }); s.openTour = true;   // Q-School 2026 knapp verpasst → Challenge Tour offen   // ohne Karte: Challenge Tour / Q-School
      const r = Object.values(s.world.players).find(x => x.name === DROP_FOR_PLAYER);
      if (r && r.tier !== 'tour') Object.assign(r, { tier: 'tour', cardUntil: y, cardVia: `Tourcard ${y}` });   // sein Platz bleibt bei den 128
      return finish(s, this, form);
    },
    check(s) {
      const end = NSD_START.year + 2, major = (s.results ?? []).some(r => r.cat === 'major' && r.place === 'W');
      if (s.date.year <= end) return null;
      return major && (rankOf(s, 'pdc', 'P') ?? 999) <= 16 ? 'won' : 'lost';
    },
    progress(s) { return `Major-Titel: ${(s.results ?? []).some(r => r.cat === 'major' && r.place === 'W') ? 'ja' : 'noch nicht'} · PDC-Rang ${rankOf(s, 'pdc', 'P') ?? '–'}`; },
  },
  {
    id: 'phoenix', name: 'Phönix', kind: 'Karriere', icon: '🔥', cont: true,
    story: 'Vor einem Jahr warst du einer der Besten der Welt. Dann die schwere Rückenverletzung, Monate ohne Pfeil in der Hand. Die Rangliste ist abgerutscht, die Technik eingerostet – aber der Hunger ist größer denn je.',
    goal: 'Zurück in die Top 16 der Order of Merit nach der WM 2026.',
    setup(form, seed) {
      const s = realByRank(form, seed, oom => oom.find(x => x.rank >= 26 && x.rank <= 34 && x.p.tier === 'tour')), p = s.player;
      setSkills(p, 30); setStar(p, 32); p.rel.fans = 55; p.satisfaction = 40;
      return finish(s, this, form);
    },
    check(s) { if (s.date.year <= NSD_START.year) return null; return (rankOf(s, 'pdc', 'P') ?? 999) <= 16 ? 'won' : 'lost'; },
    progress(s) { return `PDC-Rang ${rankOf(s, 'pdc', 'P') ?? '–'} · Ziel Top 16`; },
  },
  {
    id: 'pleite', name: 'Pleitegeier', kind: 'Karriere', icon: '💸', cont: true,
    story: 'Ein Riesenskandal: Fotos, Schlagzeilen, Shitstorm. Alle Sponsoren sind abgesprungen, der Manager hat hingeschmissen, das Konto ist leer. Erst mal will keine Marke mehr etwas mit dir zu tun haben – und deine Tourcard läuft aus.',
    goal: 'Beende die Saison 2026 mit mindestens 250 ★ auf dem Konto und behalte deine Tourcard.',
    setup(form, seed) {
      const s = realByRank(form, seed, (oom, t) => oom.find(x => x.rank >= 45 && x.rank <= 62 && x.p.tier === 'tour' && x.p.cardUntil === t.date.year)
        ?? oom.find(x => x.rank >= 45 && x.rank <= 62 && x.p.tier === 'tour')), p = s.player;
      s.stars = 0; p.rel.fans = 12; p.rel.sponsors = 0; p.rel.manager = 0; p.satisfaction = 15; p.momentum = -3;
      p.cardUntil = s.date.year;                                    // Karte läuft aus: Top 64 nötig
      s.team = { ...(s.team ?? {}), manager: null };
      s.nsdSponsors = { active: [], offer: null, blockUntil: weekIndex(s) + PLEITE.block };
      (s.flags ??= {}).localSponsor = true; s.flags.scandal = { year: s.date.year, factor: PLEITE.slow };
      return finish(s, this, form);
    },
    check(s) {
      if (s.date.year <= NSD_START.year) return null;
      return (s.stars ?? 0) >= PLEITE.goal && s.player.tour === 'tour' ? 'won' : 'lost';
    },
    progress(s) { return `${Math.floor(s.stars ?? 0)}/${PLEITE.goal} ★ · PDC-Rang ${rankOf(s, 'pdc', 'P') ?? '–'}`; },
  },
  {
    id: 'thron', name: 'Thronfolger', kind: 'Karriere', icon: '🥇', cont: true,
    story: 'Seit Jahren immer nur Zweiter. Die Nummer 1 scheint unantastbar, die Presse nennt dich den ewigen Kronprinzen. Diese Saison soll das anders werden.',
    goal: 'Werde bis nach der WM 2026 die Nummer 1 der Order of Merit.',
    setup(form, seed) {
      const s = realByRank(form, seed, oom => oom.find(x => x.rank === 2));
      return finish(s, this, form);
    },
    check(s) { if (s.date.year <= NSD_START.year) return null; return rankOf(s, 'pdc', 'P') === 1 ? 'won' : 'lost'; },
    progress(s) {
      const o = orderOfMerit(s, 'pdc'), me = o.find(x => x.p.id === 'P'), top = o[0];
      return me?.rank === 1 ? 'Platz 1 – halte ihn bis nach der WM' : `Platz ${me?.rank ?? '–'} · ${Math.round((top?.money ?? 0) - (me?.money ?? 0))} ★ Rückstand`;
    },
  },
  {
    // Version 305: World Cup of Darts für dein Land gewinnen – Partner = bester Spieler deiner Nation; gibt es keinen, ein erfundener Amateur
    // mit passendem Namen (Ø je Match 70–90, Version 308), der mit jedem Sieg besser wird (+2 auf beide Grenzen, höchstens 100)
    id: 'worldcup', name: 'Für dein Land', kind: 'Match', icon: '🌍',
    story: 'World Cup of Darts in Frankfurt: zwei Spieler, eine Nation. Dein Land hat diesen Titel noch nie geholt – dieses Jahr soll es so weit sein. An deiner Seite steht der beste Spieler deiner Heimat. Und gibt es keinen, springt ein Amateur ein, der über sich hinauswachsen will.',
    goal: 'Gewinne mit deiner Nation den World Cup of Darts. Jedes Match macht dich stärker – Siege und gute Averages am meisten.',
    setup(form, seed) {
      const s = base(form, { age: 27, seed }), p = s.player;
      // Version 306/309: realer Profi → Startwerte wie bei einer neuen Karriere (`realStartFor`), fiktiv → überall 15; jeweils mindestens 15 (`WC_MIN_SKILL`)
      const r = realOf(form), sk0 = r ? realStartFor(r) : { sco: 0, fin: 0, foc: 0, cal: 0, men: 0 }, sk = Object.fromEntries(Object.entries(sk0).map(([k, v]) => [k, Math.max(WC_MIN_SKILL, v)]));
      simulateUntil(s, NSD_START.year, WC_WEEK);
      setSkills(p, sk); setStar(p, sk.men); p.rel.fans = 45; s.stars = 150; p.idle = {}; p.warned = {};   // nach der Vorab-Saison (kein Formverlust)
      const mates = Object.values(s.world.players).filter(x => x.nation === p.nation && x.tier !== 'retired' && !x.rival && !x.twinOf).sort((a, b) => b.avg - a.avg);
      let mate = mates[0];
      if (!mate) {                                                     // kein Landsmann im Pool → erfundener Amateur mit passendem Namen
        mate = addAmateurs(s, p.nation, 1)[0];
        Object.assign(mate, { avg: WC_MATE.start, avgRange: [...WC_MATE.range], attrs: attrsForAverage(WC_MATE.start, new RNG({ s: hashSeed('wcmate', seed) })) });
      }
      wcForceTeam(s, mate.id);
      const fin = finish(s, this, form);
      Object.assign(fin.mission, { mate: mate.id, w0: s.stats.career.wins ?? 0, bumped: 0, m0: s.stats.career.matches ?? 0, grown: 0 });
      addNews(s, 'info', `🌍 Team ${nationName(p.nation)}: du und ${mate.name}`, mate.avgRange ? `${mate.name} ist Amateur (Ø ${mate.avgRange[0]}–${mate.avgRange[1]}) – mit jedem Sieg wächst er über sich hinaus.` : `Gemeinsam mit ${mate.name} (Ø ${mate.avg}) holst du den Titel für ${nationName(p.nation)}.`);
      try { enterEvent(s, 'wcod'); } catch { /* Lobby über die Wochenansicht */ }
      return s;
    },
    check(s) {
      const mi = s.mission, mate = mi?.mate && getPlayer(s, mi.mate);
      const wins = (s.stats.career.wins ?? 0) - (mi?.w0 ?? 0);
      while (mate?.avgRange && (mi.bumped ?? 0) < wins) {                    // Amateur steigert sich mit jedem Sieg
        mi.bumped = (mi.bumped ?? 0) + 1;
        const [lo, hi] = mate.avgRange, nh = Math.min(WC_MATE.cap, hi + WC_MATE.step), nl = Math.min(nh - 10, lo + WC_MATE.step);
        mate.avgRange = [nl, nh]; mate.avg = Math.round((nl + nh) / 2 * 10) / 10;
      }
      // Version 307: eigene Fähigkeiten wachsen nach jedem Match (nur nach oben) – Sieg und guter Average bringen am meisten, der Zielkreis wird kleiner
      const played = (s.stats.career.matches ?? 0) - (mi?.m0 ?? 0);
      if (mi && played > (mi.grown ?? 0)) {
        const fresh = (s.form ?? []).slice(0, Math.min(5, played - (mi.grown ?? 0))).reverse();
        for (const f of fresh) { const g = wcGrowth(s.player, f); if (g) addNews(s, 'star', `📈 Formschub: ${g}`, f.w ? 'Der Sieg beflügelt dich – du wirfst immer sicherer.' : 'Trotz Niederlage: Du findest immer besser in dein Spiel.'); }
        mi.grown = played;
      }
      const i = s.activeEvent?.eventId === 'wcod' ? s.activeEvent : null;
      if (i?.done) return i.place === 'W' ? 'won' : 'lost';
      const r = s.results?.find(x => x.eventId === 'wcod' && x.year === NSD_START.year);
      return r ? (r.place === 'W' ? 'won' : 'lost') : (s.date.year > NSD_START.year || s.date.week > WC_WEEK ? 'lost' : null);
    },
    progress(s) {
      const mate = s.mission?.mate && getPlayer(s, s.mission.mate);
      return `Team ${nationName(s.player.nation)} · ${mate?.name ?? 'Partner'} ${mate?.avgRange ? `(Ø ${mate.avgRange[0]}–${mate.avgRange[1]})` : `(Ø ${mate?.avg ?? '–'})`}`;
    },
  },
];
// Version 307: Formschub je Match in „Für dein Land“ – Sieg: Scoring/Finishing +6, Fokus/Rechnen +3; dazu je 4 Punkte Average über 80 +1 auf Scoring/Finishing (max. +4);
// Niederlage: nur der Average-Bonus (mind. +1 Scoring/Finishing). Nie negativ, höchstens 60.
export function wcGrowth(p, f) {
  const avgBonus = Math.max(0, Math.min(4, Math.floor(((f?.a ?? 0) - 80) / 4)));
  const add = f?.w ? { sco: 6 + avgBonus, fin: 6 + avgBonus, foc: 3, cal: 3 } : { sco: Math.max(1, avgBonus), fin: Math.max(1, avgBonus) };
  const out = [];
  for (const [k, n] of Object.entries(add)) {
    const arr = p.skills?.[k]; if (!arr) continue;
    let got = 0; for (let j = 0; j < n; j++) { const i = arr.findIndex(v => v < 3); if (i < 0) break; arr[i]++; got++; }
    if (got) out.push(`${TRAINABLE.find(t => t.key === k)?.label ?? k} +${got}`);
  }
  syncAttrs(p);
  return out.join(', ');
}
export const WC_MIN_SKILL = 15, WC_WEEK = 24, WC_MATE = { start: 80, range: [70, 90], step: 2, cap: 100 };   // Version 308: 70–90 statt 50–80
export const PLEITE = { goal: 250, block: 20, slow: 0.35 };   // Ziel kalibriert: passiver Bot ≈ 100 ★
export const missionById = id => MISSIONS.find(m => m.id === id);

export function startMission(id, form = {}, seed = Date.now() % 1e9) {
  const def = missionById(id);
  if (!def) throw new Error('Unbekannte Mission');
  if (def.realOnly && !def.realOnly.includes(form.real)) form = { ...form, real: def.realOnly[0] };   // Version 312: nur vorgegebene reale Spieler
  return def.setup(form, seed);
}
// Nach jeder Aktion: Ziel erreicht oder verfehlt? → status 'won'/'lost' (einmalig)
export function missionCheck(s) {
  const m = s?.mission;
  if (!m || m.status !== 'active') return null;
  const r = missionById(m.id)?.check(s) ?? null;
  if (r) { m.status = r; m.endedAt = { ...s.date }; }
  return r;
}
export const missionProgress = s => (s?.mission ? missionById(s.mission.id)?.progress(s) ?? '' : '');
