// Automatisches Speichern im Browser (localStorage) und Wiederherstellen
const KEY = 'stadtbaron-save';
const SESSION_KEY = 'stadtbaron-session';

export function serializeGame(g) {
  return {
    players: g.players.map((p) => ({
      id: p.id, name: p.name, ai: p.ai, seat: p.seat, money: p.money, pos: p.pos,
      inJail: p.inJail, jailTurns: p.jailTurns, jailCards: p.jailCards.slice(), bankrupt: p.bankrupt,
    })),
    props: g.props.map((pr) => (pr ? { ...pr } : null)),
    bank: { ...g.bank },
    decks: { chance: g.decks.chance.slice(), chest: g.decks.chest.slice() },
    current: g.current,
    history: g.history.slice(-60),
    aiDelay: g.aiDelay,
    rules: { ...g.rules },
    pot: g.pot,
    playedMs: g.elapsedMs(),
    stats: JSON.parse(JSON.stringify(g.stats)),
  };
}

export function restoreGame(g, s) {
  s.players.forEach((d, i) => {
    const p = g.players[i];
    Object.assign(p, {
      money: d.money, pos: d.pos, inJail: d.inJail, jailTurns: d.jailTurns,
      jailCards: d.jailCards.slice(), bankrupt: d.bankrupt, ai: d.ai,
    });
  });
  s.props.forEach((d, i) => { if (d) Object.assign(g.props[i], d); });
  g.bank = { ...s.bank };
  g.decks = { chance: s.decks.chance.slice(), chest: s.decks.chest.slice() };
  g.current = s.current;
  g.history = (s.history || []).slice();
  if (s.rules) g.rules = { ...g.rules, ...s.rules };
  g.pot = s.pot || 0;
  g.playedMs = s.playedMs || 0;
  if (s.stats && s.stats.players?.length === g.players.length) g.stats = s.stats;
  g.resumed = true;
}

export function saveGame(g, meta) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, time: Date.now(), meta, game: serializeGame(g) }));
  } catch (e) { console.warn('Speichern fehlgeschlagen', e); }
}

export function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && s.v === 1 && s.game ? s : null;
  } catch (e) { return null; }
}

export function clearSave() { localStorage.removeItem(KEY); }

// Sitzung eines Online-Mitspielers (für den Wiederbeitritt)
export function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; }
}
export function setSession(s) { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); }
export function clearSession() { localStorage.removeItem(SESSION_KEY); }

export function randomToken() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timeAgo(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const h = Math.round(m / 60);
  if (h < 24) return `vor ${h} Std.`;
  return `vor ${Math.round(h / 24)} Tag(en)`;
}
