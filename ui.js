import { FIELDS, GROUPS, BUYABLE, groupMembers, JAIL_FINE, RULE_TOGGLES, rulesSummary, figureById } from './data.js';
import { ser, applySnapshot } from './net.js';
import { sound } from './sound.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel) => document.querySelector(sel);

function fieldColor(f) {
  if (f.type === 'street') return GROUPS[f.group].color;
  if (f.type === 'station') return '#37474f';
  if (f.type === 'utility') return '#78909c';
  return '#999';
}

export class UI {
  constructor(view) {
    this.view = view;
    this.pending = null;
    this.logOpen = true;
    this.net = null;        // NetClient, wenn dieser Rechner Mitspieler in einer Online-Lobby ist
    this.fixedSeat = null;  // Online: Kamera bleibt immer am eigenen Platz
    this.aborts = [];       // offene Entscheidungen, die bei abgelaufener Zugzeit geschlossen werden
  }

  // Entscheidung registrieren; fn schließt den Dialog und löst ihn mit einem Standardwert auf
  track(p, fn) {
    const e = { pid: p.id, fn };
    this.aborts.push(e);
    return () => { this.aborts = this.aborts.filter((x) => x !== e); };
  }

  // Zugzeit abgelaufen: alle offenen Dialoge dieses Spielers schließen
  abortAsk(p) {
    const list = this.aborts.filter((x) => x.pid === p.id);
    this.aborts = this.aborts.filter((x) => x.pid !== p.id);
    list.forEach((x) => { try { x.fn(); } catch (e) { console.error(e); } });
    if (list.length && (this.myId == null ? !p.ai : this.myId === p.id)) this.toast('⏳ Zeit abgelaufen!');
  }

  // Countdown oben in der Mitte (Hausregel Zugzeit)
  updateClock() {
    const g = this.game;
    let el = $('#turn-clock');
    const d = g && g.deadlineInfo ? g.deadlineInfo() : null;
    if (!d) { if (el) el.classList.add('hidden'); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'turn-clock';
      document.body.appendChild(el);
    }
    const p = g.players[d.pid];
    const s = Math.ceil(d.left / 1000);
    const mine = this.myId != null ? this.myId === p.id : false;
    el.innerHTML = `<span class="dot" style="background:${p.color}"></span>⏳ ${mine ? 'Deine Zeit' : esc(p.name)}: <b>${s} s</b>`;
    el.classList.remove('hidden');
    el.classList.toggle('low', s <= 10);
    const warn = this.myId != null ? mine : !p.ai;
    if (warn && s <= 5 && s > 0 && s !== this._lastTick) { this._lastTick = s; sound.beep(false); }
  }

  // Aktionen (Bauen, Hypothek, Handel): lokal direkt, online über den Gastgeber
  async doAction(kind, ...args) {
    const g = this.game;
    if (this.net) {
      const res = await this.net.act(kind, ser(g, args));
      applySnapshot(g, res.snap);
      this.refresh();
      if (res.error) this.toast(res.error);
      return res.value;
    }
    if (kind === 'trade') return g.proposeTrade(args[0]);
    return g[kind](...args);
  }

  attach(game) {
    this.game = game;
    $('#hud').classList.remove('hidden');
    if (this.controller) {
      document.body.classList.add('controller');
      $('#ctrl').classList.remove('hidden');
    }
    // Auf dem Handy startet das Protokoll zugeklappt (📜 öffnet es)
    if (window.matchMedia('(max-width: 720px), (max-height: 520px)').matches) {
      this.logOpen = false;
      $('#log').classList.add('hidden');
    }
    $('#btn-log').onclick = () => { this.logOpen = !this.logOpen; $('#log').classList.toggle('hidden', !this.logOpen); };
    $('#btn-cam').onclick = (e) => {
      this.view.autoCam = !this.view.autoCam;
      e.currentTarget.classList.toggle('off', !this.view.autoCam);
      if (this.tvMode) {
        // Gameshow: Sitzplatzwechsel und Verfolgerkamera gemeinsam an/aus
        this.view.setChase(this.view.autoCam);
        if (this.view.autoCam && this.game.cur) this.view.viewSeat(this.game.cur.seat);
        this.toast(this.view.autoCam ? '🎥 Automatische Kamera an' : '🎥 Automatische Kamera aus – Ansicht frei drehbar');
      }
    };
    const speeds = [1, 2, 4, 0.5];
    let si = 0;
    $('#btn-speed').onclick = (e) => { si = (si + 1) % speeds.length; this.view.speed = speeds[si]; e.currentTarget.textContent = `⏩ ${speeds[si]}×`; };
    $('#btn-help').onclick = () => this.showRules();
    if (game.rules.timeLimit) setInterval(() => this.updateBank(), 1000);
    if (game.rules.turnTime) this._clockIv = setInterval(() => this.updateClock(), 250);
    const modes = [['day', '☀️', 'Tag'], ['night', '🌙', 'Nacht – Stadt des Lichts'], ['auto', '🌗', 'Tag-Nacht-Wechsel']];
    const lightBtn = $('#btn-light');
    const showLight = () => {
      const m = modes.find((x) => x[0] === this.view.lightMode) || modes[0];
      lightBtn.textContent = m[1];
      lightBtn.title = `Beleuchtung: ${m[2]}`;
    };
    lightBtn.onclick = () => {
      const i = modes.findIndex((x) => x[0] === this.view.lightMode);
      const next = modes[(i + 1) % modes.length];
      this.view.setLightMode(next[0]);
      showLight();
      this.toast(`${next[1]} ${next[2]}`);
    };
    showLight();
    $('#btn-sound').onclick = () => this.toggleSoundPanel();
    this.updateSoundIcon();
    sound.startMusic();
    this.view.onFieldClick = (idx) => this.showField(idx);
    this.refresh();
  }

  // ---------- Allgemein ----------
  log(msg) {
    const el = $('#log');
    const d = document.createElement('div');
    d.textContent = msg;
    el.appendChild(d);
    while (el.children.length > 250) el.removeChild(el.firstChild);
    el.scrollTop = el.scrollHeight;
    if (this.controller) {
      this.recent = [...(this.recent || []), msg].slice(-6);
      const c = $('#c-log');
      if (c) c.innerHTML = this.recent.map((x) => `<div>${esc(x)}</div>`).join('');
    }
  }

