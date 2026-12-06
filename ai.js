// KI für Computerspieler
// Grundlage ist eine strategische Bewertung des Besitzes: Farbgruppen sind (je nach Mietpotenzial)
// viel mehr wert als ihre Einzelstraßen, Bahnhöfe werden zusammen wertvoller. Kaufen, Bieten und
// Handeln nutzen dieselbe Bewertung – der Spielstil (vorsichtig / normal / aggressiv) verschiebt die Grenzen.
import { FIELDS, GROUPS, groupMembers, BUYABLE } from './data.js';

// ---------- Spielstile ----------
const STYLES = {
  cautious: {
    buyReserveEarly: 220, buyReserveLate: 380, strategicReserve: 60, bidF: 0.8, auctionFloor: 140,
    tradeChance: 0.25, cooldown: 7, maxTries: 3, accRel: 0.9, accMargin: 40, selfRel: 0.85, cashFloor: 160,
    buildReserve: 300, unmortgageAt: 550, jailPayMoney: 600, buildCashF: 0.8,
  },
  normal: {
    buyReserveEarly: 60, buyReserveLate: 150, strategicReserve: 0, bidF: 1.0, auctionFloor: 50,
    tradeChance: 0.45, cooldown: 5, maxTries: 3, accRel: 0.8, accMargin: 20, selfRel: 0.75, cashFloor: 90,
    buildReserve: 180, unmortgageAt: 400, jailPayMoney: 300, buildCashF: 0.6,
  },
  aggressive: {
    buyReserveEarly: 0, buyReserveLate: 60, strategicReserve: 0, bidF: 1.18, auctionFloor: 10,
    tradeChance: 0.7, cooldown: 3, maxTries: 4, accRel: 0.6, accMargin: 10, selfRel: 0.5, cashFloor: 30,
    buildReserve: 70, unmortgageAt: 250, jailPayMoney: 200, buildCashF: 0.3,
  },
};
const style = (g) => STYLES[g.rules && g.rules.aiStyle] || STYLES.normal;

const unownedCount = (g) => g.props.filter((pr) => pr && pr.owner === null).length;
const ownMap = (g) => g.props.map((pr) => (pr ? pr.owner : null));
const round10 = (v) => Math.round(v / 10) * 10;

// ---------- Bewertung ----------
// Bonus für eine komplette Farbgruppe: orientiert an der Miete mit 3 Häusern
const MONO = {};
for (const gr of Object.keys(GROUPS)) MONO[gr] = 150 + groupMembers(gr).reduce((s, i) => s + FIELDS[i].rent[3] * 0.5, 0);
const STATION_BONUS = [0, 0, 40, 120, 260];

function baseValue(g, i) {
  const f = FIELDS[i];
  return f.price - (g.props[i].mortgaged ? f.mortgage * 1.1 : 0);
}

// Strategischer Wert des gesamten Besitzes von pid bei Besitzverteilung own
function positionValue(g, own, pid) {
  let v = 0;
  for (const gr of Object.keys(GROUPS)) {
    const mem = groupMembers(gr);
    const mine = mem.filter((i) => own[i] === pid);
    if (!mine.length) continue;
    v += mine.reduce((s, i) => s + baseValue(g, i), 0);
    const rest = mem.filter((i) => own[i] !== pid);
    if (!rest.length) v += MONO[gr];
    else if (rest.length === 1) v += MONO[gr] * (own[rest[0]] === null ? 0.15 : 0.1);
    else if (rest.every((i) => own[i] === null)) v += MONO[gr] * 0.03;
  }
  let st = 0; let ut = 0;
  FIELDS.forEach((f) => {
    if (own[f.index] !== pid) return;
    if (f.type === 'station') { st++; v += baseValue(g, f.index); }
    if (f.type === 'utility') { ut++; v += baseValue(g, f.index); }
  });
  v += STATION_BONUS[st] + (ut === 2 ? 50 : 0);
  return v;
}

// Wertzuwachs für pid, wenn idx an ihn ginge
function gainFor(g, pid, idx, own = ownMap(g)) {
  const after = own.slice();
  after[idx] = pid;
  return positionValue(g, after, pid) - positionValue(g, own, pid);
}

