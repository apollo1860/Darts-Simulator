// DartConnect-Liveticker (Tour-Modus): Aufnahme für Aufnahme, Schlüsselmomente wirfst du selbst.
// Zielmechanik: Ziel wählen → vertikale Linie stoppen → horizontale Linie stoppen → Dart landet zufällig im Kreis
// am Schnittpunkt (Kreis kleiner, je besser die Fähigkeiten). Gegner-Matchdarts werden auf der Scheibe gezeigt.
import { injuryOf } from '../../../injury.js';
import { esc, fmtNum, surname } from '../../../util.js';
import { getSettings, setSetting } from '../settings.js';
import { icon as nicon } from '../icons.js';
import { getPlayer } from '../../../world.js';
import { flag } from '../../../../data/nations.js';
import { legAverage, liveAverage, dartsLeft, isSuddenDeath, inExtension, needsIn } from '../../../matchState.js';
import { formatLabel, formatLines } from '../../../matchEngine.js';
import { playerMatch, nervesNow, momentMult, startManualMatch, finishManualMatch, simulateLiveRest, nextRound, liveDartStep, boardCall,
  keyMoment, aimParams, liveHumanDart, liveThrower, effortOf, setEffort, liveEnergy, nineAlive, nineStill } from '../../../tournaments.js';
import { scoreAt, targetPoint, suggestTarget, checkoutRoute, fieldName, PLAN_CE } from '../../../board.js';
import { wave, landInCircle, miscalcTarget, rampPhase, Y_SPEED } from '../../../throwModel.js';
import { RNG } from '../../../rng.js';
import { angleOf, shadowRect, severity, blockage, BLOCK_SIGMA, BOUNCE_P, bounceChance } from '../../../obstruction.js';
import { dartBounce } from '../../../../data/gear.js';
import { canSelfPlay, skillEffective } from '../../../nsd.js';
import { boardSvg, regionPath } from '../../boardSvg.js';
import { confirmDialog, modal, toast } from '../../components.js';
import { momentDue, describeMoment, resolveMoment } from '../../../moments.js';
import { frame, bar, bindHead, checkIcon } from '../frame.js';

export const nsd = true;
const VISIT_MS = 1300, DART_MS = 1000;
const BOGEY = new Set([169, 168, 166, 165, 163, 162, 159]);
const KIND = { match: 'MATCHDARTS', decider: 'ENTSCHEIDUNGSLEG', break: 'BREAK-CHANCE', finish: 'CHECK-CHANCE', scoring: 'SCORING-AUFNAHME', nine: '9-DARTER MÖGLICH', fish: '170 – BIG FISH', din: 'DOUBLE-IN' };   // Version 171: Spielszenen ohne Symbole
const HELP = '<p><b>Spielmomente</b> 🎲: Etwa alle ein bis zwei Matches passiert ein Zwischenfall (rutschiger Dart, Zwischenruf, Blitzlicht …). Du wählst eine von zwei Optionen – jede kann mit gleicher Chance gut oder schlecht ausgehen. Dein Wurf (und die Simulation) wird für einige Aufnahmen besser oder schlechter; Fans, Manager und Sponsoren können dauerhaft etwas mitbekommen.</p><p>Bei Schlüsselmomenten wirfst du selbst: Ziel antippen (oder Vorschlag nehmen), dann mit dem grünen Knopf unten zweimal stoppen. Die Zoom-Hilfe beim Checken schaltest du am Board mit „🔍 Zoom“ an oder aus. Der Dart landet irgendwo im Kreis – je besser deine Fähigkeiten, desto kleiner der Kreis. Druck (Matchdarts, Entscheidungsleg) vergrößert ihn.</p><p><b>Einsteckwinkel:</b> Steckende Darts deiner Aufnahme verbauen mit ihrem Flight das Feld darüber (roter Streifen). Je steiler dein Winkel, desto länger der Schatten. Wer ein verbautes Feld stur weiter anspielt, streut mehr (größerer Kreis) und riskiert Bouncer – besser das Feld wechseln.</p>';
let ui = null;
// Einsatz (Version 107): 1 ❤ gelb, 2 ❤ orange (Standard), 3 ❤ rot – mehr Einsatz = mehr Spielszenen, aber mehr Energieverbrauch
const effIcon = e => `<span class="nsd-eff e${e}">${['', '💛', '🧡🧡', '❤️❤️❤️'][e]}</span>`;
// Tempo (Version 296): 1 langsam (gelb, × 1,6 Zeit), 2 mittel (grün, Standard), 3 schnell (rot, ⅓ Zeit) – auf dem Gerät gemerkt
const SPEED_MULT = [1, 1.6, 1, 1 / 3], SPEED_TXT = ['', '🐢 Langsames Tempo.', 'Normales Tempo.', '⚡ Schnelles Tempo.'];
const speedOf = () => [1, 2, 3].includes(getSettings().speed) ? getSettings().speed : 2;
const speedIcon = n => nicon(`ff${n}`);
function paintSpeed(btn, n) {
  if (!btn) return;
  btn.classList.remove('spd1', 'spd2', 'spd3'); btn.classList.add(`spd${n}`);
  const ic = btn.querySelector('.ic'); if (ic) ic.innerHTML = speedIcon(n);
}

