// Turnier (Tour-Modus): nächstes Match (Spielen live / Simulieren), Ausgeschieden, Turnierergebnis
import { esc, fmtNum, surname } from '../../../util.js';
import { groupTable } from '../../../bracket.js';
import { injuryText } from '../../../injury.js';
import { flag } from '../../../../data/nations.js';
import { getPlayer } from '../../../world.js';
import { formatLabel } from '../../../matchEngine.js';
import { rankOf } from '../../../rankings.js';
import { playerMatch, playRound, nextRound, simulateRest, closeEvent, placeLabel, nextSub, simulateRoundAI, h2hOf } from '../../../tournaments.js';
import { starPct, starNeed, canSelfPlay, nervesOf, isFloor } from '../../../nsd.js';
import { starMeter, frame, header, titleBand, darkBar, bar, meter, coin, starIcon, heartIcon, card, bindHead, arrowIcon, checkIcon, formDots } from '../frame.js';
import { icon as nicon } from '../icons.js';

export const nsd = true;
const HELP = '<p><b>Spielen</b>: Das Match läuft im DartConnect-Liveticker. Matchdarts, Checks ab 61, Break-Chancen und Entscheidungslegs wirfst du selbst. <b>Simulieren</b>: Ergebnis sofort.</p><p>Unter 20 % Energie wirft die KI für dich – und es wird mit jedem Leg schlechter. Ein Match kostet Energie nach Länge; Floor-Turniere (Players Championships, Qualifier) schlauchen weniger als Bühne (European Tour, Majors, WM).</p><p><b>Nervosität</b> 😰 entsteht gegen Gegner aus den Top 8, auf der großen Bühne und in der Anfängerphase (Status 1–5). Sie mindert Scoring/Finishing/Mental, das Zielkreuz bewegt sich schneller und die Hand zittert manchmal (größerer Kreis); sie lässt mit steigendem Status (Mental) nach – ab Mental 50 ist sie weg.</p>';

export const nameOf = (s, id) => s.activeEvent?.teams?.[id]?.name ?? getPlayer(s, id)?.name ?? '?';
const nationOf = (s, id) => (id === 'P' ? s.player.nation : getPlayer(s, id)?.nation);

// Rundenname für schmale Tabellen: „Gruppenphase · Spieltag 2“ → „Gruppe · Sp. 2“
const shortRound = n => n.replace('Gruppenphase', 'Gruppe').replace('Spieltag', 'Sp.');

// Eigene Matches dieses Turniers
function myPath(s, inst) {
  const rows = [];
  for (const r of inst.rounds) {
    const m = r.matches.find(x => (x.a === 'P' || x.b === 'P') && !x.bye && x.winner);
    if (!m) continue;
    const me = m.a === 'P' ? 0 : 1, opp = me ? m.a : m.b, won = m.winner === 'P';
    rows.push(`<tr><td class="rd">${esc(shortRound(r.name))}</td><td class="nm">${flag(nationOf(s, opp))} ${esc(nameOf(s, opp))}</td><td class="c">${m.score[me]}:${m.score[1 - me]}</td><td class="c">${won ? '✔' : '✖'}</td></tr>`);
  }
  return rows.length ? `<table class="nsd-table nsd-path">${rows.join('')}</table>` : '';
}