// Wie sehr würde idx einem Gegner über den Listenpreis hinaus nützen (Blockadewert)?
function blockValue(g, pid, idx) {
  const own = ownMap(g);
  let best = 0;
  for (const o of g.players) {
    if (o.id === pid || o.bankrupt) continue;
    best = Math.max(best, gainFor(g, o.id, idx, own) - FIELDS[idx].price);
  }
  // Nur echte Blockaden zählen (Gegner würde eine Gruppe komplettieren bzw. deutlich profitieren)
  return best >= 150 ? best : 0;
}

function ownersAfter(g, o) {
  const own = ownMap(g);
  o.give.forEach((i) => { own[i] = o.to; });
  o.get.forEach((i) => { own[i] = o.from; });
  return own;
}

// Gewinn (in €) eines Handels aus Sicht von pid (Geber oder Empfänger)
function tradeDelta(g, o, pid) {
  const before = ownMap(g);
  const after = ownersAfter(g, o);
  let d = positionValue(g, after, pid) - positionValue(g, before, pid);
  const sign = pid === o.to ? 1 : -1;
  d += sign * (o.giveMoney - o.getMoney) + sign * (o.giveCards - o.getCards) * 50;
  // Zinsen für übernommene Hypotheken
  const received = pid === o.to ? o.give : o.get;
  received.forEach((i) => { if (g.props[i].mortgaged) d -= Math.round(FIELDS[i].mortgage * 0.1); });
  return d;
}

function isLeader(g, p) {
  const others = g.activePlayers().filter((o) => o !== p);
  if (!others.length) return false;
  const avg = others.reduce((s, o) => s + g.netWorth(o), 0) / others.length;
  return g.netWorth(p) > avg * 1.3;
}

// Nimmt b das Angebot o an?
export function evaluateTrade(g, b, o) {
  const S = style(g);
  if (b.money - o.getMoney + o.giveMoney < Math.min(S.cashFloor, b.money)) return false;
  const me = tradeDelta(g, o, b.id);
  const them = tradeDelta(g, o, o.from);
  let rel = S.accRel;
  if (isLeader(g, g.players[o.from])) rel += 0.25; // dem Führenden hilft man ungern
  return me >= S.accMargin && me >= them * rel + S.accMargin;
}

// Abgelehnt: Wie viel Geld müsste der Anbieter zusätzlich geben, damit b zustimmt? (null = gar nicht)
export function counterHint(g, b, o) {
  const a = g.players[o.from];
  const room = a.money - o.giveMoney + o.getMoney;
  const withExtra = (x) => {
    const net = o.giveMoney - o.getMoney + x;
    return { ...o, giveMoney: Math.max(0, net), getMoney: Math.max(0, -net) };
  };
  if (room <= 0 || !evaluateTrade(g, b, withExtra(room))) return null;
  let lo = 0; let hi = room;
  while (hi - lo > 10) {
    const mid = Math.ceil((lo + hi) / 20) * 10;
    if (mid >= hi) break;
    if (evaluateTrade(g, b, withExtra(mid))) hi = mid; else lo = mid;
  }
  return Math.ceil(hi / 10) * 10;
}

// ---------- Kaufen & Versteigern ----------
export function shouldBuy(g, p, idx) {
  const S = style(g);
  const f = FIELDS[idx];
  if (p.money < f.price) return false;
  const strategic = gainFor(g, p.id, idx) + 0.5 * Math.max(0, blockValue(g, p.id, idx));
  if (strategic >= f.price * 1.25) return p.money - f.price >= S.strategicReserve;
  const reserve = unownedCount(g) > 14 ? S.buyReserveEarly : S.buyReserveLate;
  return p.money - f.price >= reserve;
}

export function auctionBid(g, p, idx, high) {
  const S = style(g);
  const value = gainFor(g, p.id, idx) + 0.6 * Math.max(0, blockValue(g, p.id, idx));
  const limit = Math.min(Math.round(value * S.bidF * (0.92 + Math.random() * 0.16)), p.money - S.auctionFloor);
  const step = high < 100 ? 10 : high < 300 ? 20 : 50;
  const bid = Math.max(high + step, 10);
  return bid <= limit ? bid : 0;
}

export function jailChoice(g, p) {
  const S = style(g);
  const early = unownedCount(g) >= 6;
  if (!early) return 'roll'; // Spätes Spiel: im Gefängnis bleiben ist sicher
  if (p.jailCards.length) return 'card';
  if (p.money >= S.jailPayMoney) return 'pay';
  return 'roll';
}