export function render(app) {
  const inst = app.state.activeEvent, pm = inst && playerMatch(inst);
  if (!pm || pm.winner) return frame({ body: '<div class="nsd-card">Kein offenes Match.</div>', bottom: bar([null, null, { go: 'event', icon: checkIcon(), wide: true }]) });
  const round = inst.rounds[inst.current];
  return frame({
    cls: 'fixed', bg: 'grey',
    body: `<div class="nsd-livehead"><button class="nsd-sq red" data-nsd="menu" aria-label="Menü">✖</button>
        <div><b>${esc(inst.name)}</b><small>${esc(round.name)} · ${formatLabel(round.format)}</small></div>
        <button class="nsd-sq green" data-nsd="help" aria-label="Hilfe">?</button></div>
      <div class="nsd-live">
        <div class="dc" id="dc"></div>
        <div class="nsd-aim hidden" id="aim"></div>
      </div>`,
    bottom: bar([{ id: 'l-pause', icon: '⏸', label: 'Pause' }, { id: 'l-fast', icon: speedIcon(speedOf()), label: 'Tempo', cls: `spd${speedOf()}` },
      { id: 'l-eff', icon: effIcon(effortOf(inst.live)), label: 'Einsatz' }, { id: 'l-end', icon: '⏭', label: 'Beenden' }]),
  });
}

export function mount(root, app) {
  bindHead(root, app, HELP);
  const s = app.state;
  const live = startManualMatch(s);
  if (!live) return;
  app.save();
  const pm = playerMatch(s.activeEvent);
  ui = { app, s, live, me: live.me, ids: [pm.a, pm.b], timer: 0, raf: 0, paused: false, speed: speedOf(),
    el: root.querySelector('#dc'), aimEl: root.querySelector('#aim'), aim: null, show: null };
  ui.barEl = root.querySelector('.nsd-bar');
  ui.barHtml = ui.barEl.innerHTML;
  ui.ce = Math.max(0, 0.15 - 0.0025 * skillEffective(s.player, 'cal'));   // Rechenfehler beim Zielvorschlag
  bindBar();
  document.addEventListener('keydown', onKey);
  if (!canSelfPlay(s.player)) say('😵 Nicht match-fit – die KI wirft für dich.', 'bad');
  draw();
  schedule(700);
}

// Untere Leiste: normal Pause/Tempo/Sofort beenden – beim Selbstwerfen nur der große Wurf-Knopf
function bindBar() {
  const q = id => ui.barEl.querySelector(id);
  q('#l-pause').onclick = e => {
    ui.paused = !ui.paused;
    e.currentTarget.querySelector('.lb').textContent = ui.paused ? 'Weiter' : 'Pause';
    if (!ui.paused && !ui.aim) schedule(300);
  };
  q('#l-fast').onclick = e => {
    ui.speed = ui.speed % 3 + 1; setSetting('speed', ui.speed);
    paintSpeed(e.currentTarget, ui.speed); say(SPEED_TXT[ui.speed]);
  };
  paintSpeed(q('#l-fast'), ui.speed);
  q('#l-eff').onclick = e => {
    const n = effortOf(ui.live) % 3 + 1;
    setEffort(ui.s, n); ui.app.save();
    e.currentTarget.querySelector('.ic').innerHTML = effIcon(n);
    say(['', '💛 Wenig Einsatz: weniger Spielszenen, spart Energie.', '🧡 Normaler Einsatz.', '❤️ Voller Einsatz: mehr Spielszenen, kostet mehr Energie.'][n]);
  };
  q('#l-end').onclick = async () => {
    if (ui?.aim) return;
    if (!await confirmDialog('Sofort beenden?', 'Der Rest des Matches wird ohne Anzeige simuliert – ohne deine Schlüsselmomente.', 'Beenden')) return;
    if (!ui) return;
    const { s: st, app: ap } = ui;
    stopAll(); simulateLiveRest(st); nextRound(st); ap.save(); ap.go('matchstats');
  };
}
function throwBar() {
  ui.barEl.innerHTML = '<span class="nsd-gap"></span><button class="nsd-btn wide nsd-throw" id="throw"><span class="ic" style="color:#2bd33a">🎯</span><span class="lb">Werfen</span></button><span class="nsd-gap"></span>';
  ui.barEl.querySelector('#throw').addEventListener('pointerdown', e => { e.preventDefault(); onAction(); });
}
function normalBar() {
  ui.barEl.innerHTML = ui.barHtml; bindBar();
  const ic = ui.barEl.querySelector('#l-eff .ic'); if (ic) ic.innerHTML = effIcon(effortOf(ui.live));   // Version 108: gewählter Einsatz bleibt sichtbar
  const pz = ui.barEl.querySelector('#l-pause .lb'); if (pz && ui.paused) pz.textContent = 'Weiter';
}
const $t = () => ui.barEl.querySelector('#throw');

