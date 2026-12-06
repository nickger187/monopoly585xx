// Online-Lobby: erstellen, per Code/Link beitreten, Plätze wählen, Spiel starten,
// Wiederbeitritt nach Verbindungsabbruch und Fortsetzen gespeicherter Spiele
import { NetHost, NetClient, hostBridge, runClient, snapshot, applySnapshot, deser } from './net.js';
import { Game } from './game.js';
import { UI } from './ui.js';
import { PLAYER_COLORS, FIGURES, freeFigure } from './data.js';
import { SEAT_NAMES, seatAngle } from './scene.js';
import { saveGame, restoreGame, clearSave, getSession, setSession, randomToken } from './save.js';
import * as AI from './ai.js';
import { loadRules, rulesFormHTML, bindRulesForm } from './rulesform.js';

const MAX = 6;
const SEAT_PREF = [0, 4, 2, 6, 1, 5, 3, 7];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 14);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function status(msg, err = false) {
  const el = $('#on-status');
  el.textContent = msg;
  el.classList.toggle('err', err);
}

function copy(text, btn) {
  const done = () => { const t = btn.textContent; btn.textContent = '✔ Kopiert'; setTimeout(() => { btn.textContent = t; }, 1400); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done);
  else {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove(); done();
  }
}

function seatSVG(slots, clickable) {
  const S = 170; const c = S / 2; const half = 42;
  let svg = `<svg class="seat-map" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
    <rect x="${c - half}" y="${c - half}" width="${half * 2}" height="${half * 2}" rx="4" fill="#d4e9d8" stroke="#1d2b26" stroke-width="3"/>
    <text x="${c + half - 3}" y="${c + half - 5}" font-size="9" text-anchor="end" fill="#c62828" font-weight="900">START</text>
    <text x="${c}" y="${c + 3}" font-size="9" text-anchor="middle" fill="#b3261e" font-weight="900">TISCH</text>`;
  for (let s = 0; s < 8; s++) {
    const th = seatAngle(s);
    const r = s % 2 === 0 ? 66 : 74;
    const x = c + Math.sin(th) * r; const y = c + Math.cos(th) * r;
    const who = slots.findIndex((p) => p.seat === s);
    svg += `<circle class="seat" data-s="${s}" cx="${x}" cy="${y}" r="11" fill="${who >= 0 ? PLAYER_COLORS[who] : '#2a3746'}" style="${clickable ? '' : 'cursor:default'}"><title>${SEAT_NAMES[s]}</title></circle>`;
    if (who >= 0) svg += `<text x="${x}" y="${y + 4}" font-size="11" text-anchor="middle" fill="#fff" font-weight="900" pointer-events="none">${who + 1}</text>`;
  }
  return `${svg}</svg>`;
}

const freeSeat = (slots) => SEAT_PREF.find((s) => !slots.some((p) => p.seat === s)) ?? 0;

function setSeat(slots, id, seat) {
  const me = slots.find((s) => s.id === id);
  if (!me || seat < 0 || seat > 7) return;
  const other = slots.find((s) => s !== me && s.seat === seat);
  if (other) other.seat = me.seat;
  me.seat = seat;
}

// Lobby-Daten ohne interne Felder (Tokens) an Mitspieler senden
const publicLobby = (lobby) => ({
  resume: !!lobby.resume, aiDelay: lobby.aiDelay, rules: lobby.rules, tv: !!lobby.tv,
  slots: lobby.slots.map((s) => ({ id: s.id, name: s.name, kind: s.kind, seat: s.seat, fig: s.fig, online: s.online })),
});

// Figur wählen – hat sie schon jemand, tauschen die beiden
function setFig(slots, id, fig) {
  const me = slots.find((s) => s.id === id);
  if (!me || !FIGURES.some((f) => f.id === fig)) return;
  const other = slots.find((s) => s !== me && s.fig === fig);
  if (other) other.fig = me.fig;
  me.fig = fig;
}
const takenFigs = (slots) => slots.map((s) => s.fig).filter(Boolean);

// QR-Code (Bibliothek wird nur bei Bedarf geladen)
let qrLib = null;
function loadQR() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  if (!qrLib) {
    qrLib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
      s.onload = () => resolve(window.qrcode);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return qrLib;
}
async function showQR(el, text) {
  if (!el) return;
  try {
    const qrcode = await loadQR();
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  } catch (e) { el.textContent = ''; }
}