export function raiseFunds(g, p, amount) {
  let guard = 0;
  while (p.money < amount && guard++ < 200) {
    // 1. Häuser verkaufen (teuerste Gebäude zuerst)
    const sellable = FIELDS.filter((f) => g.canSell(p, f.index))
      .sort((a, b) => g.props[b.index].houses - g.props[a.index].houses);
    if (sellable.length) { g.sell(p, sellable[0].index); continue; }
    // 2. Hypotheken: zuerst Grundstücke ohne Gruppe
    const mort = FIELDS.filter((f) => g.canMortgage(p, f.index))
      .sort((a, b) => {
        const sa = a.type === 'street' && g.ownsGroup(p.id, a.group) ? 1 : 0;
        const sb = b.type === 'street' && g.ownsGroup(p.id, b.group) ? 1 : 0;
        return sa - sb || a.mortgage - b.mortgage;
      });
    if (mort.length) { g.mortgage(p, mort[0].index); continue; }
    break;
  }
  return p.money >= amount;
}

// ---------- Handel vorschlagen ----------
// Gruppen, in denen pid etwas besitzt und alle fehlenden Straßen (max. 2) demselben Gegner gehören
function nearSets(g, pid) {
  const res = [];
  for (const gr of Object.keys(GROUPS)) {
    const mem = groupMembers(gr);
    const missing = mem.filter((i) => g.props[i].owner !== pid);
    if (!missing.length || missing.length === mem.length || missing.length > 2) continue;
    const owner = g.props[missing[0]].owner;
    if (owner === null || g.players[owner].bankrupt || missing.some((i) => g.props[i].owner !== owner)) continue;
    res.push({ group: gr, missing, owner });
  }
  return res;
}

// Grundstücke, die p ohne strategischen Verlust abgeben könnte (als Zugabe statt Geld)
function spareProps(g, p, exceptGroup) {
  const own = ownMap(g);
  return FIELDS.filter((f) => BUYABLE(f) && own[f.index] === p.id && g.tradeable(p, f.index)
    && !(f.type === 'street' && f.group === exceptGroup))
    .map((f) => {
      const without = own.slice(); without[f.index] = null;
      return { idx: f.index, loss: positionValue(g, own, p.id) - positionValue(g, without, p.id) };
    })
    .filter((x) => x.loss <= baseValue(g, x.idx) * 1.05) // keine Straße aus (fast) eigenen Gruppen
    .sort((a, b) => a.loss - b.loss);
}

// Günstigster Geldbetrag, zu dem der Partner annimmt – und den p selbst noch für gut hält
function priceTrade(g, p, partner, base, S) {
  const withM = (m) => ({ ...base, giveMoney: m > 0 ? m : 0, getMoney: m < 0 ? -m : 0 });
  let lo = -Math.min(partner.money, 1500);
  let hi = Math.max(lo, p.money - S.cashFloor);
  if (!evaluateTrade(g, partner, withM(hi))) return null;
  while (hi - lo > 10) {
    const mid = round10((lo + hi) / 2);
    if (mid === lo || mid === hi) break;
    if (evaluateTrade(g, partner, withM(mid))) hi = mid; else lo = mid;
  }
  const o = withM(hi);
  if (!g.validTrade(o)) return null;
  const me = tradeDelta(g, o, p.id);
  const them = tradeDelta(g, o, partner.id);
  if (me < 60 || me < them * S.selfRel) return null;
  return { o, me };
}

