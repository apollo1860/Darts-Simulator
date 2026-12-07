// Version 290: Karriere vorspulen – Fortschritt Woche für Woche (blockiert die Oberfläche nicht), Abbrechen jederzeit
import { autoSimWeek, simTarget, simDone, simWeeksLeft, simDefaults, SIM_OPTS } from '../../../autosim.js';
import { rankOf } from '../../../rankings.js';
import { RNG } from '../../../rng.js';
import { frame, titleBand, darkBar, bar, meter } from '../frame.js';
import { continueWeek } from './weekly.js';

export const nsd = true;
let run = null;
export function render(app, params = {}) {
  const s = app.state;
  return frame({
    cls: 'fixed',
    body: `${titleBand('Simulation')}
      <div class="nsd-card nsd-sim-info">Dein Spieler spielt automatisch. ${(o => { const on = SIM_OPTS.filter(x => o[x.key]).map(x => x.label); return on.length ? `Dazu: ${on.join(', ')}.` : 'Nur Turniere, sonst nichts.'; })({ ...simDefaults(), ...(params.opts ?? s.simOpts ?? {}) })} Entscheidungen fallen zufällig.</div>
      ${darkBar('Fortschritt', 'sm')}
      <div id="sim-bar">${meter({ label: `KW ${s.date.week} · ${s.date.year}`, pct: 0 })}</div>
      <div class="nsd-result" id="sim-now"></div>`,
    bottom: bar([null, null, { id: 'sim-stop', label: 'Abbrechen', wide: true }]),
  });
}
export function mount(root, app, params = {}) {
  const s = app.state, target = simTarget(s, params.mode ?? 1), total = Math.max(1, simWeeksLeft(s, target)), top = s.news?.[0], rng = new RNG(s.rng);
  const from = { ...s.date }, res0 = s.results?.length ?? 0, opts = { ...simDefaults(), ...(params.opts ?? s.simOpts ?? {}) };
  const me = run = { stop: false };
  const row = (l, v) => `<div class="nsd-result-row"><span>${l}</span><b>${v}</b></div>`;
  const draw = () => {
    const done = total - simWeeksLeft(s, target);
    root.querySelector('#sim-bar').innerHTML = meter({ label: `KW ${s.date.week} · ${s.date.year}`, pct: 100 * done / total });
    root.querySelector('#sim-now').innerHTML = row('PDC-Rang', rankOf(s, 'pdc', 'P') ?? '–') + row('Star-Status', s.player.star.level) + row('Guthaben', `${s.stars ?? 0} ★`);
  };
  const finish = () => {
    if (run === me) run = null;
    app.save();
    s.msQueue = [];                                 // Meilensteine stehen in den News – keine Einblendungs-Flut
    const titles = (s.results ?? []).slice(0, (s.results?.length ?? 0) - res0).filter(r => r.place === 'W');
    const news = [{ title: `Simulation: KW ${from.week}/${from.year} → KW ${s.date.week}/${s.date.year}`, text: `PDC-Rang ${rankOf(s, 'pdc', 'P') ?? '–'} · Star-Status ${s.player.star.level} · ${titles.length} Titel` },
      ...titles.map(r => ({ title: `🏆 ${r.name} ${r.year}`, text: '' }))];
    for (const x of s.news ?? []) { if (x === top) break; if (x.type === 'star' && /Star-Status \d/.test(x.title)) { news.push({ title: x.title, text: '' }); break; } }   // letzte Stufe
    if (s.ended) return continueWeek(app);
    app.go('weekly', { news: news.slice(0, 14) });
  };
  root.querySelector('#sim-stop').onclick = () => { me.stop = true; root.querySelector('#sim-stop .lb').textContent = 'Stoppt …'; };
  const step = () => {
    if (run !== me) return;                         // Bildschirm verlassen
    try {
      const t0 = performance.now();
      while (!me.stop && !simDone(s, target) && performance.now() - t0 < 60) if (!autoSimWeek(s, rng, opts)) break;
    } catch (e) { console.error(e); me.stop = true; }
    draw();
    if (me.stop || simDone(s, target)) return finish();
    setTimeout(step, 0);
  };
  draw(); setTimeout(step, 30);
}