export function unmount() { if (!ui) return; stopAll(); document.removeEventListener('keydown', onKey); ui = null; }
function stopAll() { clearTimeout(ui.timer); cancelAnimationFrame(ui.raf); }
const wait = ms => ms * SPEED_MULT[ui.speed ?? 2];
function schedule(ms) { clearTimeout(ui.timer); ui.timer = setTimeout(step, wait(ms)); }
// Doppel (World Cup): Name des Spielers, der gerade für das Team wirft
const nm = i => surname((ui.s.activeEvent?.teams?.[ui.ids[i]] ? getPlayer(ui.s, liveThrower(ui.s, i))?.name : getPlayer(ui.s, ui.ids[i])?.name) ?? '?');

// ---------- Ablauf ----------
function step() {
  if (!ui || ui.paused || ui.aim || ui.show || ui.moment) return;
  const m = ui.live.m;
  if (m.done) return finish();
  ui.thrower = liveThrower(ui.s, m.turn);                      // Doppel: wer wirft diese Aufnahme
  const mo = momentDue(ui.s);                                  // Spielmoment (Zwischenfall mit zwei Optionen)
  if (mo) return showMoment(mo);
  const key = keyMoment(ui.s);
  if (key) return startAim(key);
  if (m.turn !== ui.me && boardCall(ui.s) === 'match') return startShow('match');
  if (m.turn !== ui.me && (m.legDarts?.[m.turn] ?? 0) === 6 && oppNine(m.turn)) return startShow('nine');   // Version 151: nur die letzten 3 Darts eines 9-Darter-Versuchs
  const side = m.turn;
  let r;
  do r = liveDartStep(ui.s); while (!r.visitOver);
  afterVisit(r.ev, side);
}

// Spielmoment: Karte mit zwei Optionen (jede 50/50), danach Ergebnis
function showMoment(mo) {
  ui.moment = true;
  const info = describeMoment(ui.s, mo);
  modal({
    title: '', dismissable: false,
    body: `<div class="mm-tag">SPIELMOMENT</div><div class="mm-title">${info.icon} ${esc(info.title)}</div><div class="mm-text">${esc(info.text)}</div>`,
    actions: info.options.map((o, i) => ({ label: o.label, cls: 'btn-primary', onClick: () => { setTimeout(() => chooseMoment(i), 0); } })),
  });
}
function chooseMoment(i) {
  if (!ui) return;
  let r;
  try { r = resolveMoment(ui.s, i); } catch { ui.moment = false; return schedule(300); }
  ui.app.save();
  modal({
    title: '', dismissable: false,
    body: `<div class="mm-tag ${r.ok ? '' : 'bad'}">${r.ok ? 'GUT GELAUFEN' : 'SCHLECHT GELAUFEN'}</div><div class="mm-text">${esc(r.text)}</div>
      <div class="mm-fx">${r.lines.map(l => `<span class="${l.good ? 'pos' : 'neg'}">${esc(l.text)}</span>`).join('')}</div>`,
    actions: [{ label: 'Weiter', cls: 'btn-primary', onClick: () => { if (ui) { ui.moment = false; draw(); schedule(500); } } }],
  });
}

function afterVisit(ev, side) {
  ui.app.save();
  draw(ev);
  if (ui.live.m.done) { ui.timer = setTimeout(() => ui && finish(), wait(VISIT_MS * 1.5)); return; }
  if (ev?.legEnd) { clearTimeout(ui.timer); ui.timer = setTimeout(step, Math.max(CHECK_SHOW + 150, wait(VISIT_MS * 1.6))); return; }   // Check mind. 1 s sichtbar
  schedule(VISIT_MS);
}

// Kommentarzeile
// Version 175 (Nutzerwunsch): kein Ticker-Logbuch mehr (Leg/Break/180-Kommentare entfernt); Hinweise als kurze Meldung
function say(text, tone) { toast(text, tone === 'bad' ? 'error' : ''); }

function finish() {
  const { s, app } = ui;
  stopAll(); finishManualMatch(s); nextRound(s); app.save();
  app.go('matchstats');
}

