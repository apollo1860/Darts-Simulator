// Wochenansicht (Tour-Modus): Turniere dieser Woche mit ★-Siegprämie, Melden, nächste Woche
import { esc } from '../../../util.js';
import { flag } from '../../../../data/nations.js';
import { CATEGORIES } from '../../../../data/tournaments.js';
import { eventsInWeek, shownTo } from '../../../calendar.js';
import { eventStatus, enterEvent, canSpectate, spectateEvent } from '../../../tournaments.js';
import { nextWeek } from '../../../season.js';
import { canAutoSim, SIM_OPTS, simDefaults } from '../../../autosim.js';
import { STAR_PRIZE_WIN, starPayout } from '../../../nsd.js';
import { frame, header, titleBand, darkBar, bar, coin, bindHead, arrowIcon } from '../frame.js';
import { toast, confirmDialog, modal } from '../../components.js';
import { icon as nicon } from '../icons.js';

export const nsd = true;
const HELP = '<p>Pro Woche spielst du ein Turnier (Premier-League-Spieltage und Qualifier kommen zusätzlich). Die Siegprämie steigt mit deinem Star-Status. Wer sein erstes Match verliert, geht leer aus.</p><p>Die <b>Development Tour</b> (bis 23 Jahre, nur außerhalb der PDC-Top-64) hat je Wochenende mehrere Turniere – du wählst, wie viele du spielst.</p><p>„Weiter“ beendet die Woche: +40 % Energie.</p><p>„Simulieren“ spult die Karriere bis zum Saisonende, 1 oder 3 Jahre vor – dein Spieler spielt dabei automatisch.</p>';
const fmtKey = ev => ev.subFmts?.[0] ?? ev.fmt ?? ev.cat;

export function render(app) {
  const s = app.state, { year, week } = s.date, lvl = s.player.star.level;
  const evs = eventsInWeek(s, year, week).filter(e => shownTo(s, e));
  const rows = evs.map(ev => {
    const st = eventStatus(s, ev), win = starPayout(STAR_PRIZE_WIN[fmtKey(ev)] ?? 0, lvl);
    return `<div class="nsd-ev ${st.playable || canSpectate(s, ev) ? '' : 'off'}">
      <div class="nsd-ev-main">
        <div class="nsd-ev-cat">${esc(CATEGORIES[ev.cat]?.label ?? ev.cat)}${ev.count > 1 ? ` · ${ev.count} Turniere` : ''}</div>
        <div class="nsd-ev-name">${esc(ev.name)}</div>
        <div class="nsd-ev-sub">${flag(ev.country)} ${esc(ev.city)}${ev.note ? ` · ${esc(ev.note)}` : ''}</div>
        ${win ? `<div class="nsd-ev-sub">Sieg ${coin(win)}</div>` : ''}
      </div>
      ${st.playable ? `<button class="nsd-btn" data-enter="${ev.id}"><span class="lb">Melden</span></button>`
        : canSpectate(s, ev) ? `<div class="nsd-ev-why">Nicht qualifiziert<button class="nsd-btn sm" data-watch="${ev.id}"><span class="lb">Zuschauen</span></button></div>`
        : `<div class="nsd-ev-why">${esc(st.reason)}</div>`}
    </div>`;
  }).join('');
  return frame({
    body: `${header(s.player.name)}${titleBand(`KW ${week} · ${year}`)}
      ${darkBar(s.week.played ? 'Diese Woche bist du gemeldet' : 'Turniere dieser Woche', 'sm')}
      <div class="nsd-evs">${rows || '<div class="nsd-card" style="font-size:1.3rem">Diese Woche gibt es kein Turnier für dich.</div>'}</div>
      ${canAutoSim(s) && !s.activeEvent ? '<button class="nsd-btn nsd-sim-btn" id="w-sim"><span class="lb">Simulieren …</span></button>' : ''}`,
    bottom: bar([
      { go: 'hub', icon: nicon('home'), label: 'Start' },
      { go: 'calendar', icon: nicon('calendar'), label: 'Spielplan' },
      { go: 'news', icon: nicon('news'), label: 'News' },
      { id: 'w-next', icon: arrowIcon(), label: 'Weiter' },
    ]),
  });
}