// Gemeinsame Lobby-Ansicht für Gastgeber und Mitspieler
function renderLobby({ lobby, code, me, isHost, onSeat, onFig, onAddAI, onRemoveAI, onStart, onSpeed, onRules, onTv }) {
  const wasOpen = !!$('#lobby-pane .house-rules[open]');
  const pane = $('#lobby-pane');
  const link = `${location.origin}${location.pathname}?lobby=${code}`;
  const resume = lobby.resume;
  const rows = lobby.slots.map((s, i) => {
    const mine = s.id === me;
    const editable = !resume && (mine || (isHost && s.kind === 'ai'));
    const tag = s.kind === 'host' ? '👑 Gastgeber' : s.kind === 'ai' ? '🤖 Computer' : '🌐 Gast';
    const conn = s.kind === 'remote' ? (s.online ? ' · 🟢 verbunden' : ' · ⚪ fehlt noch') : '';
    return `<div class="lrow${mine ? ' me' : ''}"><span class="dot" style="background:${PLAYER_COLORS[i]}"></span>
      <span class="nm">${esc(s.name)}<small>${tag}${mine ? ' · Du' : ''}${conn}</small></span>
      <select data-fig="${esc(s.id || '')}" ${editable ? '' : 'disabled'} title="Spielfigur">${FIGURES.map((f) => `<option value="${f.id}" ${s.fig === f.id ? 'selected' : ''}>${f.icon} ${f.short}</option>`).join('')}</select>
      <select data-id="${esc(s.id || '')}" ${editable ? '' : 'disabled'} title="Sitzplatz">${SEAT_NAMES.map((n, k) => `<option value="${k}" ${s.seat === k ? 'selected' : ''}>🪑 ${n.split(' ')[0]}</option>`).join('')}</select>
      ${isHost && !resume && s.kind === 'ai' ? `<button class="btn sm" data-rm="${esc(s.id)}">✕</button>` : ''}</div>`;
  }).join('');
  let ctl;
  if (isHost && resume) {
    ctl = `<span class="hint" style="margin:0;text-align:left">Fehlende Spieler übernimmt der Computer, bis sie wieder beitreten.</span>
      <button class="btn big primary" id="lb-start" style="margin-left:auto">▶ Weiterspielen</button>`;
  } else if (isHost) {
    ctl = `<button class="btn" id="lb-ai" ${lobby.slots.length >= MAX ? 'disabled' : ''}>➕ Computer</button>
      <select id="lb-speed" class="txt" style="padding:7px"><option value="900" ${lobby.aiDelay === 900 ? 'selected' : ''}>KI gemütlich</option><option value="600" ${lobby.aiDelay === 600 ? 'selected' : ''}>KI normal</option><option value="250" ${lobby.aiDelay === 250 ? 'selected' : ''}>KI schnell</option></select>
      <button class="btn big primary" id="lb-start" style="margin-left:auto" ${lobby.slots.length < 2 ? 'disabled' : ''}>▶ Spiel starten</button>`;
  } else {
    ctl = '<span class="thinking" style="margin-left:auto">Warte auf den Gastgeber</span>';
  }
  const tvBox = isHost && !resume
    ? `<label class="tv-toggle"><input type="checkbox" id="lb-tv" ${lobby.tv ? 'checked' : ''}/>
        <span><b>📺 Gameshow-Modus</b><small>Dieser Bildschirm (z. B. Fernseher) zeigt nur das Spielbrett – du spielst nicht selbst mit.
        Alle Spieler steuern ihre Züge mit dem Handy: QR-Code scannen oder Code eingeben.</small></span></label>`
    : lobby.tv ? `<div class="tv-note">📺 <b>Gameshow-Modus:</b> Das Spielbrett läuft auf dem großen Bildschirm${isHost ? '' : ' des Gastgebers'} – ${isHost ? 'die Spieler steuern' : 'du steuerst deine Züge'} mit dem Handy.</div>` : '';
  pane.innerHTML = `
    ${resume ? '<div class="resume-note">💾 Gespeichertes Spiel wird fortgesetzt</div>' : ''}
    <div class="lobby-code${lobby.tv && isHost ? ' with-qr' : ''}">${lobby.tv && isHost ? '<div id="lb-qr" class="qr"></div>' : ''}<div class="lc-main"><div class="lbl">Lobby-Code – teile ihn mit deinen Freunden</div><div class="big">${code}</div>
      <div class="linkrow"><input class="txt" readonly value="${esc(link)}" /><button class="btn" id="cp-link">🔗 Link kopieren</button><button class="btn" id="cp-code">📋 Code</button></div></div></div>
    ${tvBox}
    <div class="seat-area"><div style="flex:1">${rows}
      <p class="hint" style="text-align:left;margin:6px 0 0">${lobby.slots.length}/${MAX} Spieler${resume ? '' : ' · 🪑 Platz wählen: Auswahl oder Kreis in der Tischkarte anklicken.'}</p></div>
      ${seatSVG(lobby.slots, !resume)}</div>
    ${lobby.rules ? rulesFormHTML(lobby.rules, isHost && !resume, wasOpen) : ''}
    <div class="lobby-actions">${ctl}</div>`;
  if (isHost && !resume && lobby.rules) bindRulesForm(pane, lobby.rules, onRules);
  pane.querySelector('#cp-link').onclick = (e) => copy(link, e.currentTarget);
  pane.querySelector('#cp-code').onclick = (e) => copy(code, e.currentTarget);
  if (lobby.tv && isHost) showQR(pane.querySelector('#lb-qr'), link);
  pane.querySelector('#lb-tv')?.addEventListener('change', (e) => onTv && onTv(e.target.checked));
  if (!resume && onSeat) {
    pane.querySelectorAll('select[data-id]').forEach((el) => { el.onchange = () => onSeat(el.dataset.id, +el.value); });
    pane.querySelectorAll('circle.seat').forEach((el) => { el.onclick = () => onSeat(me, +el.dataset.s); });
  }
  if (!resume && onFig) pane.querySelectorAll('select[data-fig]').forEach((el) => { el.onchange = () => onFig(el.dataset.fig, el.value); });
  pane.querySelectorAll('[data-rm]').forEach((el) => { el.onclick = () => onRemoveAI(el.dataset.rm); });
  if (isHost) {
    pane.querySelector('#lb-ai')?.addEventListener('click', onAddAI);
    pane.querySelector('#lb-start').onclick = onStart;
    pane.querySelector('#lb-speed')?.addEventListener('change', (e) => onSpeed(+e.target.value));
  }
}