  // ---------- Gameshow-Handy ----------
  // Statt des Spielbretts: eigener Kontostand, Besitz, wer dran ist, letzte Ereignisse
  renderController() {
    const g = this.game;
    const me = g.players[this.myId];
    const el = $('#ctrl');
    if (!me || !el) return;
    const own = FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === me.id);
    const props = own.map((f) => {
      const pr = g.props[f.index];
      return `<div class="c-prop${pr.mortgaged ? ' m' : ''}" data-f="${f.index}"><span class="sw" style="background:${fieldColor(f)}"></span>
        <span class="nm">${esc(f.name)}</span><span class="hs">${pr.houses === 5 ? '🏨' : '🏠'.repeat(pr.houses)}${pr.mortgaged ? ' Hyp.' : ''}</span></div>`;
    }).join('') || '<div class="c-empty">Noch keine Grundstücke</div>';
    const cur = g.cur;
    const mine = cur.id === me.id && !g.over;
    const others = g.players.filter((p) => p !== me).map((p) => `<span class="c-other${p.bankrupt ? ' out' : ''}${p === cur ? ' cur' : ''}" style="--c:${p.color}">
      <span class="dot"></span>${esc(p.name)} <b>${p.bankrupt ? '💥' : `${p.money} €`}</b></span>`).join('');
    el.innerHTML = `<div class="c-head" style="--c:${me.color}">
        <div class="c-name"><span class="dot"></span>${esc(me.name)}</div>
        <div class="c-money">${me.money} €</div>
        <div class="c-sub">📍 ${esc(FIELDS[me.pos].name)}${me.inJail ? ' · 🔒 im Gefängnis' : ''}${me.jailCards.length ? ` · 🎫 ${me.jailCards.length} Freikarte` : ''}${me.bankrupt ? ' · 💥 bankrott' : ''}</div>
      </div>
      <div class="c-turn${mine ? ' mine' : ''}">${mine ? '🎲 Du bist dran!' : `<span class="dot" style="background:${cur.color}"></span>${esc(cur.name)} ist dran – schau auf den Bildschirm`}</div>
      <div class="c-others">${others}</div>
      <div class="c-sec">🏠 Deine Grundstücke (${own.length})</div>
      <div class="c-props">${props}</div>
      <div class="c-sec">📜 Zuletzt</div>
      <div id="c-log" class="c-log">${(this.recent || []).map((x) => `<div>${esc(x)}</div>`).join('')}</div>`;
    el.querySelectorAll('[data-f]').forEach((d) => { d.onclick = () => this.showField(+d.dataset.f); });
  }

  toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  moneyFx(p, amount) {
    if (amount && performance.now() - (this._cashT || 0) > 180) { this._cashT = performance.now(); sound.cash(amount > 0); }
    const card = document.querySelector(`.pcard[data-id="${p.id}"]`);
    this.refresh();
    if (!card || !amount) return;
    const fx = document.createElement('div');
    fx.className = `fx ${amount > 0 ? 'plus' : 'minus'}`;
    fx.textContent = `${amount > 0 ? '+' : '−'}${Math.abs(amount)} €`;
    card.appendChild(fx);
    setTimeout(() => fx.remove(), 1400);
  }

  // ---------- Lautstärke ----------
  updateSoundIcon() {
    const b = $('#btn-sound');
    if (b) b.textContent = sound.muted || (sound.sfxVol === 0 && sound.musicVol === 0) ? '🔇' : '🔊';
  }

  toggleSoundPanel() {
    const old = $('#sound-panel');
    if (old) { old.remove(); return; }
    const el = document.createElement('div');
    el.id = 'sound-panel';
    el.className = 'panel';
    el.innerHTML = `<div class="sp-row"><span>🔔 Effekte</span><input type="range" min="0" max="100" value="${Math.round(sound.sfxVol * 100)}" data-k="sfx"></div>
      <div class="sp-row"><span>🎵 Musik</span><input type="range" min="0" max="100" value="${Math.round(sound.musicVol * 100)}" data-k="music"></div>
      <label class="sp-mute"><input type="checkbox" ${sound.muted ? 'checked' : ''}> Alles stumm</label>`;
    document.body.appendChild(el);
    el.querySelectorAll('input[type=range]').forEach((r) => {
      r.oninput = () => { sound.setVolumes({ [r.dataset.k]: r.value / 100 }); this.updateSoundIcon(); };
      r.onchange = () => { if (r.dataset.k === 'sfx') sound.chime(); };
    });
    el.querySelector('input[type=checkbox]').onchange = (e) => { sound.setVolumes({ muted: e.target.checked }); this.updateSoundIcon(); };
    setTimeout(() => {
      const close = (e) => {
        if (!el.contains(e.target) && e.target.id !== 'btn-sound') { el.remove(); document.removeEventListener('pointerdown', close); }
      };
      document.addEventListener('pointerdown', close);
    });
  }

  // Zahlung per Kartenlesegerät: Der zahlende Spieler zieht seine Karte durch den Schlitz.
  swipeCard(p, amount, creditor, reason = '', opts = {}) {
    const auto = p.ai || !!(opts && opts.auto);
    return new Promise((resolve) => {
      const num = String(4000 + p.id * 1111).slice(-4);
      const m = this.modal(`<div class="reader-wrap">
        <div class="reader-title"><span style="color:${p.color}">${esc(p.name)}</span> bezahlt ${amount} €${creditor ? ` an <span style="color:${creditor.color}">${esc(creditor.name)}</span>` : ' an die Bank'}${reason ? `<small>${esc(reason)}</small>` : ''}</div>
        <div class="reader">
          <div class="slot-back"></div>
          <div class="ccard" style="--c:${p.color}">
            <div class="cc-bank">STADTBARON BANK</div><div class="cc-chip"></div>
            <div class="cc-num">•••• •••• •••• ${num}</div><div class="cc-name">${esc(p.name.toUpperCase())}</div>
            <div class="cc-stripe"></div>
          </div>
          <div class="reader-body">
            <div class="lcd"><div class="lcd-amt">−${amount},00 €</div><div class="lcd-msg">${auto ? 'Karte wird gelesen…' : 'Karte durchziehen ➜'}</div></div>
            <div class="leds"><span></span><span></span><span></span></div>
          </div>
        </div>
        ${auto ? '' : '<div class="reader-hint">Ziehe die Karte mit <span class="mouse-only">der Maus</span><span class="touch-only">dem Finger</span> von links nach rechts durch den Schlitz.</div>'}
      </div>`, { cls: 'reader-modal' });
      const card = m.querySelector('.ccard');
      const msg = m.querySelector('.lcd-msg');
      const lcd = m.querySelector('.lcd');
      const START = -150; const END = 330; // Pixelweg der Karte
      let x = START;
      const setX = (v) => { x = v; card.style.transform = `translateX(${v}px)`; };
      setX(START);
      const success = () => {
        lcd.classList.add('ok');
        msg.textContent = '✔ Zahlung erfolgreich';
        m.querySelectorAll('.leds span').forEach((s) => s.classList.add('on'));
        sound.beep(true);
        setTimeout(() => { m.close(); resolve(); }, auto ? 550 : 750);
      };
      if (auto) {
        const dur = Math.max(450, Math.min(900, (this.game?.aiDelay ?? 600) * 1.2));
        card.style.transition = `transform ${dur}ms cubic-bezier(.45,0,.55,1)`;
        setTimeout(() => setX(END), 250);
        setTimeout(success, 250 + dur);
        return;
      }
      const untrack = this.track(p, () => { m.close(); resolve(); });
      const done = resolve;
      resolve = () => { untrack(); done(); };
      let drag = null;
      card.onpointerdown = (e) => {
        try { card.setPointerCapture(e.pointerId); } catch (err) { /* ignorieren */ }
        card.style.transition = 'none';
        // Auf kleinen Bildschirmen ist das Lesegerät verkleinert (CSS zoom) – Fingerweg umrechnen
        const z = card.getBoundingClientRect().width / card.offsetWidth || 1;
        drag = { sx: e.clientX, x0: x, t0: performance.now(), z };
        msg.textContent = 'Lese Karte…';
        lcd.classList.remove('err');
      };
      card.onpointermove = (e) => {
        if (!drag) return;
        setX(Math.max(START, Math.min(END, drag.x0 + (e.clientX - drag.sx) / drag.z)));
      };
      card.onpointerup = () => {
        if (!drag) return;
        const dt = performance.now() - drag.t0;
        drag = null;
        if (x >= END - 5) {
          if (dt < 110) {
            msg.textContent = 'Zu schnell! Nochmal';
          } else { success(); return; }
        } else msg.textContent = 'Bitte ganz durchziehen';
        lcd.classList.add('err');
        sound.beep(false);
        card.style.transition = 'transform .35s ease';
        setX(START);
      };
    });
  }

  modal(html, { clear = false, cls = '' } = {}) {
    const bg = document.createElement('div');
    bg.className = `modal-bg${clear ? ' clear' : ''}`;
    bg.innerHTML = `<div class="modal ${cls}">${html}</div>`;
    $('#modal-root').appendChild(bg);
    bg.close = () => bg.remove();
    return bg;
  }

  setCurrent(p) {
    if (this.controller) {
      // Gameshow-Handy: kein Spielbrett – nur Signal, wenn man selbst dran ist
      if (p.id === this.myId) {
        setTimeout(() => sound.chime(), 300);
        try {
          if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([120, 60, 120]);
        } catch (e) { /* egal */ }
      }
      this.refresh();
      return;
    }
    this.view.setActive(p.id);
    if (this.tvMode) {
      // Gameshow-Fernseher: Kamera wechselt zu jedem Spieler am Zug
      setTimeout(() => sound.chime(), 300);
      if (this.view.autoCam) this.view.viewSeat(p.seat);
      this.refresh();
      return;
    }
    if (this.myId != null ? p.id === this.myId : !p.ai) setTimeout(() => sound.chime(), 300);
    // Eigene Perspektive: Kamera wechselt zum Sitzplatz des menschlichen Spielers am Zug.
    // Bei Computerzügen bleibt die Sicht des letzten Menschen (außer es spielen nur Computer).
    const humans = this.game.players.filter((x) => !x.ai && !x.bankrupt);
    if (this.fixedSeat !== null) {
      this.view.viewSeat(this.fixedSeat);
    } else if (!p.ai || humans.length === 0) {
      if (this.view.currentSeat !== p.seat && humans.length > 1) this.toast(`🪑 Platzwechsel: ${p.name} ist dran`);
      this.view.viewSeat(p.seat);
    }
    this.refresh();
  }

  refresh() {
    const g = this.game;
    if (!g) return;
    // Spielerkarten
    const wrap = $('#players');
    wrap.innerHTML = g.players.map((p) => {
      const chips = FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === p.id)
        .map((f) => `<span class="chip${g.props[f.index].mortgaged ? ' m' : ''}" style="background:${fieldColor(f)}" title="${esc(f.name)}"></span>`).join('');
      const badges = [];
      if (p.ai) badges.push('🤖 Computer');
      if (p.inJail) badges.push(`🔒 im Gefängnis (${p.jailTurns}/3)`);
      if (p.jailCards.length) badges.push(`🎫 ${p.jailCards.length} Freikarte`);
      if (p.bankrupt) badges.push('💥 bankrott');
      return `<div class="pcard${g.current === p.id ? ' active' : ''}${p.bankrupt ? ' bankrupt' : ''}" data-id="${p.id}" style="--c:${p.color}">
        <div class="row1"><span class="dot"></span><span class="name" title="${esc(figureById(p.fig)?.name || '')}">${figureById(p.fig)?.icon || ''} ${esc(p.name)}${this.myId === p.id ? ' <small style="color:#ffcc80">(Du)</small>' : ''}</span><span class="money">${p.money} €</span></div>
        <div class="row2">${chips}</div>
        ${badges.length ? `<div class="badges">${badges.join(' · ')}</div>` : ''}
      </div>`;
    }).join('');
    wrap.querySelectorAll('.pcard').forEach((el) => { el.onclick = () => this.showPlayer(g.players[+el.dataset.id]); });
    if (this.controller) this.renderController();
    this.updateBank();
    this.renderActions();
  }

  updateBank() {
    const g = this.game;
    if (!g) return;
    const parts = [`🏦 Bank: 🏠 ${g.bank.houses} Häuser · 🏨 ${g.bank.hotels} Hotels`];
    if (g.rules.parkingPot) parts.push(`🌳 Kasse: <b>${g.pot} €</b>`);
    const tl = g.timeLeftMs();
    if (tl != null && !g.over) {
      const m = Math.floor(tl / 60000); const s = Math.floor((tl % 60000) / 1000);
      parts.push(`<span class="${tl < 120000 ? 'tl-low' : ''}">⏱ ${m}:${String(s).padStart(2, '0')}</span>`);
    }
    $('#bank').innerHTML = parts.join(' · ');
    // Stadtpark-Kasse als Geldscheine in der Brettmitte
    if (!this.controller && !this.view?.paused) this.view?.setPot?.(g.rules.parkingPot ? g.pot : 0);
    // Handy: Kasse/Zeit stehen zusätzlich in der Zugzeile, weil das Bank-Feld dort ausgeblendet ist
    const extra = $('#turn-extra');
    if (extra) extra.innerHTML = parts.slice(1).join(' · ');
  }

  renderActions() {
    const g = this.game;
    const p = g.cur;
    const info = $('#turn-info');
    const acts = $('#actions');
    info.innerHTML = `<span class="dot" style="background:${p.color}"></span>${esc(p.name)} ist am Zug · Feld: ${esc(FIELDS[p.pos].name)}<span id="turn-extra"></span>`;
    this.updateBank();
    if (g.over) { acts.innerHTML = ''; return; }
    if (p.ai || !this.pending || this.pending.p !== p) {
      let html = p.ai ? '<span class="thinking">Computer spielt</span>' : `<span class="thinking">${esc(p.name)} ist dran</span>`;
      const me = this.myId != null ? g.players[this.myId] : null;
      if (me && me !== p && !me.bankrupt && !g.over) {
        // Online: Auch außerhalb des eigenen Zuges bauen und handeln
        const ok = g.canActNow(me);
        html += `<div class="offturn"><button class="btn sm" data-o="manage">🏗 Verwalten</button>
          <button class="btn sm" data-o="trade" ${ok ? '' : `disabled title="${esc(g.actBlockReason(me))}"`}>🤝 Handeln</button></div>`;
      } else if (!me && !this.tvMode && !g.rules.ownTurnOnly && !g.over && g.players.some((x) => !x.ai && !x.bankrupt && x !== p)) {
        html += '<div class="offhint">Bauen &amp; Handeln außerhalb des Zuges: eigene Spielerkarte links anklicken</div>';
      }
      acts.innerHTML = html;
      acts.querySelectorAll('[data-o]').forEach((b) => {
        b.onclick = () => (b.dataset.o === 'manage' ? this.openManage(me) : this.openTrade(me));
      });
      return;
    }
    const ph = this.pending.phase;
    const btns = [];
    if (ph === 'roll') btns.push('<button class="btn big primary" data-a="roll">🎲 Würfeln</button>');
    if (ph === 'jail') {
      btns.push('<button class="btn primary" data-a="roll">🎲 Pasch versuchen</button>');
      btns.push(`<button class="btn gold" data-a="pay" ${p.money < JAIL_FINE ? 'disabled' : ''}>💶 ${JAIL_FINE} € zahlen</button>`);
      if (p.jailCards.length) btns.push('<button class="btn green" data-a="card">🎫 Freikarte</button>');
    }
    if (ph === 'end') btns.push('<button class="btn big green" data-a="end">✔ Zug beenden</button>');
    btns.push('<button class="btn" data-a="manage">🏗 Verwalten</button>');
    btns.push('<button class="btn" data-a="trade">🤝 Handeln</button>');
    acts.innerHTML = btns.join('');
    acts.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.a;
        if (a === 'manage') return this.openManage(p);
        if (a === 'trade') return this.openTrade(p);
        const pend = this.pending;
        this.pending = null;
        this.renderActions();
        pend.resolve(a);
      };
    });
  }

  waitAction(p, phase) {
    return new Promise((resolve) => {
      let untrack = null;
      const pend = { p, phase, resolve: (v) => { if (untrack) untrack(); resolve(v); } };
      untrack = this.track(p, () => {
        if (this.pending === pend) { this.pending = null; this.renderActions(); }
        resolve(undefined);
      });
      this.pending = pend;
      this.renderActions();
    });
  }

  // ---------- Urkunden ----------
  deedHTML(idx) {
    const g = this.game;
    const f = FIELDS[idx];
    const pr = g.props[idx];
    let rows = '';
    let head = '';
    if (f.type === 'street') {
      const gr = GROUPS[f.group];
      head = `<div class="head" style="background:${gr.color}"><small>${esc(gr.name.toUpperCase())}</small><b>${esc(f.name)}</b></div>`;
      const r = f.rent;
      rows = `<tr><td>Miete</td><td>${r[0]} €</td></tr>
        <tr><td>Mit kompletter Gruppe</td><td>${r[0] * 2} €</td></tr>
        <tr><td>Mit 1 Haus</td><td>${r[1]} €</td></tr>
        <tr><td>Mit 2 Häusern</td><td>${r[2]} €</td></tr>
        <tr><td>Mit 3 Häusern</td><td>${r[3]} €</td></tr>
        <tr><td>Mit 4 Häusern</td><td>${r[4]} €</td></tr>
        <tr><td>Mit Hotel</td><td>${r[5]} €</td></tr>
        <tr class="sep"><td>Hauskosten</td><td>${gr.house} €</td></tr>
        <tr><td>Hotel</td><td>${gr.house} € + 4 Häuser</td></tr>`;
    } else if (f.type === 'station') {
      head = `<div class="head" style="background:#37474f"><small>BAHNHOF</small><b>🚂 ${esc(f.name)}</b></div>`;
      rows = `<tr><td>Miete</td><td>25 €</td></tr><tr><td>2 Bahnhöfe</td><td>50 €</td></tr>
        <tr><td>3 Bahnhöfe</td><td>100 €</td></tr><tr><td>4 Bahnhöfe</td><td>200 €</td></tr>`;
    } else {
      head = `<div class="head" style="background:#607d8b"><small>VERSORGUNGSWERK</small><b>${f.icon} ${esc(f.name)}</b></div>`;
      rows = '<tr><td colspan="2">Besitzt man ein Werk: 4 × Augenzahl.<br>Besitzt man beide: 10 × Augenzahl.</td></tr>';
    }
    rows += `<tr class="sep"><td>Kaufpreis</td><td>${f.price} €</td></tr><tr><td>Hypothekenwert</td><td>${f.mortgage} €</td></tr>`;
    let owner = '<div class="owner">Gehört der Bank</div>';
    if (pr.owner !== null) {
      const o = g.players[pr.owner];
      const b = f.type === 'street' && pr.houses ? ` · ${pr.houses === 5 ? '🏨 Hotel' : `${'🏠'.repeat(pr.houses)}`}` : '';
      owner = `<div class="owner" style="color:${o.color}">Besitzer: ${esc(o.name)}${b}</div>`;
      if (pr.mortgaged) owner += '<div class="mort">MIT HYPOTHEK BELASTET</div>';
      else if (pr.owner !== null) owner += `<div class="owner">Aktuelle Miete: ${f.type === 'utility' ? (g.countType(pr.owner, 'utility') === 2 ? '10' : '4') + ' × Augen' : `${g.rentFor(idx)} €`}</div>`;
    }
    return `<div class="deed">${head}<table>${rows}</table>${owner}</div>`;
  }

  showField(idx) {
    const f = FIELDS[idx];
    let body;
    if (BUYABLE(f)) body = this.deedHTML(idx);
    else {
      const desc = {
        go: 'Jedes Mal, wenn du über START ziehst oder darauf landest, erhältst du 200 €.',
        jail: 'Hier sitzt man im Gefängnis – oder ist nur zu Besuch. Raus kommst du mit einem Pasch, 50 € Kaution oder einer Freikarte.',
        parking: 'Ein ruhiges Plätzchen. Hier passiert nichts.',
        gotojail: 'Gehe direkt ins Gefängnis. Du kommst nicht über START.',
        chance: 'Ziehe eine Glück-Karte.',
        chest: 'Ziehe eine Stadtkasse-Karte.',
        tax: `Zahle ${f.amount} € an die Bank.`,
      }[f.type];
      body = `<p style="max-width:280px">${desc}</p>`;
    }
    const m = this.modal(`<button class="close-x">✕</button><h2>${esc(f.name)}</h2>${body}`, { clear: true });
    m.querySelector('.close-x').onclick = () => m.close();
    setTimeout(() => { if (m.isConnected) m.close(); }, 9000);
  }

  showPlayer(p) {
    const g = this.game;
    const list = FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === p.id)
      .map((f) => {
        const pr = g.props[f.index];
        return `<div class="mrow${pr.mortgaged ? ' mortgaged' : ''}"><span class="sw" style="background:${fieldColor(f)}"></span>
          <span class="nm">${esc(f.name)}</span><span class="hs">${pr.houses === 5 ? '🏨' : '🏠'.repeat(pr.houses)}</span></div>`;
      }).join('') || '<p>Keine Grundstücke.</p>';
    const m = this.modal(`<button class="close-x">✕</button><h2 style="color:${p.color}">${esc(p.name)}</h2>
      <p>Bargeld: <b>${p.money} €</b> · Gesamtvermögen: <b>${g.netWorth(p)} €</b>${p.jailCards.length ? ` · 🎫 ${p.jailCards.length}` : ''}</p>
      <div style="width:min(420px,88vw)">${list}</div>
      ${!p.ai && !p.bankrupt && !g.over && !this.tvMode && (this.myId == null || this.myId === p.id)
    ? `<div class="btns"><button class="btn green" data-pm="manage">🏗 Verwalten</button>
        <button class="btn" data-pm="trade" ${g.canActNow(p) ? '' : 'disabled'}>🤝 Handeln</button></div>` : ''}`);
    m.querySelector('.close-x').onclick = () => m.close();
    m.querySelectorAll('[data-pm]').forEach((b) => {
      b.onclick = () => { m.close(); if (b.dataset.pm === 'manage') this.openManage(p); else this.openTrade(p); };
    });
    m.onclick = (e) => { if (e.target === m) m.close(); };
  }

  // ---------- Entscheidungen ----------
  askBuy(p, f) {
    return new Promise((resolve) => {
      const m = this.modal(`<h2>${esc(p.name)}: Kaufen?</h2>${this.deedHTML(f.index)}
        <div class="btns"><button class="btn big green" data-b="1">Kaufen für ${f.price} €</button>
        <button class="btn big" data-b="0">🔨 Versteigern</button></div>
        <p style="text-align:center;color:#9fb0c2;font-size:13px;margin-bottom:0">Kontostand: ${p.money} €</p>`);
      const untrack = this.track(p, () => { m.close(); resolve(false); });
      m.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { untrack(); m.close(); resolve(b.dataset.b === '1'); }; });
    });
  }

  showCard(deck, card, p, opts = {}) {
    return new Promise((resolve) => {
      const color = deck === 'chance' ? '#2e7d32' : '#1565c0';
      const m = this.modal(`<div class="cardwrap"><div class="evcard" style="--c:${color}">
          <div class="face"><div class="t">${deck === 'chance' ? '🍀 GLÜCK' : '🏛️ STADTKASSE'}</div><div class="x">${esc(card.text)}</div></div>
          <div class="back">${deck === 'chance' ? '🍀' : '🏛️'}</div></div></div>
        <div class="btns"><button class="btn primary">OK</button></div>`);
      let done = false;
      let untrack = null;
      const fin = () => { if (done) return; done = true; if (untrack) untrack(); m.close(); resolve(); };
      m.querySelector('button').onclick = fin;
      untrack = this.track(p, fin);
      if (p.ai || (opts && opts.auto)) setTimeout(fin, Math.max(1800, this.game.aiDelay * 3.5));
    });
  }

  // ---------- Versteigerung ----------
  auctionStart(lot) {
    let body;
    if (lot && lot.kind) {
      const hotel = lot.kind === 'hotel';
      this.auctionLabel = 'Aufpreis';
      body = `<div class="scarce"><div class="big">${hotel ? '🏨' : '🏠'}</div>
        <b>Häusermangel!</b> Die Bank hat nur noch ${lot.avail} ${hotel ? (lot.avail === 1 ? 'Hotel' : 'Hotels') : (lot.avail === 1 ? 'Haus' : 'Häuser')}.<br>
        Versteigert wird das nächste ${hotel ? 'Hotel' : 'Haus'}. Geboten wird ein <b>Aufpreis</b> zum normalen Baupreis –
        der Gewinner baut sofort auf einer seiner Straßen.</div>`;
    } else {
      this.auctionLabel = 'Gebot';
      body = this.deedHTML(lot.index);
    }
    this.auctionEl = this.modal(`<div class="auction"><h2>🔨 Versteigerung</h2>${body}
      <div class="high">${this.auctionLabel}: 0 €</div><div class="who">Noch kein Gebot</div><div class="turn"></div><div class="btns"></div></div>`);
  }

  auctionUpdate(f, high, bidder, msg) {
    if (!this.auctionEl) return;
    this.auctionEl.querySelector('.high').textContent = `${this.auctionLabel || 'Gebot'}: ${high} €`;
    if (/bietet/.test(msg)) sound.bid();
    this.auctionEl.querySelector('.who').innerHTML = `${bidder ? `Höchstbietend: <b style="color:${bidder.color}">${esc(bidder.name)}</b> · ` : ''}${esc(msg)}`;
  }

  auctionBid(p, f, high, bidder = null, max = null) {
    const cap = max ?? p.money;
    return new Promise((resolve) => {
      const el = this.auctionEl;
      el.querySelector('.turn').innerHTML = `<span style="color:${p.color}">${esc(p.name)}</span> ist dran (${p.money} €${cap !== p.money ? `, max. ${cap} € Aufpreis` : ''})`;
      const steps = [10, 50, 100];
      const box = el.querySelector('.btns');
      box.innerHTML = steps.map((s) => `<button class="btn green" data-v="${high + s}" ${high + s > cap ? 'disabled' : ''}>${high + s} €</button>`).join('')
        + `<input type="number" min="${high + 1}" max="${cap}" value="${Math.min(cap, high + 20)}" />
           <button class="btn" data-c="1">Bieten</button><button class="btn primary" data-v="0">Aussteigen</button>`;
      let untrack = null;
      const done = (v) => { if (untrack) untrack(); box.innerHTML = ''; el.querySelector('.turn').textContent = ''; resolve(v); };
      untrack = this.track(p, () => done(0));
      box.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => done(+b.dataset.v); });
      box.querySelector('[data-c]').onclick = () => {
        const v = Math.floor(+box.querySelector('input').value);
        if (v > high && v <= cap) done(v); else this.toast(`Gebot muss zwischen ${high + 1} € und ${cap} € liegen.`);
      };
    });
  }

  // Gewinner einer Häuser-Versteigerung wählt, wo gebaut wird
  chooseBuild(p, options, type) {
    return new Promise((resolve) => {
      const g = this.game;
      const rows = options.map((i) => {
        const f = FIELDS[i];
        return `<button class="btn mrow-btn" data-i="${i}"><span class="sw" style="background:${fieldColor(f)}"></span>
          ${esc(f.name)} <small>${'🏠'.repeat(g.props[i].houses)} · ${GROUPS[f.group].house} €</small></button>`;
      }).join('');
      const m = this.modal(`<h2 style="color:${p.color}">${esc(p.name)}: Wo soll das ${type === 'hotel' ? 'Hotel' : 'Haus'} hin?</h2>
        <div class="choose-build">${rows}</div>`);
      const untrack = this.track(p, () => { m.close(); resolve(options[0]); });
      m.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { untrack(); m.close(); resolve(+b.dataset.i); }; });
    });
  }

  auctionEnd() {
    sound.gavel(3);
    if (this.auctionEl) { const el = this.auctionEl; this.auctionEl = null; setTimeout(() => el.close(), 900); }
  }

  // ---------- Verwalten ----------
  openManage(p, debt = null) {
    const g = this.game;
    return new Promise((res) => {
      const m = this.modal('<div class="manage"></div>');
      // Schulden: Bei abgelaufener Zugzeit schließt der Dialog und der Computer beschafft das Geld
      const untrack = debt ? this.track(p, () => { m.close(); res('paid'); }) : null;
      const resolve = (v) => { if (untrack) untrack(); res(v); };
      // Bauplan: Gebäude sammeln und am Ende nur einmal über die Gesamtsumme bezahlen
      let plan = [];
      const render = () => {
        const chk = g.planBuilds(p, plan);
        plan = chk.ok; // ungültig gewordene Schritte (z. B. nach Verkauf) fallen weg
        const canPlan = (idx) => !debt && g.canActNow(p) && g.planBuilds(p, [...plan, idx]).ok.length === plan.length + 1;
        const owned = FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === p.id);
        const rows = owned.map((f) => {
          const pr = g.props[f.index];
          const isStreet = f.type === 'street';
          const hc = isStreet ? GROUPS[f.group].house : 0;
          const add = plan.filter((i) => i === f.index).length;
          const after = pr.houses + add;
          const b = [];
          if (isStreet && !debt) b.push(`<button class="btn sm green" data-a="build" data-i="${f.index}" ${after < 5 && canPlan(f.index) ? '' : 'disabled'} title="${hc} €">+ ${after >= 4 ? 'Hotel' : 'Haus'}</button>`);
          if (isStreet && add) b.push(`<button class="btn sm" data-a="unplan" data-i="${f.index}" title="Aus dem Bauplan nehmen">↺</button>`);
          if (isStreet) b.push(`<button class="btn sm" data-a="sell" data-i="${f.index}" ${g.canSell(p, f.index) && !add ? '' : 'disabled'} title="+${hc / 2} €">− Verkaufen</button>`);
          if (pr.mortgaged) b.push(`<button class="btn sm gold" data-a="unm" data-i="${f.index}" ${g.canUnmortgage(p, f.index) && !debt && g.canActNow(p) ? '' : 'disabled'}>Ablösen ${g.unmortgageCost(f.index)} €</button>`);
          else b.push(`<button class="btn sm" data-a="mort" data-i="${f.index}" ${g.canMortgage(p, f.index) && !plan.length ? '' : 'disabled'}>Hypothek +${f.mortgage} €</button>`);
          const icons = (n) => (n === 5 ? '🏨' : '🏠'.repeat(n));
          const hs = add ? `${icons(pr.houses)}<span class="planned">${after === 5 ? ' → 🏨' : ' +' + '🏠'.repeat(add)}</span>` : icons(pr.houses);
          return `<div class="mrow${pr.mortgaged ? ' mortgaged' : ''}${add ? ' inplan' : ''}"><span class="sw" style="background:${fieldColor(f)}"></span>
            <span class="nm">${esc(f.name)}<small>${isStreet ? `Miete ${g.rentFor(f.index)} €` : ''}</small></span>
            <span class="hs">${hs}</span>${b.join('')}</div>`;
        }).join('') || '<p>Du besitzt noch keine Grundstücke.</p>';
        const debtBox = debt ? `<div class="debt">Du musst ${debt.amount} € zahlen${debt.creditor ? ` an ${esc(debt.creditor.name)}` : ''}.<br>
          Bargeld: ${p.money} € · Maximal erzielbar: ${g.liquidValue(p)} €</div>` : '';
        const btns = debt
          ? `<button class="btn big green" data-a="paydebt" ${p.money >= debt.amount ? '' : 'disabled'}>💶 Bezahlen</button>
             <button class="btn big primary" data-a="bankrupt">💥 Bankrott erklären</button>`
          : plan.length
            ? `<button class="btn big green" data-a="buildplan">💳 ${plan.length} ${plan.length === 1 ? 'Gebäude' : 'Gebäude'} bauen – ${chk.total} € bezahlen</button>
               <button class="btn big" data-a="clearplan">✖ Plan verwerfen</button>`
            : '<button class="btn big" data-a="close">Schließen</button>';
        const planInfo = plan.length ? ` · Bauplan: <b style="color:#7be08a">−${chk.total} €</b> → danach ${p.money - chk.total} €` : '';
        m.querySelector('.manage').innerHTML = `<h2 style="color:${p.color}">🏗 ${esc(p.name)} – Besitz verwalten</h2>${debtBox}
          <p style="color:#9fb0c2;font-size:13px;margin-top:0">Bargeld: <b style="color:#fff">${p.money} €</b>${planInfo}. Häuser nur auf kompletten Farbgruppen ohne Hypothek, gleichmäßig bauen – erst alle Gebäude auswählen, dann einmal bezahlen. Verkauf zum halben Preis.</p>
          ${!debt && g.rules.ownTurnOnly && g.current !== p.id ? '<p class="offhint" style="margin-top:0">⏸️ Hausregel: Bauen und Ablösen erst im eigenen Zug – Verkaufen und Beleihen geht immer.</p>' : ''}
          ${rows}<div class="btns">${btns}</div>`;
        m.querySelectorAll('[data-a]').forEach((b) => {
          b.onclick = async () => {
            const i = +b.dataset.i;
            switch (b.dataset.a) {
              case 'build':
                if (g.planBuilds(p, [...plan, i]).ok.length === plan.length + 1) { plan.push(i); sound.bid(); }
                break;
              case 'unplan': {
                const k = plan.lastIndexOf(i);
                if (k >= 0) plan.splice(k, 1);
                break;
              }
              case 'clearplan': plan = []; break;
              case 'buildplan': {
                if (!plan.length || !g.canActNow(p)) break;
                const list = plan; plan = [];
                // Bezahlen (bzw. Versteigerung bei Häusermangel) läuft über das Spiel – eine Karte für die Gesamtsumme
                m.style.display = 'none';
                await this.doAction('buildBatch', p, list);
                m.style.display = '';
                break;
              }
              case 'sell': await this.doAction('sell', p, i); break;
              case 'mort': await this.doAction('mortgage', p, i); break;
              case 'unm':
                if (!g.canUnmortgage(p, i) || !g.canActNow(p)) break;
                m.style.display = 'none';
                await this.swipeCard(p, g.unmortgageCost(i), null, `Hypothek ablösen: ${FIELDS[i].name}`);
                m.style.display = '';
                await this.doAction('unmortgage', p, i);
                break;
              case 'close': m.close(); resolve('closed'); return;
              case 'paydebt': m.close(); resolve('paid'); return;
              case 'bankrupt':
                if (!confirm(`${p.name}: Wirklich Bankrott erklären?`)) return;
                m.close(); resolve('bankrupt'); return;
              default: break;
            }
            render();
          };
        });
      };
      render();
    });
  }

  raiseFunds(p, amount, creditor) {
    this.toast(`${p.name} muss Geld beschaffen!`);
    return this.openManage(p, { amount, creditor });
  }

  // ---------- Handel ----------
  // init (optional, z. B. Gegenangebot): { partner, give, get, giveMoney, getMoney }
  openTrade(p, init = null) {
    const g = this.game;
    const others = g.activePlayers().filter((o) => o.id !== p.id);
    if (!others.length) return;
    const m = this.modal('<div class="trade"></div>');
    let partner = (init && others.find((o) => o.id === init.partner)) || others[0];
    const render = () => {
      const pre = init && init.partner === partner.id ? init : null;
      const list = (pl, side) => FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === pl.id).map((f) => {
        const ok = g.tradeable(pl, f.index);
        const chk = ok && pre && (side === 'give' ? pre.give : pre.get).includes(f.index);
        return `<label class="it" style="${ok ? '' : 'opacity:.4'}"><input type="checkbox" data-s="${side}" value="${f.index}" ${ok ? '' : 'disabled'} ${chk ? 'checked' : ''}/>
          <span class="sw" style="background:${fieldColor(f)}"></span>${esc(f.name)}${g.props[f.index].mortgaged ? ' (Hyp.)' : ''}</label>`;
      }).join('') || '<i style="color:#9fb0c2">Keine Grundstücke</i>';
      m.querySelector('.trade').innerHTML = `<h2>🤝 Handel vorschlagen</h2>
        <div style="margin-bottom:10px">Handelspartner: <select id="tp">${others.map((o) => `<option value="${o.id}" ${o === partner ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>
        <div class="cols">
          <div class="col"><h3 style="color:${p.color}">Du gibst (${esc(p.name)})</h3>${list(p, 'give')}
            <div class="money">Geld: <input type="number" id="gm" min="0" max="${p.money}" value="${pre ? Math.min(pre.giveMoney || 0, p.money) : 0}"/> € (max ${p.money})</div>
            ${p.jailCards.length ? `<div class="money">Freikarten: <input type="number" id="gc" min="0" max="${p.jailCards.length}" value="0"/></div>` : ''}</div>
          <div class="col"><h3 style="color:${partner.color}">Du bekommst (${esc(partner.name)})</h3>${list(partner, 'get')}
            <div class="money">Geld: <input type="number" id="pm" min="0" max="${partner.money}" value="${pre ? Math.min(pre.getMoney || 0, partner.money) : 0}"/> € (max ${partner.money})</div>
            ${partner.jailCards.length ? `<div class="money">Freikarten: <input type="number" id="pc" min="0" max="${partner.jailCards.length}" value="0"/></div>` : ''}</div>
        </div>
        <p style="font-size:12px;color:#9fb0c2">Grundstücke mit Gebäuden in ihrer Farbgruppe können nicht gehandelt werden. Wer ein Grundstück mit Hypothek übernimmt, zahlt sofort 10 % Zinsen.</p>
        <div class="btns"><button class="btn big green" id="tsend">Angebot machen</button><button class="btn big" id="tclose">Abbrechen</button></div>`;
      m.querySelector('#tp').onchange = (e) => { partner = g.players[+e.target.value]; render(); };
      m.querySelector('#tclose').onclick = () => m.close();
      m.querySelector('#tsend').onclick = async () => {
        const val = (id) => Math.max(0, Math.floor(+(m.querySelector(id)?.value || 0)));
        const o = {
          from: p.id, to: partner.id,
          give: [...m.querySelectorAll('[data-s=give]:checked')].map((c) => +c.value),
          get: [...m.querySelectorAll('[data-s=get]:checked')].map((c) => +c.value),
          giveMoney: val('#gm'), getMoney: val('#pm'), giveCards: val('#gc'), getCards: val('#pc'),
        };
        if (!g.validTrade(o)) { this.toast('Ungültiges Angebot.'); return; }
        m.close();
        const ok = await this.doAction('trade', o);
        this.toast(ok ? `${partner.name} nimmt an! 🤝` : `${partner.name} lehnt ab.`);
      };
    };
    render();
  }

  tradeSummary(o) {
    const g = this.game;
    const side = (props, money, cards) => {
      const parts = props.map((i) => `<span style="color:${fieldColor(FIELDS[i])}">■</span> ${esc(FIELDS[i].name)}`);
      if (money) parts.push(`💶 ${money} €`);
      if (cards) parts.push(`🎫 ${cards} Freikarte(n)`);
      return parts.length ? parts.join('<br>') : '<i>nichts</i>';
    };
    const a = g.players[o.from];
    const b = g.players[o.to];
    return `<div class="cols"><div class="col"><h3 style="color:${a.color}">${esc(a.name)} gibt</h3>${side(o.give, o.giveMoney, o.giveCards)}</div>
      <div class="col"><h3 style="color:${b.color}">${esc(b.name)} gibt</h3>${side(o.get, o.getMoney, o.getCards)}</div></div>`;
  }

  askTrade(o) {
    const g = this.game;
    return new Promise((resolve) => {
      const b = g.players[o.to];
      const a = g.players[o.from];
      const m = this.modal(`<div class="trade"><h2>🤝 Handelsangebot an <span style="color:${b.color}">${esc(b.name)}</span></h2>
        ${o.note ? `<p class="trade-note">💬 ${esc(o.note)}</p>` : ''}
        ${this.tradeSummary(o)}<div class="btns"><button class="btn big green" data-r="1">Annehmen</button><button class="btn big primary" data-r="0">Ablehnen</button>
        <button class="btn big" data-r="c" title="Ablehnen und selbst ein Angebot an ${esc(a.name)} machen">↩ Gegenangebot</button></div></div>`);
      const untrack = this.track(b, () => { m.close(); resolve(false); });
      m.querySelectorAll('[data-r]').forEach((x) => {
        x.onclick = () => {
          untrack(); m.close();
          if (x.dataset.r === 'c') {
            resolve(false);
            // Gegenangebot: Seiten getauscht vorausgefüllt, sobald Handeln wieder möglich ist
            const init = { partner: a.id, give: o.get, get: o.give, giveMoney: o.getMoney, getMoney: o.giveMoney };
            const open = (n = 0) => {
              if (g.over || b.bankrupt || a.bankrupt) return;
              if (g.rules.ownTurnOnly && g.current !== b.id) { this.toast('⏸️ Gegenangebote erst in deinem eigenen Zug (Hausregel).'); return; }
              if (g.canActNow(b) || n > 40) this.openTrade(b, init); else setTimeout(() => open(n + 1), 250);
            };
            setTimeout(() => open(), 300);
            return;
          }
          resolve(x.dataset.r === '1');
        };
      });
    });
  }

  // ---------- Ende / Regeln ----------
  gameOver(winner, stats = null) {
    sound.win();
    this.pending = null;
    $('#actions').innerHTML = '';
    const g = this.game;
    const why = stats && stats.reason === 'time' ? 'Die Zeit ist abgelaufen – ' : '';
    const m = this.modal(`<div class="winner"><div class="crown">👑</div><h2>${winner ? `${esc(winner.name)} gewinnt!` : 'Spiel beendet'}</h2>
      <p>${winner ? `${why}Mit einem Vermögen von ${stats ? stats.players[winner.id].worth : g.netWorth(winner)} € ist ${esc(winner.name)} der neue Stadtbaron.` : ''}</p>
      ${stats ? this.statsHTML(stats, winner) : ''}
      <div class="btns"><button class="btn big primary" id="go-new">Neues Spiel</button></div></div>`, { cls: 'gameover' });
    m.querySelector('#go-new').onclick = () => { location.href = location.pathname; };
  }

  // ---------- Statistik ----------
  statsHTML(s, winner) {
    const g = this.game;
    const order = g.players.map((p) => p.id).sort((a, b) => s.players[b].worth - s.players[a].worth
      || (s.players[a].bankrupt - s.players[b].bankrupt));
    const rows = order.map((id, rank) => {
      const p = g.players[id]; const st = s.players[id];
      return `<tr class="${winner && winner.id === id ? 'win' : ''}"><td>${rank + 1}.</td>
        <td><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${st.bankrupt ? ' 💥' : ''}</td>
        <td>${st.worth} €</td><td>${st.rentIn} €</td><td>${st.rentOut} €</td>
        <td>${st.bought}</td><td>${st.built}</td><td>${st.jailed}</td><td>${st.doubles}</td></tr>`;
    }).join('');
    // Rekorde
    const best = (key, label, unit = ' €') => {
      const id = order.slice().sort((a, b) => s.players[b][key] - s.players[a][key])[0];
      const v = s.players[id][key];
      return v > 0 ? `<div class="rec"><small>${label}</small><b style="color:${g.players[id].color}">${esc(g.players[id].name)}</b> ${v}${unit}</div>` : '';
    };
    const records = [
      best('rentIn', '💰 Miet-König'), best('built', '🏗 Baumeister', ' Gebäude'), best('jailed', '🔒 Stammgast im Gefängnis', '×'),
      best('doubles', '🎲 Pasch-Glück', ' Pasche'), best('maxMoney', '🏦 Höchster Kontostand'), best('potWins', '🌳 Stadtpark-Gewinne'),
    ].join('');
    // Meistbesuchte Felder
    const top = s.landings.map((n, i) => ({ n, i })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 5);
    const maxN = top.length ? top[0].n : 1;
    const hot = top.map((x) => `<div class="hot"><span class="hn">${esc(FIELDS[x.i].name)}</span>
      <span class="hb"><i style="width:${Math.round((x.n / maxN) * 100)}%;background:${fieldColor(FIELDS[x.i])}"></i></span><span class="hc">${x.n}×</span></div>`).join('');
    return `<div class="stats">
      <div class="st-meta">⏱ ${s.minutes} Min. · 🔁 ${s.turns} Züge</div>
      <div class="st-table"><table><thead><tr><th></th><th>Spieler</th><th>Vermögen</th><th>Miete ein</th><th>Miete aus</th><th>🏠 Käufe</th><th>🏗 Bauten</th><th>🔒</th><th>🎲 Pasch</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <h3>📈 Vermögensverlauf</h3>${this.worthChart(s.worth)}
      <div class="st-cols"><div><h3>🏆 Rekorde</h3><div class="recs">${records || '<i>–</i>'}</div></div>
        <div><h3>📍 Meistbesuchte Felder</h3>${hot || '<i>–</i>'}</div></div>
    </div>`;
  }

  worthChart(series) {
    const g = this.game;
    if (!series || series.length < 2) return '<p style="color:#9fb0c2">Zu kurz für ein Diagramm.</p>';
    const Wd = 560; const H = 200; const pad = { l: 46, r: 10, t: 10, b: 22 };
    const max = Math.max(1, ...series.flat());
    const n = series.length;
    const x = (i) => pad.l + (i / (n - 1)) * (Wd - pad.l - pad.r);
    const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
    const step = Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : 1);
    let grid = '';
    for (let v = 0; v <= max; v += step) {
      grid += `<line x1="${pad.l}" x2="${Wd - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,.08)"/>
        <text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#9fb0c2">${v >= 1000 ? `${v / 1000}k` : v}</text>`;
    }
    const lines = g.players.map((p, k) => {
      const pts = series.map((r, i) => `${x(i).toFixed(1)},${y(r[k] || 0).toFixed(1)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${p.color}" stroke-width="2.2" stroke-linejoin="round"/>`;
    }).join('');
    const legend = g.players.map((p) => `<span><i style="background:${p.color}"></i>${esc(p.name)}</span>`).join('');
    return `<svg class="chart" viewBox="0 0 ${Wd} ${H}" preserveAspectRatio="none">${grid}
      <text x="${Wd - pad.r}" y="${H - 6}" text-anchor="end" font-size="10" fill="#9fb0c2">Züge →</text>${lines}</svg>
      <div class="legend">${legend}</div>`;
  }

  showRules() {
    const house = rulesSummary(this.game.rules);
    const houseHTML = house.length
      ? `<h3>Hausregeln in diesem Spiel</h3>${RULE_TOGGLES.filter((t) => this.game.rules[t.key]).map((t) => `<b>${t.label}</b>: ${t.desc}`).join('<br>')}
         ${this.game.rules.startMoney !== 1500 ? `<br><b>💶 Startgeld:</b> ${this.game.rules.startMoney} €` : ''}
         ${this.game.rules.timeLimit ? `<br><b>⏱ Zeitlimit:</b> ${this.game.rules.timeLimit} Minuten – danach gewinnt das größte Vermögen.` : ''}
         ${this.game.rules.turnTime ? `<br><b>⏳ Zugzeit:</b> ${this.game.rules.turnTime} Sekunden – danach spielt der Computer den Zug zu Ende.` : ''}
         ${house.filter((x) => x.startsWith('🤖')).map((x) => `<br><b>${esc(x)}</b>`).join('')}`
      : '';
    const m = this.modal(`<div class="rules"><button class="close-x">✕</button><h2>📖 Spielregeln</h2>${houseHTML}
      <h3>Ziel</h3>Kaufe Grundstücke, baue Häuser und Hotels und treibe deine Mitspieler in den Bankrott. Wer als Letzter übrig bleibt, gewinnt.
      <h3>Zug</h3>Würfle mit zwei Würfeln und ziehe vorwärts. Bei einem Pasch darfst du nochmal würfeln – beim dritten Pasch in Folge geht es direkt ins Gefängnis. Über START gibt es 200 €.
      <h3>Grundstücke</h3>Landest du auf einem freien Grundstück, kannst du es kaufen. Tust du es nicht, wird es versteigert – alle dürfen mitbieten. Auf fremden Grundstücken zahlst du Miete. Besitzt jemand eine ganze Farbgruppe, verdoppelt sich die Miete unbebauter Straßen.
      <h3>Bahnhöfe & Werke</h3>Bahnhöfe: 25/50/100/200 € je nach Anzahl. Werke: 4× Augenzahl, mit beiden Werken 10×.
      <h3>Bauen</h3>Mit einer kompletten Farbgruppe (ohne Hypothek) darfst du Häuser bauen – gleichmäßig verteilt. Nach 4 Häusern folgt ein Hotel. Die Bank hat nur 32 Häuser und 12 Hotels. Wollen mehr Spieler bauen, als Gebäude übrig sind, wird das nächste Gebäude versteigert (Aufpreis zum Baupreis). Bauen geht auch während fremder Züge – nur nicht, während eine Figur zieht. Gebäude werden zum halben Preis an die Bank zurückverkauft.
      <h3>Hypotheken</h3>Unbebaute Grundstücke kannst du für den halben Kaufpreis beleihen. Darauf gibt es keine Miete. Ablösen kostet den Hypothekenwert plus 10 %.
      <h3>Gefängnis</h3>Raus kommst du mit einem Pasch (max. 3 Versuche), 50 € Kaution oder einer Freikarte. Nach dem dritten Fehlversuch musst du 50 € zahlen und ziehst die gewürfelte Augenzahl. Im Gefängnis kassierst du weiterhin Miete.
      <h3>Bankrott</h3>Kannst du eine Schuld nicht begleichen, obwohl du alles verkauft und beliehen hast, bist du bankrott. Dein Besitz geht an den Gläubiger – oder wird bei Schulden an die Bank versteigert.
      <h3>Handel</h3>Du kannst jederzeit – auch während fremder Züge – Grundstücke, Geld und Freikarten mit anderen tauschen (außer während eine Figur zieht oder eine Versteigerung läuft). Am selben Gerät: eigene Spielerkarte links anklicken.</div>`);
    m.querySelector('.close-x').onclick = () => m.close();
    m.onclick = (e) => { if (e.target === m) m.close(); };
  }
}