export function mount(root, app) {
  bindHead(root, app, HELP);
  const s = app.state;
  root.querySelectorAll('[data-enter]').forEach(b => b.onclick = () => {
    if (s.interview) return app.go('interview');            // erst das Interview (z. B. Elmar Paulke vor der WM)
    const go = count => { try { enterEvent(s, b.dataset.enter, count ? { count } : {}); app.save(); app.go('event'); } catch (e) { toast(e.message, 'error'); } };
    const ev = eventsInWeek(s, s.date.year, s.date.week).find(e => e.id === b.dataset.enter);
    if (!ev?.pick) return go();
    // Development Tour: ein Wochenende hat mehrere Turniere – du wählst, wie viele du spielst (der Rest läuft ohne dich)
    modal({ title: esc(ev.name), body: `<p>Wie viele der ${ev.count} Turniere dieses Wochenendes spielst du? Jedes Turnier kostet Energie, der Rest läuft ohne dich.</p>`,
      actions: [...Array.from({ length: ev.count }, (_, i) => ({ label: `${i + 1} Turnier${i ? 'e' : ''}`, cls: i === ev.count - 1 ? 'btn-primary' : '', onClick: () => go(i + 1) })), { label: 'Abbrechen', cls: 'btn-ghost' }] });
  });
  root.querySelectorAll('[data-watch]').forEach(b => b.onclick = () => {   // Version 272: WM ohne Qualifikation verfolgen
    if (s.interview) return app.go('interview');
    try { spectateEvent(s, b.dataset.watch); app.save(); app.go('event'); } catch (e) { toast(e.message, 'error'); }
  });
  root.querySelector('#w-sim')?.addEventListener('click', () => {   // Version 290: Karriere vorspulen
    if (s.interview) return app.go('interview');
    const cur = { ...simDefaults(), ...(s.simOpts ?? {}) };   // Version 292: was der Bot selbstständig macht (gemerkt im Spielstand)
    const box = o => `<label class="nsd-sim-opt"><input type="checkbox" data-opt="${o.key}" ${cur[o.key] ? 'checked' : ''}><span>${esc(o.label)}</span></label>`;
    const go = mode => bd => { const opts = {}; bd.querySelectorAll('[data-opt]').forEach(x => { opts[x.dataset.opt] = x.checked; }); s.simOpts = opts; app.go('autosim', { mode, opts }); };
    modal({ title: 'Karriere simulieren', body: `<p>Dein Spieler spielt automatisch weiter, Turniere und Entscheidungen übernimmt die Simulation. Ein Jahr dauert einige Sekunden.</p>
      <div class="nsd-sim-opts">${SIM_OPTS.map(box).join('')}</div><p class="nsd-sim-note">Käufe nur mit großem Polster und höchstens alle paar Wochen.</p>`,
      actions: [{ label: 'Bis Saisonende', onClick: go('season') }, { label: '1 Jahr', onClick: go(1) },
        { label: '3 Jahre', cls: 'btn-primary', onClick: go(3) }, { label: 'Abbrechen', cls: 'btn-ghost' }] });
  });
  root.querySelector('#w-next').onclick = async () => {
    if (s.activeEvent) return app.go('event');
    if (s.lifeEvent) return app.go('lifeevent', { back: 'week' });
    if (s.dilemma) return app.go('dilemma', { back: 'week' });
    if (s.interview) return app.go('interview');
    const open = eventsInWeek(s, s.date.year, s.date.week).filter(e => shownTo(s, e) && eventStatus(s, e).playable);
    if (open.length && !await confirmDialog('Woche beenden?', `${open.map(e => esc(e.name)).join(', ')} – ohne dich.`, 'Weiter')) return;
    const top = s.news[0];
    nextWeek(s); app.save();
    const fresh = [];
    for (const x of s.news) { if (x === top) break; fresh.push({ title: x.title, text: x.text }); }
    app.go('weekly', { news: fresh.slice(0, 12) });
  };
}
