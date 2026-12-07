// New Star Darts (DOM-frei, Version 290): Karriere vorspulen – ein Bot spielt Woche für Woche automatisch
// (Turniere melden + simulieren; Interviews/Ereignisse/Dilemmas zufällig; keine umstrittenen Sponsoren, freie Punkte bleiben liegen).
// Version 292: wählbar (SIM_OPTS) – Training, Bier, Beziehungspflege, Sponsoren, Manager, Lifestyle-Käufe, Darts/Zubehör, Fitnesstrainer.
// Käufe bewusst zurückhaltend: nur mit großem Polster (Guthaben ≥ 4–6 × Preis), höchstens ein Kauf je Art alle 8–16 Wochen, jeweils der günstigste nächste Schritt.
import * as N from './nsd.js';
import * as T from './skilltrain.js';
import * as L from './life.js';
import * as C from './career.js';
import { RNG } from './rng.js';
import { eventsInWeek, shownTo } from './calendar.js';
import { eventStatus, enterEvent, simulateRest, nextSub, closeEvent } from './tournaments.js';
import { nextWeek } from './season.js';
import { DRINKS, DARTS } from '../data/gear.js';
import { LIFESTYLE } from '../data/lifestyle.js';

export const SIM_TRAIN_Q = 0.6;                   // Trainingserfolg wie ein durchschnittlicher Spieler
export const SIM_OPTS = [
  { key: 'train', label: 'Selbst trainieren', on: true }, { key: 'drinks', label: 'Bier bei wenig Energie', on: true },
  { key: 'care', label: 'Beziehungen pflegen', on: true }, { key: 'sponsors', label: 'Sponsoren annehmen', on: true },
  { key: 'lifestyle', label: 'Lifestyle kaufen & reparieren', on: false }, { key: 'gear', label: 'Darts & Zubehör kaufen', on: false },
  { key: 'manager', label: 'Manager wählen', on: true }, { key: 'trainer', label: 'Fitnesstrainer buchen', on: false },
];
export const simDefaults = () => Object.fromEntries(SIM_OPTS.map(o => [o.key, o.on]));
export const SIM_BUY = { lifestyle: { every: 8, cushion: 4 }, darts: { every: 16, cushion: 5 }, flight: { every: 8, cushion: 6 }, trainer: { every: 4, cushion: 6 }, manager: { every: 26 } };
export const canAutoSim = s => !!s && s.mode === 'nsd' && !s.ended && !(s.mission && !s.mission.free);