// Auslosung der aktuellen Runde (Version 94): kompakt und eingeklappt; in Gruppenphasen ◀ ▶ von Gruppe zu Gruppe
const draw = { key: null, gi: 0, open: false, ri: 0 };
// Gruppen A … Z, danach AA, AB … (Version 236, wie Tabellenspalten)
const gName = gi => { let n = gi + 1, out = ''; while (n > 0) { n--; out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26); } return out; };
const short = (s, id) => (s.activeEvent?.teams?.[id] ? nameOf(s, id) : id === 'P' ? surname(s.player.name) : surname(nameOf(s, id)));
function drawLine(s, m) {
  const me = m.a === 'P' || m.b === 'P' || s.activeEvent?.teams?.[m.a]?.members?.includes('P') || s.activeEvent?.teams?.[m.b]?.members?.includes('P');
  if (m.bye || !m.b) return `<div class="dl${me ? ' me' : ''}"><span class="l">${flag(nationOf(s, m.a))} ${esc(short(s, m.a))}</span><span class="x">Freilos</span><span class="r"></span></div>`;
  const w = id => (m.winner === id ? ' w' : '');
  return `<div class="dl${me ? ' me' : ''}"><span class="l${w(m.a)}">${flag(nationOf(s, m.a))} ${esc(short(s, m.a))}</span>
    <span class="x">${m.winner && m.score ? `${m.score[0]}:${m.score[1]}` : '–'}</span><span class="r${w(m.b)}">${esc(short(s, m.b))} ${flag(nationOf(s, m.b))}</span></div>`;
}
// Version 201: Turnierbaum – bei K.-o.-Turnieren (fester Baum) alle Runden bis zum Finale durchblättern; noch offene Runden zeigen
// die möglichen Gegner („Sieger Spiel n“ bzw. beide Namen). Gesetzte der WM mit Setzplatz.
const fixedTree = inst => !inst.groups && !inst.ukEntry && !inst.prelimSeeds && inst.rounds.length > 1;
function treeRound(inst, ri) {
  if (inst.rounds[ri]?.matches?.length) return inst.rounds[ri].matches.map(m => ({ m, pool: [m.a, m.b].filter(Boolean) }));
  const prev = treeRound(inst, ri - 1), out = [];
  const slot = e => (e.m?.winner ? { id: e.m.winner } : e.m && !e.m.bye ? { opts: [e.m.a, e.m.b] } : { pool: e.pool });
  for (let i = 0; i < prev.length; i += 2) out.push({ a: slot(prev[i]), b: slot(prev[i + 1]), pool: [...prev[i].pool, ...prev[i + 1].pool] });
  return out;
}
const seedTag = (inst, id) => { const i = inst.seedIds?.indexOf(id) ?? -1; return i >= 0 ? `<small class="sd">(${i + 1})</small> ` : ''; };
function slotHtml(s, inst, x, right = false) {
  if (x.id) return right ? `${esc(short(s, x.id))} ${seedTag(inst, x.id)}${flag(nationOf(s, x.id))}` : `${flag(nationOf(s, x.id))} ${seedTag(inst, x.id)}${esc(short(s, x.id))}`;
  if (x.opts) return `<i>${x.opts.map(id => esc(short(s, id))).join(' / ')}</i>`;
  // offener Bereich: nach dem bestgesetzten Spieler benannt (WM-Setzliste, sonst Feldreihenfolge = Setzliste)
  const seeds = inst.seedIds ?? inst.field ?? [], best = [...x.pool].sort((a, b) => ((seeds.indexOf(a) + 1) || 999) - ((seeds.indexOf(b) + 1) || 999))[0];
  const no = seeds.indexOf(best) + 1;
  return `<i>Bereich ${esc(short(s, best))}${no ? ` (${no})` : ''}</i>`;
}
function treeBody(s, inst) {
  const ri = Math.min(draw.ri, inst.rounds.length - 1), r = inst.rounds[ri];
  const list = treeRound(inst, ri).map((e, k) => {
    if (e.m) { const m = e.m; return `<div class="dl${m.a === 'P' || m.b === 'P' ? ' me' : ''}"><span class="l${m.winner === m.a ? ' w' : ''}">${slotHtml(s, inst, { id: m.a })}</span>
      <span class="x">${m.bye || !m.b ? 'Freilos' : m.winner && m.score ? `${m.score[0]}:${m.score[1]}` : `#${k + 1}`}</span><span class="r${m.winner === m.b ? ' w' : ''}">${m.b ? slotHtml(s, inst, { id: m.b }, true) : ''}</span></div>`; }
    return `<div class="dl"><span class="l">${slotHtml(s, inst, e.a)}</span><span class="x">#${k + 1}</span><span class="r">${slotHtml(s, inst, e.b, true)}</span></div>`;
  }).join('');
  return `<div class="dnav"><button class="nsd-btn sm" data-dr="-1">◀</button><b>${esc(shortRound(r.name))}</b><span class="n">${ri + 1}/${inst.rounds.length}</span><button class="nsd-btn sm" data-dr="1">▶</button></div>${list}`;
}
function drawBody(s, inst) {
  const round = inst.rounds[inst.current];
  if (fixedTree(inst)) return treeBody(s, inst);
  if (!(round.isGroup && inst.groups)) return round.matches.map(m => drawLine(s, m)).join('');
  const gi = draw.gi, g = inst.groups[gi] ?? [], tab = groupTable(inst.rounds, g, gi);
  return `<div class="dnav"><button class="nsd-btn sm" data-dg="-1">◀</button><b>Gruppe ${gName(gi)}</b><span class="n">${gi + 1}/${inst.groups.length}</span><button class="nsd-btn sm" data-dg="1">▶</button></div>
    <div class="dtab">${tab.map((t, i) => `<div class="dt${t.id === 'P' ? ' me' : ''}"><span class="pos">${i + 1}</span><span class="nm">${flag(nationOf(s, t.id))} ${esc(short(s, t.id))}</span><span>${t.w}-${t.l}</span><span>${t.lf - t.la >= 0 ? '+' : ''}${t.lf - t.la}</span></div>`).join('')}</div>
    ${round.matches.filter(m => m.group === gi).map(m => drawLine(s, m)).join('')}`;
}
function drawView(s, inst) {
  const round = inst.rounds[inst.current];
  if (!round?.matches?.length) return '';
  const key = `${inst.eventId}|${inst.year}|${inst.sub ?? ''}`;
  if (draw.key !== key) {                                       // neues Turnier: eigene Gruppe vorauswählen, eingeklappt
    const mine = inst.groups?.findIndex(g => g.includes('P') || g.some(id => inst.teams?.[id]?.members?.includes('P')));
    Object.assign(draw, { key, gi: Math.max(0, mine ?? 0), open: false, ri: inst.current, cur: inst.current });
  }
  if (draw.cur !== inst.current) { draw.ri = inst.current; draw.cur = inst.current; }   // neue Runde: Baum springt mit
  const label = round.isGroup && inst.groups ? `${inst.groups.length} Gruppen` : `${round.matches.length} Spiele`;
  const title = fixedTree(inst) ? 'Turnierbaum' : `Auslosung · ${esc(shortRound(round.name))}`;
  return `<details class="nsd-draw"${draw.open ? ' open' : ''}><summary>📋 ${title} <span class="n">${label}</span></summary>
    <div class="nsd-draw-body">${drawBody(s, inst)}</div></details>`;
}
function bindDraw(root, s) {
  const d = root.querySelector('.nsd-draw');
  if (!d) return;
  d.addEventListener('toggle', () => { draw.open = d.open; });
  d.addEventListener('click', ev => {
    const r = ev.target.closest('[data-dr]');
    if (r) { const n = s.activeEvent.rounds.length; draw.ri = Math.max(0, Math.min(n - 1, draw.ri + Number(r.dataset.dr))); d.querySelector('.nsd-draw-body').innerHTML = drawBody(s, s.activeEvent); return; }
    const b = ev.target.closest('[data-dg]');
    if (!b) return;
    const n = s.activeEvent.groups.length;
    draw.gi = (draw.gi + Number(b.dataset.dg) + n) % n;
    d.querySelector('.nsd-draw-body').innerHTML = drawBody(s, s.activeEvent);
  });
}

// Version 241: direkte Bilanz gegen diesen Gegner
function h2hLine(s, id) {
  const h = h2hOf(s, id);
  if (!h) return '<div class="nsd-vs-h2h">Erstes Duell</div>';
  return `<div class="nsd-vs-h2h">Bilanz <b>${h.w}–${h.l}</b>${h.last ? ` · zuletzt <span class="${h.last.w ? 'pos' : 'neg'}">${h.last.w ? 'Sieg' : 'Niederlage'} ${h.last.s}</span> (${esc(h.last.n)} ${h.last.y})` : ''}</div>`;
}
function versus(s, inst, m) {
  const oppId = m.a === 'P' ? m.b : m.a, opp = getPlayer(s, oppId), p = s.player, team = inst.teams?.P;
  // Version 305: World Cup – Teams: Spanne aus dem Mittel der Mitglieder (Spielerinnen/Amateure mit eigener Spanne: deren Grenzen)
  const span = pl => (pl?.avgRange ? pl.avgRange : [(pl?.avg ?? 0) * 0.85, (pl?.avg ?? 0) * 1.15]);
  const oppSpan = inst.teams?.[oppId] ? inst.teams[oppId].members.map(id => span(getPlayer(s, id))).reduce((a, x, _, l) => [a[0] + x[0] / l.length, a[1] + x[1] / l.length], [0, 0]) : span(opp);
  const mateId = team?.members.find(id => id !== 'P'), mate = mateId && getPlayer(s, mateId);
  const r = rankOf(s, 'pdc', oppId), mine = rankOf(s, 'pdc', 'P');
  const nv = nervesOf(p, inst, oppId);
  return `<div class="nsd-vs">
    <div class="nsd-vs-side me"><div class="fl">${flag(p.nation)}</div><div class="nm">${team ? `Team ${esc(nameOf(s, 'P').replace(/^Team /, ''))}` : esc(p.name)}</div>${team && mate ? `<div class="dt">mit ${esc(mate.name)}</div>` : p.nick ? `<div class="dt">„${esc(p.nick)}“</div>` : ''}
      <div class="dt">${starIcon(p.star.level, 'sm')} Status · OOM ${mine ?? '–'}</div><div class="dt">Form ${formDots(s)}</div></div>
    <div class="nsd-vs-x">VS</div>
    <div class="nsd-vs-side"><div class="fl">${flag(nationOf(s, oppId))}</div><div class="nm">${esc(nameOf(s, oppId))}</div>
      <div class="dt">OOM ${r ?? '–'}</div><div class="dt">Ø ${Math.round(oppSpan[0])}–${Math.round(oppSpan[1])}</div></div>
  </div>
  <div class="nsd-vs-info">${h2hLine(s, oppId)}${p.walkon && !isFloor(inst) ? `<div class="nsd-vs-walk">🎵 ${esc(p.walkon.t)}${p.walkon.a ? ` – ${esc(p.walkon.a)}` : ''}</div>` : ''}${nv.pts ? `<div class="neg">😰 Nervosität −${nv.pts.toFixed(1).replace('.', ',')}: ${nv.parts.map(x => x.label).join(', ')} – Mental (Star-Status) baut sie ab</div>` : ''}${s.player.injury ? `<div class="neg">${esc(injuryText(s))}</div>` : ''}</div>`;   // Version 248: ohne Energie-Hinweis
}

export function render(app) {
  const s = app.state, inst = s.activeEvent, p = s.player;
  if (!inst) return card('Kein laufendes Turnier.', { okId: 'e-home' });
  const pm = playerMatch(inst), e = Math.round(p.energy ?? 100);
  const energy = meter({ icon: heartIcon(), label: `Energie ${e} %`, pct: e, tone: canSelfPlay(p) ? 'green' : 'red' });
  const head = `${header(p.name)}${titleBand(esc(inst.name))}`;
  if (inst.done && inst.spectator) {                       // Version 272: Zuschauer – Sieger und Finale
    const fin = inst.rounds.at(-1)?.matches?.[0], w = inst.survivors?.[0], ru = fin && (fin.a === w ? fin.b : fin.a);
    const sc = fin?.score ? (fin.a === w ? fin.score : [...fin.score].reverse()).join(':') : '';
    return frame({
      body: `${head}${darkBar(`🏆 ${esc(nameOf(s, w))} gewinnt`, 'sm')}
        <div class="nsd-card" style="font-size:1.3rem">${ru ? `Finale: ${flag(nationOf(s, w))} ${esc(nameOf(s, w))} – ${flag(nationOf(s, ru))} ${esc(nameOf(s, ru))}${sc ? ` ${sc}` : ''}` : ''}</div>${drawView(s, inst)}`,
      bottom: bar([null, null, { id: 'e-close', icon: checkIcon(), wide: true }]),
    });
  }
  if (inst.done) {
    const win = inst.place === 'W';
    return frame({
      body: `${head}${darkBar(win ? '🏆 TURNIERSIEG!' : esc(placeLabel(inst.place, inst.cat, inst.eventId)), win ? '' : 'sm')}
        <div class="nsd-result">
          <div class="nsd-result-row"><span>Preisgeld</span><b>${coin(inst.stars ?? 0)}</b></div>
          <div class="nsd-result-row"><span>Star-Status</span><b>${(inst.star ?? 0) >= 0 ? '+' : ''}${fmtNum(inst.star ?? 0, 1)}</b></div>
          ${starMeter(app.state, { starIcon, starPct, starNeed })}
          ${energy}
        </div>${win ? '' : drawView(s, inst)}${myPath(s, inst)}`,
      bottom: bar([null, null, inst.hasNext ? { id: 'e-nextsub', icon: arrowIcon(), label: 'Nächstes Turnier', wide: true }
        : { id: 'e-close', icon: checkIcon(), wide: true }]),
    });
  }
  if (pm && !pm.winner) {
    const round = inst.rounds[inst.current], lm = inst.live?.m;
    return frame({
      body: `${head}${darkBar(`${esc(round.name)} · ${formatLabel(round.format)}`, 'sm')}
        ${versus(s, inst, pm)}${drawView(s, inst)}
        <div class="nsd-result">${energy}
          ${canSelfPlay(p) ? '' : '<div class="nsd-warn">Nicht match-fit: Die KI wirft für dich und baut Leg für Leg ab.</div>'}
          ${lm ? `<div class="nsd-warn ok">Laufendes Match: ${lm.format.sets ? `Sätze ${lm.sets[inst.live.me]}:${lm.sets[1 - inst.live.me]} · ` : ''}Legs ${lm.legs[inst.live.me]}:${lm.legs[1 - inst.live.me]}</div>` : ''}
        </div>${myPath(s, inst)}`,
      bottom: bar([{ go: 'hub', icon: nicon('home'), label: 'Start' }, { id: 'e-sim', icon: '⚡', label: 'Simulieren' },
        { go: 'live', icon: arrowIcon(), label: lm ? 'Weiterspielen' : 'Spielen', wide: true }]),
    });
  }
  const lm = inst.lastMatch, tree = fixedTree(inst);
  // Version 202: ausgeschieden – Folgerunden Runde für Runde verfolgen (Turnierbaum) oder direkt beenden (Sieger kommt als News)
  if (inst.spectator) return frame({                     // Version 272: Zuschauer – Runde für Runde durchklicken
    body: `${head}${darkBar('Zuschauer', 'sm')}
      <div class="nsd-card" style="font-size:1.1rem">Du bist nicht qualifiziert – verfolge das Turnier Runde für Runde.</div>${drawView(s, inst)}`,
    bottom: bar([{ go: 'hub', icon: nicon('home'), label: 'Start' }, tree ? { id: 'e-round', icon: '▶', label: 'Nächste Runde' } : null, { id: 'e-rest', icon: '⏩', label: 'Turnier beenden', wide: true }]),
  });
  return frame({
    body: `${head}${darkBar('Ausgeschieden', 'sm red')}
      <div class="nsd-card" style="font-size:1.3rem">${lm ? `${esc(lm.round)}: ${lm.score.join(':')} gegen ${esc(nameOf(s, lm.opp))}` : ''}</div>${drawView(s, inst)}${myPath(s, inst)}`,
    bottom: bar([{ go: 'hub', icon: nicon('home'), label: 'Start' }, tree ? { id: 'e-round', icon: '▶', label: 'Nächste Runde' } : null, { id: 'e-rest', icon: '⏩', label: 'Turnier beenden', wide: true }]),
  });
}

export function mount(root, app) {
  bindHead(root, app, HELP);
  const s = app.state, on = (id, fn) => { const b = root.querySelector(id); if (b) b.onclick = fn; };
  on('#e-home', () => app.go('hub'));
  bindDraw(root, s);
  on('#e-sim', () => { s.activeEvent.live = null; playRound(s); nextRound(s); app.save(); app.go('matchstats'); });
  on('#e-rest', () => { simulateRest(s); app.save(); app.refresh(); });
  on('#e-round', () => {                                    // eine Runde weiter, Ergebnisse dieser Runde im Turnierbaum zeigen
    const inst = s.activeEvent, ri = inst.current;
    simulateRoundAI(s); nextRound(s); app.save();
    Object.assign(draw, { open: true, ri, cur: inst.current });
    app.refresh();
  });
  on('#e-nextsub', () => { nextSub(s); app.save(); app.refresh(); });
  on('#e-close', () => {
    closeEvent(s); app.save();
    if (s.interview) return app.go('interview');
    app.go(s.articles?.length ? 'news' : 'hub', { article: true });
  });
}
