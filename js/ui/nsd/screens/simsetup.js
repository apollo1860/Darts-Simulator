// Version 293: Simulation planen – Ziel frei wählbar (Jahr + KW), Schnellwahl, Einstellungen (was der Bot selbst macht)
import { esc } from '../../../util.js';
import { SIM_OPTS, simDefaults, canAutoSim, SIM_MAX_YEARS, simWeeksLeft } from '../../../autosim.js';
import { frame, header, titleBand, darkBar, bar, bindHead, arrowIcon } from '../frame.js';
import { toast } from '../../components.js';
import { icon as nicon } from '../icons.js';

export const nsd = true;
const HELP = '<p>Wähle, bis zu welcher Kalenderwoche deine Karriere automatisch weiterläuft. Dein Spieler meldet sich zu allen Turnieren und spielt sie, Interviews und Entscheidungen fallen zufällig.</p><p>Mit den Häkchen legst du fest, was er sonst noch selbst erledigt. Käufe passieren nur mit großem Polster und höchstens alle paar Wochen. Ein Jahr dauert ein paar Sekunden, abbrechen geht jederzeit.</p>';
const plan = { year: null, week: null };
export function render(app) {
  const s = app.state, { year, week } = s.date;
  if (plan.year == null || plan.year * 52 + plan.week <= year * 52 + week) Object.assign(plan, { year: year + 1, week: 1 });
  const cur = { ...simDefaults(), ...(s.simOpts ?? {}) };
  const years = Array.from({ length: SIM_MAX_YEARS + 1 }, (_, i) => year + i);
  const ok = canAutoSim(s) && !s.activeEvent;
  return frame({
    cls: 'fixed',
    body: `${header(s.player.name)}${titleBand('Simulieren')}<div class="nsd-scroll">
      ${darkBar(`Bis wann? · jetzt KW ${week}/${year}`, 'sm')}
      <div class="nsd-sim-when">
        <div class="nsd-field arrow"><select class="nsd-select" id="sim-week">${Array.from({ length: 52 }, (_, i) => `<option value="${i + 1}" ${i + 1 === plan.week ? 'selected' : ''}>KW ${i + 1}</option>`).join('')}</select></div>
        <div class="nsd-field arrow"><select class="nsd-select" id="sim-year">${years.map(y => `<option value="${y}" ${y === plan.year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
      </div>
      <div class="nsd-sim-quick"><button class="nsd-btn sm" data-q="season"><span class="lb">Saisonende</span></button><button class="nsd-btn sm" data-q="1"><span class="lb">+1 Jahr</span></button><button class="nsd-btn sm" data-q="3"><span class="lb">+3 Jahre</span></button></div>
      <div class="nsd-sim-span" id="sim-span"></div>
      ${darkBar('Was dein Spieler selbst macht', 'sm')}
      <div class="nsd-sim-opts">${SIM_OPTS.map(o => `<label class="nsd-sim-opt"><input type="checkbox" data-opt="${o.key}" ${cur[o.key] ? 'checked' : ''}><span>${esc(o.label)}</span></label>`).join('')}</div>
      <div class="nsd-sim-note">${ok ? 'Käufe nur mit großem Polster und höchstens alle paar Wochen.' : s.activeEvent ? 'Erst das laufende Turnier beenden.' : 'In Missionen nicht möglich.'}</div></div>`,
    bottom: bar([{ go: 'hub', icon: nicon('home'), label: 'Start' }, null, { id: 'sim-go', icon: arrowIcon(), label: 'Simulieren', wide: true, disabled: !ok }]),
  });
}
export function mount(root, app) {
  bindHead(root, app, HELP);
  const s = app.state, wSel = root.querySelector('#sim-week'), ySel = root.querySelector('#sim-year'), span = root.querySelector('#sim-span');
  const show = () => {
    Object.assign(plan, { year: +ySel.value, week: +wSel.value });
    const n = simWeeksLeft(s, plan);
    span.textContent = n > 0 ? `${n} Wochen (≈ ${Math.max(1, Math.round(n / 52 * 3))} s)` : 'Ziel liegt nicht in der Zukunft';
  };
  wSel.onchange = ySel.onchange = show;
  root.querySelectorAll('[data-q]').forEach(b => b.onclick = () => {
    const q = b.dataset.q, { year, week } = s.date;
    const t = q === 'season' ? { year: year + 1, week: 1 } : { year: year + +q, week };
    ySel.value = String(t.year); wSel.value = String(t.week); show();
  });
  root.querySelector('#sim-go').onclick = () => {
    show();
    if (simWeeksLeft(s, plan) <= 0) return toast('Bitte eine Woche in der Zukunft wählen', 'error');
    const opts = {}; root.querySelectorAll('[data-opt]').forEach(x => { opts[x.dataset.opt] = x.checked; });
    s.simOpts = opts; app.save(true);
    app.go('autosim', { mode: { ...plan }, opts });
  };
  show();
}