// ---------- Scheibe (Overlay) ----------
function boardHtml(head, extra = '', zoom = false) {
  return `<div class="nsd-aim-head">${head}</div>
    <div class="nsd-aim-stage" id="stage"><svg id="bsvg" viewBox="-200 -200 400 400" aria-label="Dartscheibe">${boardSvg()}
      <path class="target-region" id="region" d=""/>
      <g id="cross" class="crosshair" style="display:none"></g><!-- Version 259: gelber Zielkreis entfernt -->
      <circle id="circ" class="nsd-circ" r="0" style="display:none"/>
      <line id="vline" class="aim-line v" x1="0" x2="0" y1="-200" y2="200" style="display:none"/>
      <line id="hline" class="aim-line h" x1="-200" x2="200" y1="0" y2="0" style="display:none"/>
      <g id="shadows"></g><g id="marks"></g></svg>
      <div class="board-banner" id="banner"></div>${zoom ? '<button class="nsd-zoomtog corner" id="ztog"></button>' : ''}</div>${extra}`;
}
// TV-Spielstandsanzeige (Version 90, Nutzervorlage): Runde + Format, je Spieler Name, Flagge, (Sätze,) Legs, Rest; ▶ = wer gerade wirft.
// Wird einmal zu Beginn der Aufnahme gezeichnet und nicht nach jedem Dart aktualisiert (den laufenden Rest zeigt die Zeile über der Scheibe).
const TV_HTML = '<div class="tvsb" id="tvsb"></div>';
function tvBoard(thrower) {
  const m = ui.live.m, inst = ui.s.activeEvent, round = inst.rounds[inst.current], sets = !!m.format.sets;
  const row = i => {
    const t = inst.teams?.[ui.ids[i]], p = getPlayer(ui.s, ui.ids[i]);
    const nine = (i === ui.me ? ui.aim?.nine : oppNine(i)) ? `<span class="tvsb-nine" data-side="${i}">9</span>` : '';   // 9-Darter im Gange (auch beim Gegner, Version 151): ragt links heraus
    return `<div class="tvsb-row">${nine}<span class="tvsb-ind">${thrower === i ? '<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M1.5 1 L9 5 L1.5 9 Z" fill="currentColor"/></svg>' : ''}</span><span class="tvsb-name">${esc(t ? t.name.replace(/^Team /, '') : surname(p?.name ?? '?'))}</span>
      <span class="tvsb-flag">${flag(t?.nation ?? p?.nation)}</span>${sets ? `<span class="tvsb-box">${m.sets[i]}</span>` : ''}<span class="tvsb-box">${m.legs[i]}</span><span class="tvsb-rem">${m.rem[i]}</span></div>`;
  };
  return `<div class="tvsb-head"><span class="tvsb-title">${esc(round.name)} – ${isSuddenDeath(m.format, m.legs) ? 'Sudden Death' : inExtension(m.format, m.legs) ? '2 Legs Vorsprung' : `First to ${sets ? `${m.format.sets} Sets` : m.format.legs}`}</span>${sets ? '<span class="tvsb-col">Sets</span>' : ''}<span class="tvsb-col">Legs</span><span class="tvsb-col w"></span></div>
    ${row(ui.me)}${row(1 - ui.me)}
    <div class="tvsb-foot"><span class="tvsb-title">${inst.year ?? ui.s.date.year} ${esc(inst.name)}</span><span class="tvsb-logo">nsd<b>live</b></span></div>`;
}
// Version 151: Gegner ist (nach ≥ 1 Aufnahme) noch auf Kurs zum 9-Darter → „9“ auch in seiner Zeile
const oppNine = side => { const m = ui.live.m, d = m.legDarts?.[side] ?? 0; return !ui.s.activeEvent?.teams && d >= 3 && d < 9 && (m.legVisits?.[side]?.length ?? 0) > 0 && nineStill(m, side); };
const drawTv = () => { const el = ui?.aimEl.querySelector('#tvsb'); if (el) { el.innerHTML = tvBoard(ui.live.m.done ? -1 : ui.live.m.turn); el.classList.toggle('nine', !!el.querySelector('.tvsb-nine')); } };
const $ = id => ui.aimEl.querySelector(id);
function mark(x, y, mine) {
  const NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'g');
  g.setAttribute('class', `dart-mark ${mine ? 'me' : 'opp'}`);
  g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  g.innerHTML = '<circle r="6"/><circle r="2" class="core"/>';
  $('#marks').appendChild(g);
}
function banner(text, good) { const b = $('#banner'); b.textContent = text; b.className = `board-banner show ${good ? 'leg' : 'bust'}`; }
function closeOverlay() {
  const wasAim = !!ui.aim;
  ui.aimEl.classList.add('hidden'); ui.aimEl.classList.remove('opp'); ui.aimEl.innerHTML = ''; ui.aim = null; ui.show = null;
  if (wasAim) normalBar();
}
const zoomLabel = () => { const b = $('#ztog'); if (b) { const on = getSettings().zoom; b.textContent = `Zoom ${on ? 'an' : 'aus'}`; b.title = 'Zoom-Hilfe'; b.classList.toggle('on', on); } };
// Zoom-Hilfe (Knopf am Board, wird gemerkt): nur das Viertel der Scheibe um das Ziel zeigen, sonst die ganze Scheibe
function zoomTo(label) {
  const svg = $('#bsvg');
  if (!svg) return;
  if (!getSettings().zoom || !ui.aim || !label) return svg.setAttribute('viewBox', '-200 -200 400 400');
  const p = targetPoint(label), size = 200, h = size / 2;
  const cx = Math.max(-200 + h, Math.min(200 - h, p.x)), cy = Math.max(-200 + h, Math.min(200 - h, p.y));
  svg.setAttribute('viewBox', `${(cx - h).toFixed(1)} ${(cy - h).toFixed(1)} ${size} ${size}`);
}