function showLobbyPane() {
  $('#online-pane').classList.add('hidden');
  $('#local-pane').classList.add('hidden');
  $('.tabs').classList.add('hidden');
  $('#resume-box').classList.add('hidden');
  $('#lobby-pane').classList.remove('hidden');
}

// Ersatzentscheidung, wenn ein Mitspieler mitten in einer Entscheidung die Verbindung verliert
function fallback(game, name, a) {
  const p = a[0];
  switch (name) {
    case 'waitAction': return a[1] === 'end' ? 'end' : 'roll';
    case 'askBuy': return AI.shouldBuy(game, p, a[1].index);
    case 'auctionBid': return 0;
    case 'raiseFunds': AI.raiseFunds(game, p, a[1]); return 'paid';
    case 'askTrade': return false;
    case 'chooseBuild': return a[1][0];
    default: return undefined;
  }
}

// Bildschirm nicht ausgehen lassen (Fernseher / Handy im Gameshow-Modus)
async function keepAwake() {
  try {
    if (!navigator.wakeLock) return;
    const req = () => navigator.wakeLock.request('screen').catch(() => {});
    await req();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') req(); });
  } catch (e) { /* nicht unterstützt */ }
}

function overlayMessage(title, text, button, onClick) {
  const m = document.createElement('div');
  m.className = 'modal-bg';
  m.innerHTML = `<div class="modal" style="text-align:center;max-width:420px"><h2>${title}</h2><p>${text}</p>
    ${button ? `<div class="btns"><button class="btn big primary">${button}</button></div>` : ''}</div>`;
  if (button) m.querySelector('button').onclick = onClick;
  $('#modal-root').appendChild(m);
  return m;
}

