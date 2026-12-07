// New Star Darts (DOM-frei, Version 290): Karriere vorspulen – ein Bot spielt Woche für Woche automatisch
// (Turniere melden + simulieren, Training der schwächsten Fähigkeit, Bier bei wenig Energie, Beziehungen pflegen,
// Interviews/Ereignisse/Dilemmas zufällig beantworten, normale Sponsor-Angebote annehmen). Keine Käufe im Lifestyle-Shop,
// kein Manager-/Trainerwechsel, keine umstrittenen Sponsoren, freie Punkte bleiben zum Verteilen liegen.
import * as N from './nsd.js';
import * as T from './skilltrain.js';
import * as L from './life.js';
import * as C from './career.js';
import { RNG } from './rng.js';
import { eventsInWeek, shownTo } from './calendar.js';
import { eventStatus, enterEvent, simulateRest, nextSub, closeEvent } from './tournaments.js';
import { nextWeek } from './season.js';
import { DRINKS } from '../data/gear.js';

export const SIM_TRAIN_Q = 0.6;                   // Trainingserfolg wie ein durchschnittlicher Spieler
export const canAutoSim = s => !!s && s.mode === 'nsd' && !s.ended && !(s.mission && !s.mission.free);

const answerAll = (s, rng) => {
  for (let n = 0; s.interview && n < 10; n++) {
    let r; try { r = C.answerInterview(s, rng.int(0, 3), rng); } catch { try { r = C.answerInterview(s, 0, rng); } catch { r = { done: true }; } }
    if (r?.done) s.interview = null;
  }
  s.interview = null;
};
const beer = (s, rng) => { if (s.stars >= T.drinkPrice(DRINKS[0], s.player.star.level) + 3) { try { T.buyDrink(s, 'beer'); T.drink(s, 'beer', rng); } catch { } } };
function finishEvent(s, rng) {
  for (let n = 0; n < 50; n++) { simulateRest(s); if (!s.activeEvent?.hasNext) break; nextSub(s); }
  closeEvent(s); answerAll(s, rng);
}
// Offene Entscheidungen der Woche automatisch treffen
function clearOpen(s, rng) {
  answerAll(s, rng);
  if (s.lifeEvent) {
    try { const v = L.lifeEventView(s), o = v.opts.find(x => !x.tired && x.cost <= (s.stars ?? 0)) ?? v.opts.at(-1); L.resolveLifeEvent(s, o.i, rng); } catch { s.lifeEvent = null; }
    if (s.shopping) L.endShopping(s);              // Shoppingtour: nichts kaufen
  }
  if (s.dilemma) { try { C.resolveDilemma(s, rng.int(0, 1), rng); } catch { s.dilemma = null; } }
  const sp = s.nsdSponsors;
  if (sp?.offer) { try { if (C.offerConflict(s)?.kind !== 'full') C.acceptOffer(s); else C.declineOffer(s); } catch { C.declineOffer(s); } }
  if (sp?.cOffer) C.declineControversial(s);
  s.player.drinkBonus = null; s.articles = [];
}
// Eine Woche automatisch spielen; Rückgabe false, wenn es nicht weitergeht (Karriereende)
export function autoSimWeek(s, rng = new RNG(s.rng)) {
  const p = s.player;
  if (s.activeEvent) finishEvent(s, rng);
  clearOpen(s, rng);
  if (!N.inTournament(s)) for (const k of ['fans', 'manager', 'partner', 'sponsors']) {   // gegen Vernachlässigung: alle 5 Wochen pflegen
    if (!C.relAvailable(s, k) || C.weekIndex(s) - (p.relCare?.[k] ?? C.weekIndex(s)) < 5) continue;
    const act = C.pickRelAction(s, k);
    if (act.energy && p.energy < act.energy) beer(s, rng);
    try { C.doRelAction(s, act); } catch { }
  }
  if (p.energy < T.TRAIN_ENERGY) beer(s, rng);
  const key = [...N.TRAINABLE].sort((a, b) => N.skillValue(p, a.key) - N.skillValue(p, b.key))[0].key, lv = T.nextLevel(p, key);
  if (lv && T.canTrain(s, key, lv).ok) {
    T.startTraining(s, key, lv);
    T.finishTraining(s, key, lv, [1, 2, 3].find(() => rng.chance(SIM_TRAIN_Q * (1 - lv / 40))) ?? 0);
  }
  for (const ev of eventsInWeek(s, s.date.year, s.date.week)) {
    if (!shownTo(s, ev) || !eventStatus(s, ev).playable) continue;
    if (p.energy < 70) beer(s, rng);
    try { enterEvent(s, ev.id); } catch { continue; }
    finishEvent(s, rng);
  }
  clearOpen(s, rng);
  if (!nextWeek(s) || s.ended) return false;
  clearOpen(s, rng);
  return true;
}
// Ziel (Jahr, Woche): 'season' = bis zum Ende der laufenden Saison (KW 1 des Folgejahres), sonst n Jahre
export const simTarget = (s, mode) => (mode === 'season' ? { year: s.date.year + 1, week: 1 } : { year: s.date.year + mode, week: s.date.week });
export const simDone = (s, t) => s.ended || s.date.year > t.year || (s.date.year === t.year && s.date.week >= t.week);
export const simWeeksLeft = (s, t) => Math.max(0, (t.year - s.date.year) * 52 + t.week - s.date.week);