// Gegner-Matchdarts / 180 im Anflug: Dart für Dart zeigen
function startShow(kind, pre = []) {
  const m = ui.live.m, side = m.turn;
  ui.show = { kind, side, start: m.visit?.start ?? m.rem[side], sum: 0 };
  ui.aimEl.classList.remove('hidden'); ui.aimEl.classList.add('opp');
  ui.aimEl.innerHTML = boardHtml(`GEGNER WIRFT · ${kind === 'nine' ? '9-DARTER-VERSUCH' : 'MATCHDARTS'} · ${esc(nm(side))} steht auf <b>${ui.show.start}</b>`, TV_HTML);
  drawTv();
  for (const d of pre) { ui.show.sum += d.hit.score; mark(d.x, d.y, false); }
  ui.timer = setTimeout(showDart, wait(pre.length ? 1100 : 800));
}
function showDart() {
  if (!ui || ui.paused) { if (ui) ui.timer = setTimeout(showDart, 400); return; }
  const r = liveDartStep(ui.s), sh = ui.show;
  sh.sum += r.dart.hit.score;
  $('#region').setAttribute('d', r.dart.target === 'OUT' ? '' : regionPath(r.dart.target));
  if (r.dart.hit.label !== 'BOUNCER') mark(r.dart.x, r.dart.y, false);
  ui.app.save(); draw(r.visitOver ? r.ev : null);
  if (sh.kind === 'nine' && !r.ev?.legEnd && !nineStill(ui.live.m, sh.side)) {   // 9-Darter geplatzt → „9“ beim Gegner weg
    const tv = $('#tvsb'); tv?.querySelector(`.tvsb-nine[data-side="${sh.side}"]`)?.remove(); if (!tv?.querySelector('.tvsb-nine')) tv?.classList.remove('nine');
  }
  if (!r.visitOver) { ui.timer = setTimeout(showDart, wait(DART_MS)); return; }
  const nine9 = sh.kind === 'nine' && !!r.ev?.checkout;   // Check mit dem 9. Dart = perfektes Leg
  const ok = r.ev?.checkout || (sh.kind === '180' && sh.sum === 180 && !r.ev?.bust);
  banner(sh.kind === 'nine' ? (nine9 ? '9-DARTER! Perfektes Leg' : 'Kein 9-Darter') : r.ev?.checkout ? 'Matchdart verwandelt' : sh.kind === '180' ? (ok ? 'ONE HUNDRED AND EIGHTY!' : `Knapp – ${sh.sum}`) : 'Überstanden!', !ok);
  ui.timer = setTimeout(() => { if (!ui) return; closeOverlay(); afterVisit(r.ev, sh.side); }, wait(ok ? 1800 : 1400));
}