async function tryTrade(g, p) {
  const S = style(g);
  const turn = g.stats ? g.stats.worth.length : 0;
  if (p._tradedTurn === turn || Math.random() > S.tradeChance) return false; // höchstens ein Angebot pro Zug
  p._trade = p._trade || {};
  const cands = [];
  for (const ns of nearSets(g, p.id)) {
    const partner = g.players[ns.owner];
    if (!ns.missing.every((i) => g.tradeable(partner, i))) continue;
    const key = `${partner.id}:${ns.missing.join(',')}`;
    const rec = p._trade[key];
    if (rec && (turn - rec.turn < S.cooldown || rec.n >= S.maxTries)) continue;
    // Mit Bargeld genug zum Bebauen? Sonst lohnt die Gruppe (noch) nicht
    const houseCost = GROUPS[ns.group].house * groupMembers(ns.group).length;
    const gives = [[]];
    // Tausch: p vervollständigt im Gegenzug eine Gruppe des Partners
    for (const ts of nearSets(g, partner.id)) {
      if (ts.owner === p.id && ts.group !== ns.group && ts.missing.every((i) => g.tradeable(p, i))) gives.push(ts.missing);
    }
    // Zugabe: ein entbehrliches Grundstück statt (nur) Geld
    const spare = spareProps(g, p, ns.group);
    if (spare.length) gives.push([spare[0].idx]);
    if (spare.length > 1) gives.push([spare[0].idx, spare[1].idx]);
    for (const give of gives) {
      const base = { from: p.id, to: partner.id, give, get: ns.missing.slice(), giveMoney: 0, getMoney: 0, giveCards: 0, getCards: 0 };
      const res = priceTrade(g, p, partner, base, S);
      if (!res) continue;
      if (p.money - res.o.giveMoney + res.o.getMoney < houseCost * S.buildCashF) continue;
      cands.push({ ...res, key, group: ns.group });
    }
  }
  if (!cands.length) return false;
  cands.sort((a, b) => b.me - a.me);
  const best = cands[0];
  const rec = p._trade[best.key] || { n: 0 };
  p._trade[best.key] = { n: rec.n + 1, turn };
  p._tradedTurn = turn;
  const o = best.o;
  const partner = g.players[o.to];
  const members = groupMembers(best.group).map((i) => FIELDS[i].name);
  o.note = `${p.name} möchte die Farbgruppe komplett haben: ${members.slice(0, -1).join(', ')} und ${members[members.length - 1]}.`;
  const what = (list) => list.map((i) => FIELDS[i].name).join(' + ');
  const parts = [];
  if (o.give.length) parts.push(what(o.give));
  if (o.giveMoney) parts.push(`${o.giveMoney} €`);
  g.log(`🤝 ${p.name} bietet ${partner.name} ${parts.join(' + ') || 'einen Tausch'} für ${what(o.get)}${o.getMoney ? ` + ${o.getMoney} €` : ''}.`);
  await g.proposeTrade(o);
  return true;
}

export async function preRoll(g, p) {
  await tryTrade(g, p);
}

export async function postTurn(g, p) {
  const S = style(g);
  // Nach dem Zug noch ein Handelsversuch (z. B. nach einem Kauf), aber höchstens einer pro Zug
  await tryTrade(g, p);
  // Hypotheken ablösen, wenn genug Geld da ist
  for (const f of FIELDS) {
    if (!BUYABLE(f)) continue;
    const pr = g.props[f.index];
    if (pr.owner === p.id && pr.mortgaged && p.money - g.unmortgageCost(f.index) > S.unmortgageAt) g.unmortgage(p, f.index);
  }
  // Häuser bauen, gleichmäßig, mit Reserve
  let guard = 0;
  while (guard++ < 60) {
    const options = FIELDS.filter((f) => g.canBuild(p, f.index) && p.money - GROUPS[f.group].house >= S.buildReserve).map((f) => f.index);
    if (!options.length) break;
    const ok = await g.buildRequest(p, pickBuild(g, p, options), { noSwipe: true });
    if (!ok) break; // z. B. Versteigerung bei Häusermangel verloren
    await new Promise((r) => setTimeout(r, Math.min(250, g.aiDelay / 2)));
  }
}

// Bester Bauplatz: Häuser bis 3 zuerst, dann höchster Mietzuwachs
export function pickBuild(g, p, options) {
  return options.slice().sort((a, b) => {
    const ha = g.props[a].houses; const hb = g.props[b].houses;
    if ((ha < 3) !== (hb < 3)) return ha < 3 ? -1 : 1;
    return FIELDS[b].rent[Math.min(hb + 1, 5)] - FIELDS[a].rent[Math.min(ha + 1, 5)];
  })[0];
}

// Aufpreis-Gebot bei Häusermangel
export function buildPremiumBid(g, p, type, high) {
  const S = style(g);
  const opts = g.buildOptions(p, type);
  if (!opts.length) return 0;
  const best = pickBuild(g, p, opts);
  const cost = GROUPS[FIELDS[best].group].house;
  const gain = FIELDS[best].rent[Math.min(g.props[best].houses + 1, 5)] - FIELDS[best].rent[g.props[best].houses];
  const limit = Math.min(Math.round((cost * 0.4 + gain * 0.5) * S.bidF * (0.8 + Math.random() * 0.4)), p.money - cost - S.buildReserve * 0.8);
  const bid = high + (high < 100 ? 10 : 25);
  return bid <= limit ? bid : 0;
}