// ---------- Gastgeber ----------
// resume: gespeicherter Spielstand (meta.mode === 'online') oder null für eine neue Lobby
export async function createLobby(view, name, onBegin, resume = null) {
  status(resume ? 'Lobby wird wiederhergestellt …' : 'Lobby wird erstellt …');
  const net = new NetHost();
  let code;
  try {
    code = await net.open(resume ? resume.meta.code : null, (n) => status(`Alter Code ${resume.meta.code} ist noch belegt – neuer Versuch (${n}/8) …`));
  } catch (e) { status(`Fehler: ${e.message || e.type}`, true); return; }
  if (resume && code !== resume.meta.code) {
    status(`Der alte Code war nicht mehr frei. Neuer Code: ${code} – bitte an alle schicken.`, true);
  }

  const lobby = resume
    ? {
      resume: true,
      tv: !!resume.meta.tv,
      aiDelay: resume.game.aiDelay || 600,
      rules: resume.game.rules || loadRules(),
      slots: resume.meta.slots.map((s) => ({
        ...s, id: s.kind === 'host' ? 'host' : s.kind === 'ai' ? `ai-${s.token}` : null, online: s.kind !== 'remote',
      })),
    }
    : { resume: false, aiDelay: 600, rules: loadRules(), slots: [{ id: 'host', name, kind: 'host', seat: 0, token: 'host', fig: FIGURES[0].id, online: true }] };
  let started = false;
  let game = null;
  let bridge = null;
  let aiCount = 0;
  const aiNames = ['Computer Kalle', 'Computer Lotte', 'Computer Mats', 'Computer Nele', 'Computer Otto'];

  const hostSlot = lobby.slots.find((s) => s.kind === 'host') || { id: 'host', name, kind: 'host', seat: 0, token: 'host', fig: FIGURES[0].id, online: true };
  const meta = () => ({ mode: 'online', code, tv: !!lobby.tv, hostName: name, slots: lobby.slots.map((s) => ({ name: s.name, kind: s.kind, seat: s.seat, token: s.token, fig: s.fig })) });

  const push = () => {
    if (started) return;
    renderLobby({
      lobby, code, me: 'host', isHost: true,
      onSeat: (id, seat) => { setSeat(lobby.slots, id, seat); push(); },
      onFig: (id, fig) => { setFig(lobby.slots, id, fig); push(); },
      onAddAI: () => {
        if (lobby.slots.length >= MAX) return;
        aiCount++;
        lobby.slots.push({ id: `ai-${aiCount}`, token: `ai${aiCount}`, name: aiNames[(aiCount - 1) % aiNames.length], kind: 'ai', seat: freeSeat(lobby.slots), fig: freeFigure(takenFigs(lobby.slots)), online: true });
        push();
      },
      onRemoveAI: (id) => { lobby.slots = lobby.slots.filter((s) => s.id !== id); push(); },
      onSpeed: (v) => { lobby.aiDelay = v; push(); },
      onRules: () => push(),
      // Gameshow: Der Gastgeber-Bildschirm ist nur das Spielbrett und belegt keinen Spielerplatz
      onTv: (on) => {
        if (!on && lobby.slots.length >= MAX) { alert('Die Lobby ist voll – kein Platz mehr für dich als Spieler.'); push(); return; }
        lobby.tv = on;
        if (on) lobby.slots = lobby.slots.filter((s) => s.kind !== 'host');
        else if (!lobby.slots.some((s) => s.kind === 'host')) {
          if (lobby.slots.some((s) => s.seat === hostSlot.seat)) hostSlot.seat = freeSeat(lobby.slots);
          if (lobby.slots.some((s) => s.fig === hostSlot.fig)) hostSlot.fig = freeFigure(takenFigs(lobby.slots));
          lobby.slots.unshift(hostSlot);
        }
        push();
      },
      onStart: () => start(),
    });
    const pub = publicLobby(lobby);
    for (const s of lobby.slots) if (s.kind === 'remote' && s.online) net.send(s.id, { t: 'lobby', lobby: pub, code });
  };

  const sendStart = (slot) => {
    const i = lobby.slots.indexOf(slot);
    net.send(slot.id, {
      t: 'start', you: i, code, aiDelay: lobby.aiDelay, rules: game.rules, tv: !!lobby.tv,
      players: lobby.slots.map((s) => ({ name: s.name, ai: s.kind === 'ai', seat: s.seat, fig: s.fig })),
      sync: { snap: snapshot(game), history: game.history.slice(-40) },
    });
  };

  const handleAct = async (cid, m) => {
    const pid = lobby.slots.findIndex((s) => s.id === cid);
    if (pid < 0) return;
    const p = game.players[pid];
    const args = deser(game, m.args || []);
    // Bauen, Ablösen und Handeln geht auch außerhalb des eigenen Zuges – nur nicht, während eine Figur zieht
    const canAct = game.canActNow(p);
    const busy = game.actBlockReason(p);
    let value = false; let error = null;
    try {
      switch (m.kind) {
        case 'buildRequest':
          if (canAct) value = await game.buildRequest(p, +args[1]); else error = busy;
          break;
        case 'buildBatch':
          if (canAct) value = await game.buildBatch(p, Array.isArray(args[1]) ? args[1].slice(0, 40).map(Number) : []); else error = busy;
          break;
        case 'unmortgage':
          if (canAct) value = game.unmortgage(p, +args[1]); else error = busy;
          break;
        case 'sell': case 'mortgage':
          value = game[m.kind](p, +args[1]);
          break;
        case 'trade':
          if (canAct) value = await game.proposeTrade({ ...args[0], from: pid }); else error = busy;
          break;
        default: error = 'Unbekannte Aktion';
      }
    } catch (e) { console.error(e); error = 'Aktion fehlgeschlagen'; }
    net.send(cid, { t: 'actres', rid: m.rid, value, error, snap: snapshot(game) });
  };

  // Wer meldet sich? Erst über die Sitzungs-Kennung, sonst über den Namen eines fehlenden Spielers
  const findSlot = (token, nm) => lobby.slots.find((s) => s.kind === 'remote' && token && s.token === token)
    || lobby.slots.find((s) => s.kind === 'remote' && !s.online && s.name.toLowerCase() === String(nm || '').toLowerCase());

  net.handlers.msg = (cid, m) => {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      const nm = cleanName(m.name) || 'Gast';
      const slot = findSlot(m.token, nm);
      if (slot) {
        // Wiederbeitritt
        const oldId = slot.id;
        slot.id = cid; slot.online = true; if (m.token) slot.token = m.token;
        if (started) {
          const pid = lobby.slots.indexOf(slot);
          const p = game.players[pid];
          if (!p.bankrupt) p.ai = false;
          game.log(`🔌 ${p.name} ist wieder da und übernimmt die Figur.`);
          sendStart(slot);
          if (oldId && oldId !== cid) net.rebind(oldId, cid);
          bridge.ui.refresh();
        } else {
          if (oldId && oldId !== cid) net.rebind(oldId, cid);
          push();
        }
        return;
      }
      if (started || lobby.resume) { net.send(cid, { t: 'denied', reason: 'Dieses Spiel läuft bereits – du gehörst nicht zu den gespeicherten Spielern.' }); return; }
      if (lobby.slots.length >= MAX) { net.send(cid, { t: 'denied', reason: 'Die Lobby ist voll (max. 6 Spieler).' }); return; }
      lobby.slots.push({ id: cid, token: m.token || randomToken(), name: nm, kind: 'remote', seat: freeSeat(lobby.slots), fig: freeFigure(takenFigs(lobby.slots)), online: true });
      push();
      return;
    }
    if (!started) {
      if (m.t === 'seat' && !lobby.resume) { setSeat(lobby.slots, cid, +m.seat); push(); }
      if (m.t === 'fig' && !lobby.resume) { setFig(lobby.slots, cid, String(m.fig)); push(); }
      return;
    }
    if (m.t === 'act' && game) handleAct(cid, m);
  };

  net.handlers.leave = (cid) => {
    const slot = lobby.slots.find((s) => s.id === cid);
    if (!slot) return;
    if (!started) {
      if (lobby.resume) slot.online = false;
      else lobby.slots = lobby.slots.filter((s) => s !== slot);
      push();
      return;
    }
    slot.online = false;
    const p = game.players[lobby.slots.indexOf(slot)];
    if (!p.bankrupt) {
      p.ai = true;
      game.log(`📴 ${p.name} hat die Verbindung verloren – der Computer spielt, bis ${p.name} wieder beitritt.`);
      bridge.ui.refresh();
    }
  };

  const start = async () => {
    if (started || lobby.slots.length < 2) return;
    started = true;
    const players = lobby.slots.map((s) => ({ name: s.name, ai: s.kind === 'ai', seat: s.seat, fig: s.fig }));
    const ui = new UI(view);
    const ctx = {};
    bridge = hostBridge(view, ui, net, ctx);
    game = new Game({ players, aiDelay: lobby.aiDelay, rules: lobby.rules }, bridge.view, bridge.ui);
    if (resume) restoreGame(game, resume.game);
    else if (game.rules.quickDeal) game.dealProperties(); // nur der Gastgeber verteilt, Mitspieler bekommen den Snapshot
    // Wer gerade nicht verbunden ist, wird vorübergehend vom Computer gespielt
    lobby.slots.forEach((s, i) => {
      const p = game.players[i];
      if (s.kind === 'ai') p.ai = true;
      else if (s.kind === 'host') p.ai = false;
      else p.ai = p.bankrupt ? p.ai : !s.online;
    });
    ctx.game = game;
    ctx.cidOf = (pid) => {
      const s = lobby.slots[pid];
      return s.kind === 'remote' && s.online && net.conns.has(s.id) && !game.players[pid].ai ? s.id : null;
    };
    ctx.fallback = (nm, a) => fallback(game, nm, a);
    game.onTurnStart = () => saveGame(game, meta());
    game.onGameOver = () => clearSave();
    view.updateProperty = (idx, anim) => view.syncProperty(idx, game, anim);
    view.setupPlayers(game.players);
    view.setupSeats(game.players);
    view.restoreState(game);
    if (lobby.tv) {
      // Gameshow: Dieser Bildschirm ist nur das Spielbrett (Kamera wechselt zum Spieler am Zug)
      ui.myId = null;
      ui.tvMode = true;
      ui.fixedSeat = null;
      view.setChase(view.autoCam); // Kamera folgt der Figur beim Ziehen (🎥 schaltet die Kameraführung ab)
      const cb = $('#btn-cam');
      if (cb) cb.title = 'Automatische Kameraführung an/aus';
      document.body.classList.add('tv');
      const tvc = $('#tv-code');
      tvc.innerHTML = `<div id="tv-qr" class="qr"></div><div>📱 Wieder verbinden:<br><b>${code}</b></div>`;
      tvc.classList.remove('hidden');
      showQR(tvc.querySelector('#tv-qr'), `${location.origin}${location.pathname}?lobby=${code}`);
      keepAwake();
    } else {
      ui.myId = 0;
      ui.fixedSeat = players[0].seat;
    }
    ui.attach(game);
    game.history.forEach((h) => ui.log(h));
    for (const s of lobby.slots) if (s.kind === 'remote' && s.online) sendStart(s);
    bridge.ui.refresh();
    window.game = game;
    onBegin();
    await view.viewSeat(lobby.tv ? game.cur.seat : ui.fixedSeat, 1600);
    if (!resume) game.log(lobby.tv ? `📺 Gameshow mit ${players.length} Spielern gestartet – gespielt wird am Handy.` : `🌐 Online-Spiel mit ${players.length} Spielern gestartet.`);
    game.start();
  };

  showLobbyPane();
  push();
}