// ---------- Selbst werfen ----------
function startAim(kind) {
  const m = ui.live.m;
  ui.aim = { kind, phase: 'pick', target: null, prm: null, fx: 0, fy: 0, t0: 0, ph: 0, rng: new RNG(ui.s.rng), nine: nineAlive(ui.s) };
  ui.aimEl.classList.remove('hidden');
  ui.aimEl.innerHTML = boardHtml(`DU WIRFST · ${KIND[kind]} · Rest <b id="rem">${m.rem[ui.me]}</b>`,
    `${TV_HTML}<div class="nsd-aim-info" id="info"></div><div class="nsd-chips" id="chips"></div>`, true);
  throwBar();
  $('#stage').addEventListener('pointerdown', onStage);
  $('#chips').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b && ui.aim?.phase === 'pick') setTarget(b.dataset.t); });
  // Zoom-Hilfe jederzeit an/aus (wird gemerkt)
  $('#ztog').addEventListener('pointerdown', e => e.stopPropagation());   // liegt auf der Scheibe: kein Zielwechsel/Stopp durch den Knopf
  $('#ztog').addEventListener('click', e => { e.stopPropagation(); setSetting('zoom', !getSettings().zoom); zoomLabel(); if (ui.aim?.target) zoomTo(ui.aim.target); });
  zoomLabel();
  drawTv();                                                    // Stand zu Beginn der Aufnahme – bleibt während der Aufnahme stehen (Version 92)
  nextDart();
}
// Verbaute Bereiche: Schatten der steckenden Darts dieser Aufnahme (Länge/Stärke nach Einsteckwinkel)
function drawShadows() {
  const g = $('#shadows');
  if (!g) return;
  const ang = angleOf(ui.s, 'P'), op = (0.15 + 0.6 * severity(ang)).toFixed(2);
  g.innerHTML = (ui.live.m.visit.tips ?? []).map(t => { const r = shadowRect(t, ang);
    return `<rect class="shadow" style="opacity:${op}" x="${r.x0.toFixed(1)}" y="${r.y0.toFixed(1)}" width="${(r.x1 - r.x0).toFixed(1)}" height="${(r.y1 - r.y0).toFixed(1)}" rx="5"/>`; }).join('');
}
function nextDart() {
  const m = ui.live.m, a = ui.aim;
  a.phase = 'pick';
  drawShadows();
  $('#rem').textContent = m.rem[ui.me];
  ['#vline', '#hline', '#circ'].forEach(id => { $(id).style.display = 'none'; $(id).classList.remove('fixed'); });
  const sug = needsIn(m, ui.me) ? 'D20' : suggestTarget(m.rem[ui.me], dartsLeft(m), a.rng.next(), m.visit.start, ui.ce <= PLAN_CE);   // Version 144: Double-in → erst ein Doppel
  setTarget(needsIn(m, ui.me) ? sug : miscalcTarget(sug, m.rem[ui.me], ui.ce, a.rng, dartsLeft(m)));         // schwaches Rechnen: Vorschlag manchmal falsch
  $t().querySelector('.lb').textContent = `Werfen (Dart ${m.visit.darts.length + 1})`;
  $t().disabled = false;
}
function setTarget(label) {
  const a = ui.aim, m = ui.live.m, p = targetPoint(label);
  a.target = label; a.prm = aimParams(ui.s, label);
  $('#cross').style.display = ''; $('#cross').setAttribute('transform', `translate(${p.x} ${p.y})`);
  $('#region').setAttribute('d', regionPath(label));
  zoomTo(label);
  const route = ui.ce < 0.12 ? checkoutRoute(m.rem[ui.me], dartsLeft(m)) : null;   // Weg nur bei ordentlichem Rechnen
  const blk = a.prm.block ?? 0;
  const mm = momentMult(ui.s), hints = [
    needsIn(m, ui.me) ? '<span class="neg">Double-in: erst ein Doppel treffen</span>' : '', route ? `Weg ${route.map(fieldName).join(' – ')}` : '', a.prm.pressure ? '<span class="neg">Druck!</span>' : '', a.prm.shaky ? '<span class="neg">Hand zittert</span>' : '',
    nervesNow(ui.s).pts ? '<span class="neg">Nervös</span>' : '',
    a.prm.injured ? '<span class="neg">Verletzt</span>' : '',
    mm !== 1 ? `<span class="${mm < 1 ? 'pos' : 'neg'}">Moment: Streuung ${mm < 1 ? '−' : '+'}${Math.round(Math.abs(1 - mm) * 100)} %</span>` : '',
    blk >= 0.1 ? `<span class="neg">Feld verbaut: Darts prallen am steckenden Dart ab (${(angleOf(ui.s, 'P') >= 0 ? 'nach unten' : 'nach oben')}), Bouncer ${(bounceChance(blk, dartBounce(ui.s.player.gear?.id)) * 100).toFixed(1).replace('.', ',')} %</span>` : ''].filter(Boolean);
  $('#info').innerHTML = hints.join(' · ');                           // das Ziel zeigen Scheibe und Chips; Spielstand: TV-Anzeige
  const ang = angleOf(ui.s, 'P'), tips = m.visit.tips;
  const chips = needsIn(m, ui.me) ? ['D20', 'D16', 'D10', 'D18', 'BULL'] : [...new Set([suggestTarget(m.rem[ui.me], dartsLeft(m), null, m.visit.start, ui.ce <= PLAN_CE), ...(route ?? []), 'T20', 'T19', 'BULL'])].slice(0, 5);
  $('#chips').innerHTML = chips.map(t => `<button class="nsd-chip ${t === label ? 'on' : ''}" data-t="${t}">${blockage(targetPoint(t), tips, ang) >= 0.3 ? '! ' : ''}${fieldName(t)}</button>`).join('');
}
function onKey(e) {
  if (!ui?.aim || (e.code !== 'Space' && e.code !== 'Enter') || e.target.closest?.('.modal')) return;
  e.preventDefault(); if (!e.repeat) onAction();
}
function onStage(e) {
  const a = ui?.aim;
  if (!a) return;
  if (a.phase === 'v' || a.phase === 'h') { e.preventDefault(); return stopLine(); }
  if (a.phase !== 'pick') return;
  const svg = $('#bsvg'), pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse()), h = scoreAt(q.x, q.y);
  if (h.label !== 'OUT') setTarget(h.label);
}
function onAction() {
  const a = ui?.aim;
  if (!a || ui.paused) return;
  if (a.phase === 'pick') startLine('v');
  else if (a.phase === 'v' || a.phase === 'h') stopLine();
}
function linePos(axis, now) {
  const a = ui.aim, p = targetPoint(a.target), dt = (now - a.t0) / 1000;
  return (axis === 'v' ? p.x : p.y) + a.prm.amp * wave(a.ph + rampPhase(dt, a.prm.freq * (axis === 'v' ? 1 : Y_SPEED)));   // bei jedem Richtungswechsel etwas schneller
}
function startLine(axis) {
  const a = ui.aim, p = targetPoint(a.target);
  a.phase = axis; a.t0 = performance.now(); a.ph = a.rng.next();
  const line = $(axis === 'v' ? '#vline' : '#hline'), circ = $('#circ');
  line.style.display = ''; circ.style.display = ''; circ.setAttribute('r', a.prm.radius.toFixed(1));
  $t().querySelector('.lb').textContent = 'Stopp';
  cancelAnimationFrame(ui.raf);
  const tick = now => {
    if (!ui?.aim || ui.aim.phase !== axis) return;
    const pos = linePos(axis, now);
    if (axis === 'v') { line.setAttribute('transform', `translate(${pos} 0)`); circ.setAttribute('cx', pos); circ.setAttribute('cy', p.y); }
    else { line.setAttribute('transform', `translate(0 ${pos})`); circ.setAttribute('cx', a.fx); circ.setAttribute('cy', pos); }
    ui.raf = requestAnimationFrame(tick);
  };
  ui.raf = requestAnimationFrame(tick);
}
function stopLine() {
  const a = ui.aim, pos = linePos(a.phase, performance.now());
  cancelAnimationFrame(ui.raf);
  if (a.phase === 'v') {
    a.fx = pos; $('#vline').setAttribute('transform', `translate(${pos} 0)`); $('#vline').classList.add('fixed');
    return startLine('h');
  }
  a.fy = pos; $('#hline').setAttribute('transform', `translate(0 ${pos})`); $('#hline').classList.add('fixed');
  $('#circ').setAttribute('cy', pos);
  a.phase = 'busy'; $t().disabled = true;
  const pt = landInCircle(a.fx, a.fy, a.prm.radius, a.rng, a.prm.edge ?? 0);   // Version 261: Nervosität → eher am Rand
  const r = liveHumanDart(ui.s, pt.x, pt.y, a.target);
  if (r.dart.hit.label !== 'BOUNCER') mark(r.dart.x, r.dart.y, true);   // Version 205: nach einem Abpraller an der abgelenkten Stelle
  if (a.nine && !r.ev?.legEnd && !nineStill(ui.live.m, ui.me)) {   // Version 130: 9-Darter nicht mehr möglich → „9“ verschwindet sofort
    a.nine = false; const tv = $('#tvsb'); tv?.querySelector(`.tvsb-nine[data-side="${ui.me}"]`)?.remove(); if (!tv?.querySelector('.tvsb-nine')) tv?.classList.remove('nine');
  }
  ui.app.save(); draw(r.visitOver ? r.ev : null);
  if (r.visitOver) ui.app.flushMilestones?.();
  const h = r.dart.hit, txt = r.ev?.checkout ? (r.ev.matchEnd ? 'MATCH!' : 'CHECK!') : r.ev?.bust ? 'Überworfen!' : `${fieldName(h.label)}${h.mult > 1 ? ` (${h.score})` : ''}`;
  const noIn = needsIn(ui.live.m, ui.me) && !['BOUNCER', 'ROBIN'].includes(h.label);   // Version 147: Double-in noch offen → der Dart zählt nicht
  banner(h.label === 'BOUNCER' ? '❌ BOUNCER!' : h.label === 'ROBIN' ? '🏹 ROBIN HOOD!' : noIn ? `${fieldName(h.label)} – zählt nicht` : r.dart.deflected ? `Abgelenkt: ${txt}` : txt, !r.ev?.bust && h.label !== 'BOUNCER' && h.label !== 'ROBIN' && !noIn);
  if (!r.visitOver) { ui.timer = setTimeout(() => { if (ui?.aim) { $('#banner').className = 'board-banner'; nextDart(); } }, 700); return; }
  ui.timer = setTimeout(() => { if (!ui) return; closeOverlay(); afterVisit(r.ev, ui.me); }, r.ev?.checkout ? 1600 : 1200);
}