const answerAll = (s, rng) => {
  for (let n = 0; s.interview && n < 10; n++) {
    let r; try { r = C.answerInterview(s, rng.int(0, 3), rng); } catch { try { r = C.answerInterview(s, 0, rng); } catch { r = { done: true }; } }
    if (r?.done) s.interview = null;
  }
  s.interview = null;
};
const beer = (s, rng, o = simDefaults()) => { if (o.drinks && s.stars >= T.drinkPrice(DRINKS[0], s.player.star.level) + 3) { try { T.buyDrink(s, 'beer'); T.drink(s, 'beer', rng); } catch { } } };
function finishEvent(s, rng) {
  for (let n = 0; n < 50; n++) { simulateRest(s); if (!s.activeEvent?.hasNext) break; nextSub(s); }
  closeEvent(s); answerAll(s, rng);
}
// Offene Entscheidungen der Woche automatisch treffen
function clearOpen(s, rng, o = simDefaults()) {
  answerAll(s, rng);
  if (s.lifeEvent) {
    try { const v = L.lifeEventView(s), o = s.lifeEvent.id === 'walkondemand' ? v.opts[1] : v.opts.find(x => !x.tired && x.cost <= (s.stars ?? 0)) ?? v.opts.at(-1); L.resolveLifeEvent(s, o.i, rng); } catch { s.lifeEvent = null; }   // Version 298: Walk-on-Forderung lehnt der Bot ab (er wechselt keine Songs)
    if (s.shopping) L.endShopping(s);              // Shoppingtour: nichts kaufen
  }
  if (s.dilemma) { try { C.resolveDilemma(s, rng.int(0, 1), rng); } catch { s.dilemma = null; } }
  const sp = s.nsdSponsors;
  if (sp?.offer) { try { if (o.sponsors && C.offerConflict(s)?.kind !== 'full') C.acceptOffer(s); else C.declineOffer(s); } catch { C.declineOffer(s); } }
  if (sp?.cOffer) C.declineControversial(s);
  s.player.drinkBonus = null; s.articles = [];
}
// Zurückhaltende Käufe (je Art höchstens alle n Wochen, nur mit Polster)
function shop(s, o) {
  const p = s.player, wk = C.weekIndex(s), last = (s.simBuy ??= {}), due = k => wk - (last[k] ?? -99) >= SIM_BUY[k].every, rich = (k, price) => (s.stars ?? 0) >= SIM_BUY[k].cushion * price;
  if (o.lifestyle) {
    const fix = L.repairAllInfo(p);
    if (fix.list.length && (s.stars ?? 0) >= 2 * fix.cost) { try { L.repairAll(s); } catch { } }
    const next = LIFESTYLE.filter(x => !p.owned?.includes(x.id)).sort((a, b) => a.price - b.price)[0];
    if (next && due('lifestyle') && rich('lifestyle', L.itemPrice(next))) { try { L.buyItem(s, next.id); last.lifestyle = wk; } catch { } }
  }
  if (o.gear) {
    const cur = DARTS.find(d => d.id === p.gear?.id)?.price ?? 0, next = DARTS.filter(d => d.price > cur && !p.darts?.includes(d.id)).sort((a, b) => a.price - b.price)[0];
    if (next && due('darts') && rich('darts', T.dartsPrice(next, p.star.level))) { try { T.buyDarts(s, next.id); last.darts = wk; } catch { } }
    const fl = !(p.boosts ?? []).some(T.isFlight) && T.shopOffers(s).filter(a => a.type === 'Flight').sort((a, b) => a.price - b.price)[0];
    if (fl && due('flight') && rich('flight', T.accessoryPrice(fl, p.star.level))) { try { T.buyAccessory(s, fl.id); last.flight = wk; } catch { } }
  }
  if (o.manager) {                                  // bester Manager, der dich nimmt – Wechsel höchstens alle 26 Wochen
    const best = [...C.managersOf(s)].reverse().find(m => C.managerOk(s, m));
    if (best && s.team?.manager !== best.id && (!s.team?.manager || due('manager'))) { try { C.fireManager(s, false); C.hireManager(s, best.id); last.manager = wk; } catch { } }
  }
  if (o.trainer) {
    const tr = !C.trainerOf(s) && C.trainerOffers(s)[0];
    if (tr && due('trainer') && rich('trainer', tr.price)) { try { C.hireTrainer(s, tr.id); last.trainer = wk; } catch { } }
  }
}
// Eine Woche automatisch spielen (Optionen o, siehe SIM_OPTS); Rückgabe false, wenn es nicht weitergeht (Karriereende)
export function autoSimWeek(s, rng = new RNG(s.rng), o = simDefaults()) {
  const p = s.player;
  if (s.activeEvent) finishEvent(s, rng);
  clearOpen(s, rng, o);
  shop(s, o);
  if (o.care && !N.inTournament(s)) for (const k of ['fans', 'manager', 'partner', 'sponsors']) {   // gegen Vernachlässigung: alle 5 Wochen pflegen
    if (!C.relAvailable(s, k) || C.weekIndex(s) - (p.relCare?.[k] ?? C.weekIndex(s)) < 5) continue;
    const act = C.pickRelAction(s, k);
    if (act.energy && p.energy < act.energy) beer(s, rng, o);
    try { C.doRelAction(s, act); } catch { }
  }
  if (o.train) {
    if (p.energy < T.TRAIN_ENERGY) beer(s, rng, o);
    const key = [...N.TRAINABLE].sort((a, b) => N.skillValue(p, a.key) - N.skillValue(p, b.key))[0].key, lv = T.nextLevel(p, key);
    if (lv && T.canTrain(s, key, lv).ok) {
      T.startTraining(s, key, lv);
      T.finishTraining(s, key, lv, [1, 2, 3].find(() => rng.chance(SIM_TRAIN_Q * (1 - lv / 40))) ?? 0);
    }
  }
  for (const ev of eventsInWeek(s, s.date.year, s.date.week)) {
    if (!shownTo(s, ev) || !eventStatus(s, ev).playable) continue;
    if (p.energy < 70) beer(s, rng, o);
    try { enterEvent(s, ev.id); } catch { continue; }
    finishEvent(s, rng);
  }
  clearOpen(s, rng, o);
  if (!nextWeek(s) || s.ended) return false;
  clearOpen(s, rng, o);
  return true;
}
// Ziel (Jahr, Woche): 'season' = bis zum Ende der laufenden Saison (KW 1 des Folgejahres), sonst n Jahre
// Version 293: Ziel frei wählbar ({year, week}), 'season' = KW 1 des Folgejahres, Zahl = n Jahre
export const simTarget = (s, mode) => (mode && typeof mode === 'object' ? { year: +mode.year, week: +mode.week } : mode === 'season' ? { year: s.date.year + 1, week: 1 } : { year: s.date.year + mode, week: s.date.week });
export const SIM_MAX_YEARS = 10;
export const simDone = (s, t) => s.ended || s.date.year > t.year || (s.date.year === t.year && s.date.week >= t.week);
export const simWeeksLeft = (s, t) => Math.max(0, (t.year - s.date.year) * 52 + t.week - s.date.week);