// ---------- Mitspieler ----------
// Gibt true zurück, wenn die Verbindung steht.
async function joinLobby(view, code, name, onBegin, quiet = false) {
  if (!quiet) status('Verbinde mit der Lobby …');
  const sess = getSession();
  const token = sess && sess.code === code && sess.token ? sess.token : randomToken();
  setSession({ code, token, name });
  const net = new NetClient();
  try {
    await net.join(code);
  } catch (e) {
    try { net.peer && net.peer.destroy(); } catch (x) { /* ignorieren */ }
    if (!quiet) status(e.message || 'Verbindung fehlgeschlagen', true);
    return false;
  }
  net.send({ t: 'hello', name, token });
  let started = false;
  net.handlers.msg = (m) => {
    if (m.t === 'denied') { status(m.reason, true); return; }
    if (m.t === 'lobby') {
      showLobbyPane();
      renderLobby({ lobby: m.lobby, code: m.code, me: net.id, isHost: false, onSeat: (id, seat) => net.send({ t: 'seat', seat }), onFig: (id, fig) => net.send({ t: 'fig', fig }) });
      return;
    }
    if (m.t === 'start' && !started) {
      started = true;
      const ui = new UI(view);
      ui.net = net;
      const game = new Game({ players: m.players, aiDelay: m.aiDelay, rules: m.rules }, null, ui);
      ui.myId = m.you;
      ui.fixedSeat = m.players[m.you].seat;
      if (m.tv) {
        // Gameshow: Das Handy ist nur die Fernbedienung – kein 3D-Brett
        ui.controller = true;
        view.paused = true;
        if (m.sync) applySnapshot(game, m.sync.snap);
        ui.attach(game);
        (m.sync?.history || []).forEach((h) => ui.log(h));
        window.game = game;
        runClient(net, game, view, ui, { controller: true });
        onBegin();
        keepAwake();
        return;
      }
      view.updateProperty = (idx, anim) => view.syncProperty(idx, game, anim);
      view.setupPlayers(game.players);
      view.setupSeats(game.players);
      if (m.sync) {
        applySnapshot(game, m.sync.snap);
        view.restoreState(game);
      }
      ui.attach(game);
      (m.sync?.history || []).forEach((h) => ui.log(h));
      window.game = game;
      runClient(net, game, view, ui);
      onBegin();
      view.viewSeat(ui.fixedSeat, 1600);
    }
  };
  net.handlers.close = () => {
    if (!started) { status('Verbindung zur Lobby getrennt.', true); return; }
    // Automatisch neu verbinden: Seite mit Beitrittslink neu laden, die Sitzung bleibt erhalten
    overlayMessage('📴 Verbindung verloren', 'Verbinde neu … Deine Figur spielt solange der Computer.', null);
    setTimeout(() => { location.href = `${location.pathname}?lobby=${code}`; }, 2000);
  };
  return true;
}