// ---------- DartConnect-Tafel ----------
// Version 118: Nach einem Check bleibt das beendete Leg kurz stehen (CHECK_SHOW ms) – Check-Aufnahme gelb + Anzahl der Darts (wie DartConnect)
const CHECK_SHOW = 1000;
function draw(ev) {
  const m = ui.live.m, me = ui.me, op = 1 - me;
  const frozen = ev?.legEnd && !m.done && m.lastLeg ? m.lastLeg : null;   // beendetes Leg noch zeigen
  const rem = frozen ? frozen.rem : m.rem;
  const visits = (frozen ? frozen.visits : m.legVisits) ?? [[], []], active = m.done || frozen ? -1 : m.turn;
  if (frozen) { const tok = ui.frozen = {}; setTimeout(() => { if (ui && ui.frozen === tok) { ui.frozen = null; draw(); } }, CHECK_SHOW); }
  else if (!ev?.legEnd) ui.frozen = null;
  const head = (i, side) => `<div class="dc-player ${side} ${active === i ? 'active' : ''}">
      <div class="dc-name">${(frozen ? frozen.starter : m.legStarter) === i ? '<i class="dc-dot"></i>' : ''}<span class="dc-nm">${esc(i === me && !ui.s.activeEvent?.teams ? surname(ui.s.player.name) : nm(i))}</span></div>
      <div class="dc-scorebox">${side === 'right' ? '' : avgs(i)}<span class="dc-rem">${rem[i]}</span>${side === 'right' ? avgs(i) : ''}</div></div>`;
  const avgs = i => `<div class="dc-avgs"><span class="dc-legavg">${fmtNum(frozen ? frozen.avg[i] : legAverage(m, i), 0)}</span><span class="dc-avg">${fmtNum(liveAverage(m, i), 0)}</span></div>`;
  const nextRow = active >= 0 ? visits[active].length : -1, rows = Math.max(visits[0].length, visits[1].length, nextRow + 1, 1);
  const cell = (i, r, side) => {
    const v = visits[i][r], arrow = active === i && r === nextRow ? `<i class="dc-arrow ${side}"></i>` : '';
    if (!v) return `<div class="dc-cell ${side}">${arrow}</div>`;
    const cls = v.checkout ? 'co' : v.bust ? 'bust' : v.score >= 100 ? 'ton' : '';
    const bogey = !v.checkout && !v.bust && BOGEY.has(v.rem) ? '<small class="dc-bogey">⚠</small>' : '';
    const isNew = ev?.visitEnd && ev.player === i && r === visits[i].length - 1 ? 'new' : '';
    return `<div class="dc-cell ${side} ${cls} ${isNew}">${v.bust ? '0' : v.score}${v.checkout ? `<small class="dc-codarts">${v.darts ?? '✓'}</small>` : ''}${bogey}</div>`;
  };
  let body = '';
  for (let r = 0; r < rows; r++) body += `<div class="dc-row">${cell(me, r, 'left')}<div class="dc-no">${r + 1}</div>${cell(op, r, 'right')}</div>`;
  const e = liveEnergy(ui.s);   // Version 108: sinkt sichtbar mit jedem gespielten Leg (je nach Einsatz)
  ui.el.innerHTML = `<div class="dc-top">${head(me, 'left')}
      <div class="dc-mid"><div class="dc-badge"><small>Legs</small>${m.legs[me]}:${m.legs[op]}</div>
        ${m.format.sets ? `<div class="dc-sets">Sätze ${m.sets[me]}:${m.sets[op]}</div>` : ''}<div class="dc-fmt">${formatLines(m.format).join('<br>')}${isSuddenDeath(m.format, m.legs) ? '<br><b class="dc-sd">SUDDEN DEATH</b>' : ''}</div><div class="dc-energy ${e < 20 ? 'low' : ''}"><i style="width:${e}%"></i><span>⚡ ${e} %${injuryOf(ui.s.player) ? ` · ${injuryOf(ui.s.player).icon}` : ''}</span></div></div>
      ${head(op, 'right')}</div>
    <div class="dc-list" id="dc-list">${body}</div>`;
  const list = ui.el.querySelector('#dc-list');
  list.scrollTop = list.scrollHeight;
  const eb = ui.el.querySelector('.dc-energy i');                 // Energie sinkt sichtbar (vom letzten Stand aus)
  if (eb && ui.lastE != null && ui.lastE !== e) { eb.style.width = `${ui.lastE}%`; requestAnimationFrame(() => requestAnimationFrame(() => { eb.style.width = `${e}%`; })); }
  ui.lastE = e;
}
