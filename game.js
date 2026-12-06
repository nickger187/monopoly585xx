import {
  FIELDS, GROUPS, BUYABLE, groupMembers, CHANCE_CARDS, CHEST_CARDS,
  START_MONEY, GO_SALARY, JAIL_FINE, JAIL_INDEX, BANK_HOUSES, BANK_HOTELS,
  PLAYER_COLORS, PLAYER_TOKENS, DEFAULT_RULES, FIGURES,
} from './data.js';
import * as AI from './ai.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class Game {
  constructor(config, view, ui) {
    this.view = view;
    this.ui = ui;
    this.aiDelay = config.aiDelay ?? 600;
    this.rules = { ...DEFAULT_RULES, ...(config.rules || {}) };
    const startMoney = this.rules.startMoney || START_MONEY;
    this.players = config.players.map((p, i) => ({
      id: i,
      name: p.name,
      ai: !!p.ai,
      color: PLAYER_COLORS[i],
      token: PLAYER_TOKENS[i],
      fig: p.fig || FIGURES[i % FIGURES.length].id, // Spielfigur
      seat: p.seat ?? i,
      money: startMoney,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      jailCards: [], // 'chance' | 'chest'
      bankrupt: false,
    }));
    this.props = FIELDS.map((f) => (BUYABLE(f) ? { owner: null, houses: 0, mortgaged: false } : null));
    this.bank = { houses: BANK_HOUSES, hotels: BANK_HOTELS };
    this.decks = {
      chance: shuffle(CHANCE_CARDS.map((_, i) => i)),
      chest: shuffle(CHEST_CARDS.map((_, i) => i)),
    };
    this.current = 0;
    this.phase = 'idle'; // 'pre' | 'moving' | 'post' | 'idle'
    this.lastRoll = [0, 0];
    this.over = false;
    this.history = [];
    this.resumed = false;
    this.pot = 0;          // Stadtpark-Kasse (Hausregel)
    this.playedMs = 0;     // bisherige Spielzeit (für das Zeitlimit)
    this.stats = {
      players: this.players.map(() => ({ rentIn: 0, rentOut: 0, bought: 0, built: 0, jailed: 0, doubles: 0, potWins: 0, maxMoney: startMoney })),
      landings: Array(40).fill(0),
      worth: [],           // Vermögensverlauf: je Zug ein Eintrag pro Spieler
    };
  }

  // ---------- Schnellstart (Hausregel) ----------
  // Verteilt alle Grundstücke möglichst gerecht: gleich viele Karten (±1), ähnlicher Gesamtwert,
  // keine kompletten Farbgruppen. Den Rest-Unterschied im Wert gleicht die Bank mit Bargeld aus.
  // Nur beim Gastgeber bzw. lokal aufrufen (Zufall!) – Mitspieler bekommen den Stand per Snapshot.
  dealProperties() {
    const n = this.players.length;
    const ids = FIELDS.map((f, i) => (BUYABLE(f) ? i : -1)).filter((i) => i >= 0);
    const groupsOf = Object.keys(GROUPS);
    // Anteil (Hausregel): bei 100 % alle (±1 pro Spieler), sonst genau gleich viele pro Spieler
    const pct = Math.min(100, Math.max(1, this.rules.quickDealPct || 100));
    const total = pct >= 100 ? ids.length : Math.min(ids.length, Math.max(1, Math.round((ids.length * pct) / 100 / n)) * n);
    let best = null;
    for (let t = 0; t < 400; t++) {
      const order = shuffle(ids.slice()).slice(0, total);
      const start = Math.floor(Math.random() * n); // wer die Extra-Karten bekommt, ist zufällig
      const owner = {};
      order.forEach((idx, k) => { owner[idx] = (start + k) % n; });
      const value = Array(n).fill(0);
      order.forEach((idx) => { value[owner[idx]] += FIELDS[idx].price; });
      let full = 0;
      groupsOf.forEach((g) => {
        const m = groupMembers(g);
        if (owner[m[0]] !== undefined && m.every((i) => owner[i] === owner[m[0]])) full++;
      });
      const score = (Math.max(...value) - Math.min(...value)) + full * 1000;
      if (!best || score < best.score) best = { score, owner, value };
      if (score <= 20) break;
    }
    ids.forEach((idx) => { if (best.owner[idx] !== undefined) this.props[idx].owner = best.owner[idx]; });
    this.dealtPct = pct;
    const top = Math.max(...best.value);
    this.dealt = this.players.map((p, i) => {
      const comp = Math.round((top - best.value[i]) / 10) * 10;
      p.money += comp;
      return { count: ids.filter((idx) => best.owner[idx] === i).length, value: best.value[i], comp };
    });
    return this.dealt;
  }

  elapsedMs() { return this.t0 ? Date.now() - this.t0 : this.playedMs; }

  timeLeftMs() {
    if (!this.rules.timeLimit) return null;
    return Math.max(0, this.rules.timeLimit * 60000 - this.elapsedMs());
  }

  sampleWorth() {
    this.stats.worth.push(this.players.map((p) => (p.bankrupt ? 0 : this.netWorth(p))));
    if (this.stats.worth.length > 600) this.stats.worth = this.stats.worth.filter((_, i) => i % 2 === 0);
    this.players.forEach((p, i) => { this.stats.players[i].maxMoney = Math.max(this.stats.players[i].maxMoney, p.money); });
  }

  // ---------- Zugzeit (Hausregel) ----------
  // Wartet auf eine Entscheidung eines menschlichen Spielers. Mit Zugzeit gilt für den Spieler am Zug
  // eine gemeinsame Frist pro Wurf (turnDeadline); Fragen an andere Spieler (Handel, Gebote …)
  // bekommen jeweils eine eigene Frist. Läuft sie ab, wird der Dialog geschlossen und def() entscheidet.
  async decide(p, name, args, def) {
    const limit = (this.rules.turnTime || 0) * 1000;
    if (!limit || p.ai || this.over) return this.ui[name](...args);
    // Wer seine Zugzeit schon überzogen hat, bekommt im restlichen Zug keine neue Frist (z. B. für die Versteigerung)
    if (p.id === this.current && this.turnDeadline && Date.now() >= this.turnDeadline) return def();
    const own = p.id === this.current && this.phase !== 'idle' && name !== 'askTrade' && name !== 'auctionBid';
    let at;
    if (own) {
      if (!this.turnDeadline) this.turnDeadline = Date.now() + limit;
      at = this.turnDeadline;
    } else at = Date.now() + limit;
    const left = at - Date.now();
    if (left <= 0) return def(); // Zeit schon um: sofort automatisch weiter
    const prev = this.deadline;
    this.deadline = { pid: p.id, at };
    this.ui.refresh();
    const TIMEOUT = {};
    let to;
    const res = await Promise.race([
      Promise.resolve(this.ui[name](...args)),
      new Promise((r) => { to = setTimeout(() => r(TIMEOUT), left); }),
    ]);
    clearTimeout(to);
    if (this.deadline && this.deadline.pid === p.id && this.deadline.at === at) this.deadline = prev && prev.at > Date.now() ? prev : null;
    if (res !== TIMEOUT) { this.ui.refresh(); return res; }
    if (this.ui.abortAsk) this.ui.abortAsk(p);
    if (!this.timeoutNoted || this.timeoutNoted !== at) {
      this.timeoutNoted = at;
      this.log(`⏳ ${p.name}: Zeit abgelaufen – ${own ? 'der Zug wird automatisch zu Ende gespielt' : 'automatische Antwort'}.`);
    }
    const v = await def();
    this.ui.refresh();
    return v;
  }

  // Restzeit für die Anzeige: { pid, left } oder null
  deadlineInfo() {
    const d = this.deadline || (this.turnDeadline && !this.cur.ai ? { pid: this.current, at: this.turnDeadline } : null);
    if (!d || this.over) return null;
    return { pid: d.pid, left: Math.max(0, d.at - Date.now()) };
  }

  get cur() { return this.players[this.current]; }
  activePlayers() { return this.players.filter((p) => !p.bankrupt); }
  log(msg) {
    this.history.push(msg);
    if (this.history.length > 80) this.history.shift();
    this.ui.log(msg);
  }
  wait(p, ms) { return sleep(p && p.ai ? this.aiDelay * (ms / 600) : ms); }

  // ---------- Hauptschleife ----------
  async start() {
    this.t0 = Date.now() - this.playedMs;
    if (this.resumed) {
      this.log(`💾 Spiel fortgesetzt – ${this.cur.name} ist am Zug.`);
    } else {
      this.current = Math.floor(Math.random() * this.players.length);
      this.log(`🎲 ${this.cur.name} beginnt.`);
      if (this.rules.timeLimit) this.log(`⏱ Zeitlimit: ${this.rules.timeLimit} Minuten – danach gewinnt das größte Vermögen.`);
      if (this.dealt) {
        this.log(this.dealtPct >= 100
          ? '⚡ Schnellstart: Alle Grundstücke wurden verteilt – jetzt tauschen, Farbgruppen sammeln und bauen!'
          : `⚡ Schnellstart: ${this.dealtPct} % der Grundstücke wurden verteilt – der Rest kann normal gekauft werden.`);
        this.dealt.forEach((d, i) => this.log(`🃏 ${this.players[i].name}: ${d.count} Grundstücke (Wert ${d.value} €)${d.comp ? ` + ${d.comp} € Ausgleich` : ''}`));
      }
    }
    while (!this.over) {
      const p = this.cur;
      if (!p.bankrupt) {
        this.sampleWorth();
        // Zeitlimit abgelaufen? Dann endet das Spiel vor dem nächsten Zug.
        if (this.rules.timeLimit && this.timeLeftMs() <= 0) { this.endByTime(); break; }
        // Autospeichern zu Beginn jedes Zuges (konsistenter Zustand)
        if (this.onTurnStart) this.onTurnStart();
        await this.playTurn(p);
      }
      if (this.checkGameOver()) break;
      do { this.current = (this.current + 1) % this.players.length; } while (this.cur.bankrupt);
    }
  }

  checkGameOver() {
    const alive = this.activePlayers();
    if (alive.length <= 1 && !this.over) {
      this.finish(alive[0], 'bankrupt');
      return true;
    }
    return this.over;
  }

  endByTime() {
    const alive = this.activePlayers().sort((a, b) => this.netWorth(b) - this.netWorth(a));
    this.log(`⏱ Die Zeit ist um! ${alive[0].name} hat mit ${this.netWorth(alive[0])} € das größte Vermögen.`);
    this.finish(alive[0], 'time');
  }

  finish(winner, reason) {
    if (this.over) return;
    this.over = true;
    this.sampleWorth();
    this.playedMs = this.elapsedMs();
    if (this.onGameOver) this.onGameOver();
    this.ui.gameOver(winner, this.statsReport(reason));
  }

  // Auswertung fürs Spielende (reine Daten, damit sie auch online verschickt werden kann)
  statsReport(reason) {
    return {
      reason,
      minutes: Math.round(this.elapsedMs() / 60000),
      turns: this.stats.worth.length,
      players: this.players.map((p, i) => ({ ...this.stats.players[i], worth: p.bankrupt ? 0 : this.netWorth(p), bankrupt: p.bankrupt })),
      landings: this.stats.landings.slice(),
      worth: this.stats.worth.map((r) => r.slice()),
    };
  }

  async playTurn(p) {
    this.ui.setCurrent(p);
    this.view.focusPlayer(p.id);
    let doubles = 0;
    let rollAgain = true;
    while (rollAgain && !p.bankrupt && !this.over) {
      rollAgain = false;
      this.turnDeadline = null; // jeder Wurf (auch nach Pasch) bekommt die volle Zugzeit
      this.phase = 'pre';
      this.ui.refresh();

      if (p.inJail) {
        const res = await this.jailTurn(p);
        if (res === 'stay' || p.bankrupt) break;
        if (res === 'moved') break; // nach Pasch aus dem Gefängnis kein weiterer Wurf
        // res === 'free' -> normal würfeln
      }

      if (p.ai) {
        await AI.preRoll(this, p);
        await this.wait(p, 500);
      } else {
        const a = await this.decide(p, 'waitAction', [p, 'roll'], () => 'roll');
        if (a !== 'roll') continue;
      }
      if (p.bankrupt) break;

      const [d1, d2] = await this.rollDice();
      const isDouble = d1 === d2;
      this.log(`${p.name} würfelt ${d1} + ${d2} = ${d1 + d2}${isDouble ? ' (Pasch!)' : ''}`);
      if (isDouble) {
        doubles++;
        this.stats.players[p.id].doubles++;
        if (doubles === 3) {
          this.log(`🚔 Dritter Pasch in Folge – ${p.name} muss ins Gefängnis!`);
          await this.sendToJail(p);
          break;
        }
      }
      this.phase = 'moving';
      await this.moveBy(p, d1 + d2);
      await this.land(p, d1 + d2);
      if (p.inJail || p.bankrupt) break;
      if (isDouble) {
        rollAgain = true;
        this.ui.toast(`${p.name} darf nochmal würfeln!`);
      }
    }
    if (p.bankrupt || this.over) return;
    this.phase = 'post';
    this.ui.refresh();
    if (p.ai) {
      await AI.postTurn(this, p);
      await this.wait(p, 400);
    } else {
      await this.decide(p, 'waitAction', [p, 'end'], () => 'end');
    }
    this.phase = 'idle';
    this.turnDeadline = null;
    this.deadline = null;
  }

  async jailTurn(p) {
    let choice;
    if (p.ai) {
      await this.wait(p, 500);
      choice = AI.jailChoice(this, p);
    } else {
      choice = await this.decide(p, 'waitAction', [p, 'jail'], () => 'roll');
    }
    if (choice === 'card' && p.jailCards.length) {
      const deck = p.jailCards.shift();
      this.decks[deck].push(this.jailCardIndex(deck));
      this.log(`🔓 ${p.name} benutzt eine Freikarte.`);
      await this.releaseFromJail(p);
      return 'free';
    }
    if (choice === 'pay') {
      const ok = await this.pay(p, JAIL_FINE, null, 'Kaution', true);
      if (!ok) return 'stay';
      this.log(`🔓 ${p.name} zahlt ${JAIL_FINE} € Kaution.`);
      await this.releaseFromJail(p);
      return 'free';
    }
    // Würfeln für einen Pasch
    const [d1, d2] = await this.rollDice();
    p.jailTurns++;
    this.log(`${p.name} würfelt im Gefängnis ${d1} + ${d2}.`);
    if (d1 === d2) {
      this.stats.players[p.id].doubles++;
      this.log(`🔓 Pasch! ${p.name} ist frei.`);
      await this.releaseFromJail(p);
    } else if (p.jailTurns >= 3) {
      this.log(`${p.name} hat dreimal keinen Pasch – muss ${JAIL_FINE} € zahlen.`);
      const ok = await this.pay(p, JAIL_FINE, null, 'Kaution', true);
      if (!ok) return 'stay';
      await this.releaseFromJail(p);
    } else {
      this.ui.toast('Kein Pasch – du bleibst im Gefängnis.');
      return 'stay';
    }
    this.phase = 'moving';
    await this.moveBy(p, d1 + d2);
    await this.land(p, d1 + d2);
    return 'moved';
  }

  jailCardIndex(deck) {
    const cards = deck === 'chance' ? CHANCE_CARDS : CHEST_CARDS;
    return cards.findIndex((c) => c.a.type === 'jailfree');
  }

  async releaseFromJail(p) {
    p.inJail = false;
    p.jailTurns = 0;
    await this.view.jumpToken(p.id, JAIL_INDEX, false);
    this.ui.refresh();
  }

  async sendToJail(p) {
    this.stats.players[p.id].jailed++;
    p.inJail = true;
    p.jailTurns = 0;
    p.pos = JAIL_INDEX;
    await this.view.jumpToken(p.id, JAIL_INDEX, true);
    this.ui.refresh();
  }

  async rollDice() {
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    this.lastRoll = [d1, d2];
    await this.view.rollDice(d1, d2);
    return [d1, d2];
  }

  // ---------- Bewegung ----------
  async moveBy(p, steps) {
    const from = p.pos;
    const to = (from + steps) % 40;
    await this.view.moveToken(p.id, from, steps);
    p.pos = to;
    if (from + steps >= 40) await this.passGo(p, to === 0);
    this.ui.refresh();
  }

  async moveForwardTo(p, to) {
    const steps = (to - p.pos + 40) % 40;
    if (steps === 0) return;
    await this.moveBy(p, steps);
  }

  async moveBack(p, n) {
    const from = p.pos;
    await this.view.moveToken(p.id, from, -n);
    p.pos = (from - n + 40) % 40;
    this.ui.refresh();
  }

  async passGo(p, exact = false) {
    const amount = exact && this.rules.doubleGo ? GO_SALARY * 2 : GO_SALARY;
    p.money += amount;
    this.log(exact && this.rules.doubleGo
      ? `💰💰 ${p.name} landet genau auf START und erhält doppeltes Gehalt: ${amount} €!`
      : `💰 ${p.name} kommt über START und erhält ${amount} €.`);
    this.ui.moneyFx(p, amount);
  }

  // ---------- Felder ----------
  async land(p, roll, opts = {}) {
    const f = FIELDS[p.pos];
    this.stats.landings[p.pos]++;
    this.ui.refresh();
    if (BUYABLE(f)) return this.landProperty(p, f, roll, opts);
    switch (f.type) {
      case 'tax':
        this.log(`🧾 ${p.name} zahlt ${f.amount} € ${f.name}.`);
        await this.pay(p, f.amount, null, f.name, true);
        break;
      case 'chance':
      case 'chest':
        await this.drawCard(p, f.type, roll);
        break;
      case 'gotojail':
        this.log(`🚔 ${p.name} muss ins Gefängnis!`);
        await this.sendToJail(p);
        break;
      case 'parking':
        if (this.rules.parkingPot && this.pot > 0) {
          const win = this.pot;
          this.pot = 0;
          p.money += win;
          this.stats.players[p.id].potWins += win;
          this.log(`🌳💰 ${p.name} landet im Stadtpark und räumt die Kasse ab: ${win} €!`);
          this.ui.moneyFx(p, win);
          this.ui.toast(`🌳 ${p.name} gewinnt die Stadtpark-Kasse: ${win} €`);
        } else {
          this.log(`🌳 ${p.name} macht Pause im Stadtpark.`);
        }
        break;
      case 'jail':
        this.log(`👋 ${p.name} ist nur zu Besuch im Gefängnis.`);
        break;
      default:
        break;
    }
  }

  async landProperty(p, f, roll, opts) {
    const pr = this.props[f.index];
    if (pr.owner === null) {
      let buy = false;
      if (this.rules.alwaysAuction) {
        // Hausregel: kein Direktkauf – das Grundstück geht sofort in die Versteigerung
        this.ui.toast(`🔨 ${f.name} wird versteigert!`);
        await this.auction(f.index);
        return;
      }
      if (p.money >= f.price) {
        if (p.ai) { await this.wait(p, 500); buy = AI.shouldBuy(this, p, f.index); }
        else buy = await this.decide(p, 'askBuy', [p, f], () => false);
      } else {
        this.ui.toast(`${p.name} kann ${f.name} nicht bezahlen – Versteigerung!`);
      }
      if (buy && p.money >= f.price) {
        await this.decide(p, 'swipeCard', [p, f.price, null, `Kauf: ${f.name}`], () => {});
        p.money -= f.price;
        this.ui.moneyFx(p, -f.price);
        this.setOwner(f.index, p.id);
        this.stats.players[p.id].bought++;
        this.log(`🏠 ${p.name} kauft ${f.name} für ${f.price} €.`);
      } else if (this.rules.noAuction) {
        this.log(`${f.name} bleibt bei der Bank (Hausregel: keine Versteigerungen).`);
      } else {
        await this.auction(f.index);
      }
      return;
    }
    if (pr.owner === p.id) return;
    const owner = this.players[pr.owner];
    if (pr.mortgaged) {
      this.log(`${f.name} ist mit einer Hypothek belastet – keine Miete.`);
      return;
    }
    if (owner.inJail && this.rules.noJailRent) {
      this.log(`🔒 ${owner.name} sitzt im Gefängnis – keine Miete (Hausregel).`);
      return;
    }
    let rent = this.rentFor(f.index, roll);
    if (f.type === 'station' && opts.stationDouble) rent *= 2;
    if (f.type === 'utility' && opts.utilityTen) {
      const [d1, d2] = await this.rollDice();
      rent = (d1 + d2) * 10;
      this.log(`${p.name} würfelt ${d1 + d2} → 10 × ${d1 + d2} = ${rent} €.`);
    }
    this.log(`💸 ${p.name} zahlt ${rent} € Miete an ${owner.name} (${f.name}).`);
    const before = owner.money;
    const ok = await this.pay(p, rent, owner, `Miete ${f.name}`);
    // Bei Bankrott geht der Rest an den Gläubiger – gezählt wird, was wirklich ankam
    const got = ok ? rent : Math.max(0, owner.money - before);
    this.stats.players[p.id].rentOut += got;
    this.stats.players[owner.id].rentIn += got;
  }

  rentFor(idx, roll) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (pr.owner === null) return 0;
    if (f.type === 'street') {
      if (pr.houses > 0) return f.rent[pr.houses];
      return this.ownsGroup(pr.owner, f.group) ? f.rent[0] * 2 : f.rent[0];
    }
    if (f.type === 'station') {
      const n = this.countType(pr.owner, 'station');
      return 25 * 2 ** (n - 1);
    }
    if (f.type === 'utility') {
      const n = this.countType(pr.owner, 'utility');
      return (roll || 7) * (n === 2 ? 10 : 4);
    }
    return 0;
  }

  countType(owner, type) {
    return FIELDS.filter((f) => f.type === type && this.props[f.index].owner === owner).length;
  }

  ownsGroup(owner, group) {
    return groupMembers(group).every((i) => this.props[i].owner === owner);
  }

  setOwner(idx, owner) {
    this.props[idx].owner = owner;
    this.view.updateProperty(idx);
    this.ui.refresh();
  }

  // ---------- Karten ----------
  async drawCard(p, deck, roll) {
    const cards = deck === 'chance' ? CHANCE_CARDS : CHEST_CARDS;
    const ci = this.decks[deck].shift();
    const card = cards[ci];
    this.log(`🃏 ${p.name} zieht eine ${deck === 'chance' ? 'Glück' : 'Stadtkasse'}-Karte: „${card.text}“`);
    this.view.drawCardFx(deck);
    await this.decide(p, 'showCard', [deck, card, p], () => {});
    if (card.a.type === 'jailfree') {
      p.jailCards.push(deck);
      this.ui.refresh();
      return;
    }
    this.decks[deck].push(ci);
    await this.applyCard(p, card.a, roll);
  }

  async applyCard(p, a, roll) {
    switch (a.type) {
      case 'money':
        if (a.amount >= 0) { p.money += a.amount; this.ui.moneyFx(p, a.amount); }
        else await this.pay(p, -a.amount, null, 'Karte', true);
        break;
      case 'goto':
        await this.moveForwardTo(p, a.to);
        await this.land(p, roll);
        break;
      case 'back':
        await this.moveBack(p, a.n);
        await this.land(p, roll);
        break;
      case 'jail':
        await this.sendToJail(p);
        break;
      case 'repairs': {
        let total = 0;
        this.props.forEach((pr) => {
          if (pr && pr.owner === p.id) total += pr.houses === 5 ? a.hotel : pr.houses * a.house;
        });
        if (total > 0) {
          this.log(`${p.name} zahlt ${total} € für Reparaturen.`);
          await this.pay(p, total, null, 'Reparaturen', true);
        } else this.log(`${p.name} besitzt keine Gebäude – nichts zu zahlen.`);
        break;
      }
      case 'payEach':
        for (const o of this.activePlayers()) {
          if (o.id === p.id || p.bankrupt) continue;
          await this.pay(p, a.amount, o, 'Karte');
        }
        break;
      case 'collectEach':
        for (const o of this.activePlayers()) {
          if (o.id === p.id) continue;
          await this.pay(o, a.amount, p, 'Geburtstag');
        }
        break;
      case 'nearestStation': {
        let i = p.pos;
        do { i = (i + 1) % 40; } while (FIELDS[i].type !== 'station');
        await this.moveForwardTo(p, i);
        await this.land(p, roll, { stationDouble: true });
        break;
      }
      case 'nearestUtility': {
        let i = p.pos;
        do { i = (i + 1) % 40; } while (FIELDS[i].type !== 'utility');
        await this.moveForwardTo(p, i);
        await this.land(p, roll, { utilityTen: true });
        break;
      }
      default: break;
    }
    this.ui.refresh();
  }

  // ---------- Geld ----------
  liquidValue(p) {
    let v = p.money;
    this.props.forEach((pr, i) => {
      if (!pr || pr.owner !== p.id) return;
      const f = FIELDS[i];
      if (f.type === 'street' && pr.houses > 0) v += (pr.houses * GROUPS[f.group].house) / 2;
      if (!pr.mortgaged) v += f.mortgage;
    });
    return v;
  }

  netWorth(p) {
    let v = p.money;
    this.props.forEach((pr, i) => {
      if (!pr || pr.owner !== p.id) return;
      const f = FIELDS[i];
      v += pr.mortgaged ? f.price - f.mortgage : f.price;
      if (f.type === 'street') v += pr.houses * GROUPS[f.group].house;
    });
    return v;
  }

  // Zahlung von p an creditor (null = Bank). Gibt false zurück, wenn p bankrott geht.
  // toPot: Steuern/Strafen – landen bei der Hausregel „Stadtpark-Kasse“ in der Kasse statt bei der Bank
  async pay(p, amount, creditor, reason = '', toPot = false) {
    if (amount <= 0 || p.bankrupt) return true;
    if (p.money < amount) {
      this.log(`⚠️ ${p.name} fehlen ${amount - p.money} € (${reason}).`);
      let res = 'paid';
      if (p.ai) AI.raiseFunds(this, p, amount);
      else res = await this.decide(p, 'raiseFunds', [p, amount, creditor], () => { AI.raiseFunds(this, p, amount); return 'paid'; });
      if (p.money < amount || res === 'bankrupt') {
        await this.bankrupt(p, creditor);
        return false;
      }
    }
    await this.decide(p, 'swipeCard', [p, amount, creditor && !creditor.bankrupt ? creditor : null, reason], () => {});
    p.money -= amount;
    this.ui.moneyFx(p, -amount);
    if (creditor && !creditor.bankrupt) {
      creditor.money += amount;
      this.ui.moneyFx(creditor, amount);
    } else if (!creditor && toPot && this.rules.parkingPot) {
      this.pot += amount;
    }
    this.ui.refresh();
    return true;
  }

  async bankrupt(p, creditor) {
    this.log(`💥 ${p.name} ist bankrott!${creditor ? ` Alles geht an ${creditor.name}.` : ''}`);
    // Gebäude an die Bank verkaufen
    this.props.forEach((pr, i) => {
      if (pr && pr.owner === p.id && pr.houses > 0) {
        const f = FIELDS[i];
        p.money += (pr.houses * GROUPS[f.group].house) / 2;
        if (pr.houses === 5) this.bank.hotels++; else this.bank.houses += pr.houses;
        pr.houses = 0;
        this.view.updateProperty(i);
      }
    });
    p.bankrupt = true;
    const owned = this.props.map((pr, i) => (pr && pr.owner === p.id ? i : -1)).filter((i) => i >= 0);
    let interest = 0;
    if (creditor) {
      creditor.money += Math.max(0, p.money);
      for (const i of owned) {
        const pr = this.props[i];
        if (pr.mortgaged) interest += Math.round(FIELDS[i].mortgage * 0.1);
        this.setOwner(i, creditor.id);
      }
      creditor.jailCards.push(...p.jailCards);
    } else {
      for (const i of owned) {
        this.props[i].mortgaged = false;
        this.setOwner(i, null);
      }
      for (const d of p.jailCards) this.decks[d].push(this.jailCardIndex(d));
    }
    p.jailCards = [];
    p.money = 0;
    this.view.removeToken(p.id);
    this.ui.refresh();
    if (!creditor && this.activePlayers().length > 1 && !this.rules.noAuction) {
      for (const i of owned) await this.auction(i);
    }
    // Übernommene Hypotheken: 10 % Zinsen sofort an die Bank (notfalls Geld beschaffen)
    if (creditor && interest > 0 && !this.checkGameOver()) {
      this.log(`${creditor.name} zahlt ${interest} € Zinsen für übernommene Hypotheken.`);
      await this.pay(creditor, interest, null, 'Hypothekenzinsen');
    }
    this.checkGameOver();
  }

  // Dürfen Spieler gerade außerhalb ihres Zuges bauen, Hypotheken ablösen oder handeln?
  // Erlaubt, solange keine Figur zieht bzw. ein Feld abgewickelt wird und keine Versteigerung läuft.
  // Hausregel „Nur im eigenen Zug“: dann geht das ausschließlich für den Spieler am Zug.
  canActNow(p) {
    if (this.rules.ownTurnOnly && p.id !== this.current) return false;
    return !this.over && !p.bankrupt && this.phase !== 'moving' && !this.auctioning;
  }

  // Grund, warum canActNow gerade false ist (für Hinweise)
  actBlockReason(p) {
    if (this.rules.ownTurnOnly && p.id !== this.current) return 'Hausregel: Bauen und Handeln nur im eigenen Zug.';
    return 'Gerade nicht möglich – warte, bis die Figur steht bzw. die Versteigerung vorbei ist.';
  }

  // ---------- Versteigerung ----------
  // Allgemeine Versteigerung. lot: Feld (Grundstück) oder { kind: 'house'|'hotel', … } bei Häusermangel.
  async runAuction(lot, participants, { high = 0, bidder = null, maxFor = (pl) => pl.money, aiBid, startMsg = null } = {}) {
    const n = this.players.length;
    // Reihenfolge ab dem aktuellen Spieler
    let bidding = participants.slice().sort((a, b) => ((a.id - this.current + n) % n) - ((b.id - this.current + n) % n));
    this.auctioning = true;
    this.ui.auctionStart(lot);
    if (startMsg) this.ui.auctionUpdate(lot, high, bidder, startMsg);
    const others = () => bidding.filter((x) => x !== bidder);
    let guard = 0;
    try {
      while (others().length > 0 && guard++ < 1000) {
        for (const pl of bidding.slice()) {
          if (!bidding.includes(pl) || bidder === pl) continue;
          if (bidder && others().length === 0) break;
          let bid = 0;
          const max = maxFor(pl);
          if (max > high && !pl.bankrupt) {
            if (pl.ai) { await sleep(Math.min(this.aiDelay, 450)); bid = aiBid(pl, high); }
            else bid = await this.decide(pl, 'auctionBid', [pl, lot, high, bidder, max], () => 0);
          }
          if (bid > high && bid <= maxFor(pl)) {
            high = bid; bidder = pl;
            this.ui.auctionUpdate(lot, high, bidder, `${pl.name} bietet ${bid} €`);
          } else {
            bidding = bidding.filter((x) => x !== pl);
            this.ui.auctionUpdate(lot, high, bidder, `${pl.name} steigt aus`);
          }
        }
      }
    } finally {
      this.auctioning = false;
    }
    this.ui.auctionEnd();
    return { bidder, high };
  }

  async auction(idx) {
    const f = FIELDS[idx];
    this.log(`🔨 Versteigerung: ${f.name}`);
    const { bidder, high } = await this.runAuction(f, this.activePlayers(), {
      aiBid: (pl, h) => AI.auctionBid(this, pl, idx, h),
    });
    if (bidder) {
      await this.decide(bidder, 'swipeCard', [bidder, high, null, `Versteigerung: ${f.name}`], () => {});
      bidder.money -= high;
      this.ui.moneyFx(bidder, -high);
      this.setOwner(idx, bidder.id);
      this.stats.players[bidder.id].bought++;
      this.log(`🔨 ${bidder.name} ersteigert ${f.name} für ${high} €.`);
    } else {
      this.log(`Niemand bietet – ${f.name} bleibt bei der Bank.`);
    }
    this.ui.refresh();
  }

  // ---------- Bauen / Hypotheken ----------
  canBuild(p, idx) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (!pr || f.type !== 'street' || pr.owner !== p.id || pr.houses >= 5) return false;
    const members = groupMembers(f.group);
    if (!this.ownsGroup(p.id, f.group)) return false;
    if (members.some((i) => this.props[i].mortgaged)) return false;
    const min = Math.min(...members.map((i) => this.props[i].houses));
    if (pr.houses !== min) return false;
    if (p.money < GROUPS[f.group].house) return false;
    if (pr.houses === 4) return this.bank.hotels > 0;
    return this.bank.houses > 0;
  }

  build(p, idx) {
    if (!this.canBuild(p, idx)) return false;
    const f = FIELDS[idx];
    const pr = this.props[idx];
    const cost = GROUPS[f.group].house;
    p.money -= cost;
    this.ui.moneyFx(p, -cost);
    if (pr.houses === 4) { this.bank.houses += 4; this.bank.hotels--; }
    else this.bank.houses--;
    pr.houses++;
    this.stats.players[p.id].built++;
    this.log(`🔨 ${p.name} baut ${pr.houses === 5 ? 'ein Hotel' : 'ein Haus'} auf ${f.name}.`);
    this.view.updateProperty(idx, true);
    this.ui.refresh();
    return true;
  }

  buildType(idx) { return this.props[idx].houses === 4 ? 'hotel' : 'house'; }

  // Felder, auf denen p jetzt ein Gebäude dieses Typs bauen könnte
  buildOptions(p, type) {
    return FIELDS.filter((f) => this.canBuild(p, f.index) && this.buildType(f.index) === type).map((f) => f.index);
  }

  // Häusermangel: Wollen (können) mehr Spieler bauen, als die Bank Gebäude hat?
  isScarce(p, idx) {
    const type = this.buildType(idx);
    const avail = type === 'hotel' ? this.bank.hotels : this.bank.houses;
    const others = this.activePlayers().filter((o) => o !== p && this.buildOptions(o, type).length);
    return others.length > 0 && others.length + 1 > avail;
  }

  // Bauwunsch eines Spielers: normal bauen – oder bei Häusermangel das Gebäude versteigern.
  async buildRequest(p, idx, opts = {}) {
    if (!this.canBuild(p, idx)) return false;
    const f = FIELDS[idx];
    const type = this.buildType(idx);
    if (this.isScarce(p, idx)) return this.buildingAuction(p, idx, type);
    if (!opts.noSwipe) {
      await this.decide(p, 'swipeCard', [p, GROUPS[f.group].house, null, `${type === 'hotel' ? 'Hotel' : 'Haus'} auf ${f.name}`], () => {});
    }
    return this.build(p, idx);
  }

  // Bauplan prüfen: wendet die Gebäude probeweise an (Geld, Häuser, Bank) und macht alles wieder rückgängig.
  // Liefert die gültigen Schritte, die Gesamtsumme und ob unterwegs Häusermangel herrscht.
  planBuilds(p, list) {
    const saved = { money: p.money, bank: { ...this.bank }, houses: new Map() };
    const ok = [];
    let total = 0, scarce = false;
    for (const idx of list) {
      if (!this.canBuild(p, idx)) break;
      if (this.isScarce(p, idx)) scarce = true;
      const pr = this.props[idx];
      if (!saved.houses.has(idx)) saved.houses.set(idx, pr.houses);
      const cost = GROUPS[FIELDS[idx].group].house;
      p.money -= cost; total += cost;
      if (pr.houses === 4) { this.bank.houses += 4; this.bank.hotels--; } else this.bank.houses--;
      pr.houses++;
      ok.push(idx);
    }
    p.money = saved.money;
    this.bank = saved.bank;
    for (const [idx, h] of saved.houses) this.props[idx].houses = h;
    return { ok, total, scarce };
  }

  // Mehrere Gebäude auf einmal: Karte nur einmal über die Gesamtsumme ziehen
  async buildBatch(p, list) {
    list = (list || []).map(Number);
    if (list.length <= 1) return list.length ? ((await this.buildRequest(p, list[0])) ? 1 : 0) : 0;
    const plan = this.planBuilds(p, list);
    if (!plan.ok.length) return 0;
    if (plan.scarce) { // Häusermangel → jedes Gebäude einzeln (ggf. Versteigerung)
      let n = 0;
      for (const idx of plan.ok) if (await this.buildRequest(p, idx)) n++;
      return n;
    }
    const nH = plan.ok.filter((i, k) => this.props[i].houses + plan.ok.slice(0, k).filter((j) => j === i).length === 4).length;
    const nHouse = plan.ok.length - nH;
    const what = [nHouse ? `${nHouse} ${nHouse === 1 ? 'Haus' : 'Häuser'}` : '', nH ? `${nH} ${nH === 1 ? 'Hotel' : 'Hotels'}` : ''].filter(Boolean).join(' + ');
    await this.decide(p, 'swipeCard', [p, plan.total, null, `Bauen: ${what}`], () => {});
    let n = 0;
    for (const idx of plan.ok) if (this.build(p, idx)) n++;
    return n;
  }

  async buildingAuction(p, idx, type) {
    const label = type === 'hotel' ? 'Hotel' : 'Haus';
    const avail = type === 'hotel' ? this.bank.hotels : this.bank.houses;
    this.log(`🏚️ Häusermangel: Die Bank hat nur noch ${avail} ${type === 'hotel' ? (avail === 1 ? 'Hotel' : 'Hotels') : (avail === 1 ? 'Haus' : 'Häuser')} – das nächste ${label} wird versteigert.`);
    const minCost = (o) => Math.min(...this.buildOptions(o, type).map((i) => GROUPS[FIELDS[i].group].house));
    const participants = this.activePlayers().filter((o) => this.buildOptions(o, type).length);
    const { bidder, high } = await this.runAuction({ kind: type, name: `1 ${label}`, avail }, participants, {
      bidder: p, high: 0,
      maxFor: (o) => (this.buildOptions(o, type).length ? o.money - minCost(o) : 0),
      aiBid: (o, h) => AI.buildPremiumBid(this, o, type, h),
      startMsg: `${p.name} möchte bauen – wer bietet einen Aufpreis?`,
    });
    const w = bidder || p;
    const affordable = this.buildOptions(w, type).filter((i) => GROUPS[FIELDS[i].group].house + high <= w.money);
    if (!affordable.length) {
      this.log(`${w.name} kann das ${label} nicht mehr bauen.`);
      return false;
    }
    let target = w === p && affordable.includes(idx) ? idx : null;
    if (target === null) {
      if (w.ai || affordable.length === 1) target = AI.pickBuild(this, w, affordable);
      else target = await this.decide(w, 'chooseBuild', [w, affordable, type], () => AI.pickBuild(this, w, affordable));
      if (!affordable.includes(target) || !this.canBuild(w, target)) target = AI.pickBuild(this, w, this.buildOptions(w, type));
      if (target === undefined) return false;
    }
    const cost = GROUPS[FIELDS[target].group].house;
    await this.decide(w, 'swipeCard', [w, cost + high, null, `${label} auf ${FIELDS[target].name}${high ? ` (inkl. ${high} € Aufpreis)` : ''}`], () => {});
    if (!this.canBuild(w, target) || w.money < cost + high) return false;
    if (high) {
      w.money -= high;
      this.ui.moneyFx(w, -high);
      this.log(`🔨 ${w.name} ersteigert das ${label} mit ${high} € Aufpreis.`);
    } else {
      this.log(`🔨 Niemand bietet mehr – ${w.name} baut zum normalen Preis.`);
    }
    const ok = this.build(w, target);
    return w === p ? ok : false;
  }

  canSell(p, idx) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (!pr || f.type !== 'street' || pr.owner !== p.id || pr.houses === 0) return false;
    const max = Math.max(...groupMembers(f.group).map((i) => this.props[i].houses));
    return pr.houses === max;
  }

  sell(p, idx) {
    if (!this.canSell(p, idx)) return false;
    const f = FIELDS[idx];
    const pr = this.props[idx];
    const half = GROUPS[f.group].house / 2;
    if (pr.houses === 5) {
      const back = Math.min(4, this.bank.houses);
      this.bank.hotels++;
      this.bank.houses -= back;
      const refund = half * (5 - back);
      pr.houses = back;
      p.money += refund;
      this.ui.moneyFx(p, refund);
      this.log(`${p.name} verkauft das Hotel auf ${f.name}${back < 4 ? ` (Häusermangel: nur ${back} Häuser zurück)` : ''}.`);
    } else {
      pr.houses--;
      this.bank.houses++;
      p.money += half;
      this.ui.moneyFx(p, half);
      this.log(`${p.name} verkauft ein Haus auf ${f.name}.`);
    }
    this.view.updateProperty(idx);
    this.ui.refresh();
    return true;
  }

  canMortgage(p, idx) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (!pr || pr.owner !== p.id || pr.mortgaged) return false;
    if (f.type === 'street' && groupMembers(f.group).some((i) => this.props[i].houses > 0)) return false;
    return true;
  }

  mortgage(p, idx) {
    if (!this.canMortgage(p, idx)) return false;
    const f = FIELDS[idx];
    this.props[idx].mortgaged = true;
    p.money += f.mortgage;
    this.ui.moneyFx(p, f.mortgage);
    this.log(`🏦 ${p.name} nimmt eine Hypothek auf ${f.name} auf (+${f.mortgage} €).`);
    this.view.updateProperty(idx);
    this.ui.refresh();
    return true;
  }

  unmortgageCost(idx) { return Math.round(FIELDS[idx].mortgage * 1.1); }

  canUnmortgage(p, idx) {
    const pr = this.props[idx];
    return !!pr && pr.owner === p.id && pr.mortgaged && p.money >= this.unmortgageCost(idx);
  }

  unmortgage(p, idx) {
    if (!this.canUnmortgage(p, idx)) return false;
    const cost = this.unmortgageCost(idx);
    this.props[idx].mortgaged = false;
    p.money -= cost;
    this.ui.moneyFx(p, -cost);
    this.log(`🏦 ${p.name} löst die Hypothek auf ${FIELDS[idx].name} ab (−${cost} €).`);
    this.view.updateProperty(idx);
    this.ui.refresh();
    return true;
  }

  // ---------- Handel ----------
  tradeable(p, idx) {
    const pr = this.props[idx];
    if (!pr || pr.owner !== p.id) return false;
    const f = FIELDS[idx];
    if (f.type === 'street' && groupMembers(f.group).some((i) => this.props[i].houses > 0)) return false;
    return true;
  }

  validTrade(o) {
    const a = this.players[o.from];
    const b = this.players[o.to];
    if (a.bankrupt || b.bankrupt) return false;
    if (o.giveMoney > a.money || o.getMoney > b.money) return false;
    if (o.giveCards > a.jailCards.length || o.getCards > b.jailCards.length) return false;
    if (!o.give.every((i) => this.tradeable(a, i))) return false;
    if (!o.get.every((i) => this.tradeable(b, i))) return false;
    // Wer belastete Grundstücke übernimmt, muss die 10 % Zinsen bezahlen können
    const fees = (list) => list.reduce((s, i) => s + (this.props[i].mortgaged ? Math.round(FIELDS[i].mortgage * 0.1) : 0), 0);
    if (a.money - o.giveMoney + o.getMoney < fees(o.get)) return false;
    if (b.money - o.getMoney + o.giveMoney < fees(o.give)) return false;
    return o.give.length + o.get.length + o.giveMoney + o.getMoney + o.giveCards + o.getCards > 0;
  }

  // Bietet einen Handel an. Gibt true zurück, wenn angenommen.
  async proposeTrade(o) {
    if (!this.validTrade(o)) return false;
    const b = this.players[o.to];
    let accept;
    if (b.ai) {
      await sleep(Math.min(500, this.aiDelay));
      accept = AI.evaluateTrade(this, b, o);
    } else {
      accept = await this.decide(b, 'askTrade', [o], () => false);
    }
    if (!accept) {
      this.log(`❌ ${b.name} lehnt den Handel ab.`);
      // Computer sagt Menschen, was ihm fehlt
      if (b.ai && !this.players[o.from].ai) {
        const extra = AI.counterHint(this, b, o);
        const net = o.giveMoney - o.getMoney + (extra || 0); // Geld vom Anbieter an den Computer
        let say;
        if (extra === null) say = o.get.length ? 'Das gebe ich nicht her.' : 'Kein Interesse.';
        else if (net < 0) say = `Ich zahle dir höchstens ${-net} €.`;
        else if (net === 0) say = 'Ohne Geld obendrauf wäre ich dabei.';
        else say = o.giveMoney > 0 ? `Für ${o.giveMoney + extra - o.getMoney} € wäre ich dabei.` : `Mit ${net} € dazu wäre ich dabei.`;
        const msg = `💬 ${b.name}: „${say}“`;
        this.log(msg);
        this.ui.toast(msg);
      }
      return false;
    }
    if (!this.validTrade(o)) {
      this.log('❌ Der Handel ist inzwischen nicht mehr möglich (Besitz oder Geld hat sich geändert).');
      return false;
    }
    this.executeTrade(o);
    return true;
  }

  executeTrade(o) {
    const a = this.players[o.from];
    const b = this.players[o.to];
    a.money += o.getMoney - o.giveMoney;
    b.money += o.giveMoney - o.getMoney;
    const moveProp = (i, to) => {
      this.setOwner(i, to.id);
      if (this.props[i].mortgaged) {
        const fee = Math.round(FIELDS[i].mortgage * 0.1);
        to.money -= fee;
        this.log(`${to.name} zahlt ${fee} € Zinsen für die übernommene Hypothek (${FIELDS[i].name}).`);
      }
    };
    o.give.forEach((i) => moveProp(i, b));
    o.get.forEach((i) => moveProp(i, a));
    for (let k = 0; k < o.giveCards; k++) b.jailCards.push(a.jailCards.shift());
    for (let k = 0; k < o.getCards; k++) a.jailCards.push(b.jailCards.shift());
    this.log(`🤝 Handel zwischen ${a.name} und ${b.name} abgeschlossen.`);
    this.ui.refresh();
  }
}