// Beitritt mit mehreren Versuchen (z. B. wenn der Gastgeber gerade neu lädt)
async function joinWithRetry(view, code, name, onBegin) {
  const MAX_TRIES = 40;
  for (let i = 1; i <= MAX_TRIES; i++) {
    status(i === 1 ? `Verbinde mit Lobby ${code} …` : `Gastgeber noch nicht erreichbar – neuer Versuch (${i}/${MAX_TRIES}) …`);
    if (await joinLobby(view, code, name, onBegin, true)) return;
    await sleep(4000);
  }
  status('Der Gastgeber ist nicht erreichbar. Ist das Spiel noch offen?', true);
}

export function initOnline(view, onBegin) {
  const nameEl = $('#on-name');
  const codeEl = $('#on-code');
  nameEl.value = localStorage.getItem('stadtbaron-name') || '';
  const getName = () => {
    const n = cleanName(nameEl.value);
    if (!n) { status('Bitte gib zuerst deinen Namen ein.', true); nameEl.focus(); return null; }
    localStorage.setItem('stadtbaron-name', n);
    return n;
  };
  $('#tab-local').onclick = () => {
    $('#tab-local').classList.add('on'); $('#tab-online').classList.remove('on');
    $('#local-pane').classList.remove('hidden'); $('#online-pane').classList.add('hidden');
  };
  $('#tab-online').onclick = () => {
    $('#tab-online').classList.add('on'); $('#tab-local').classList.remove('on');
    $('#online-pane').classList.remove('hidden'); $('#local-pane').classList.add('hidden');
  };
  let busy = false;
  $('#btn-create').onclick = async () => {
    const n = getName(); if (!n || busy) return;
    busy = true; await createLobby(view, n, onBegin); busy = false;
  };
  const join = async () => {
    const n = getName(); if (!n || busy) return;
    const code = codeEl.value.toUpperCase().trim();
    if (code.length !== 5) { status('Der Code hat 5 Zeichen.', true); return; }
    busy = true; await joinLobby(view, code, n, onBegin); busy = false;
  };
  $('#btn-join').onclick = join;
  codeEl.onkeydown = (e) => { if (e.key === 'Enter') join(); };
  codeEl.oninput = () => { codeEl.value = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };

  // Beitrittslink: ?lobby=CODE
  const param = (new URLSearchParams(location.search).get('lobby') || '').toUpperCase().slice(0, 5);
  if (param) {
    $('#tab-online').onclick();
    codeEl.value = param;
    const sess = getSession();
    if (sess && sess.code === param && sess.name) {
      // Wir waren schon in dieser Lobby: automatisch wieder beitreten
      nameEl.value = sess.name;
      busy = true;
      joinWithRetry(view, param, sess.name, onBegin).finally(() => { busy = false; });
    } else {
      status(nameEl.value ? 'Klicke auf „Beitreten“.' : 'Gib deinen Namen ein und klicke auf „Beitreten“.');
      (nameEl.value ? $('#btn-join') : nameEl).focus();
    }
  }
}
