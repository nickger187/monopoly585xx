// Formular für die Hausregeln – im lokalen Startbildschirm und in der Online-Lobby
import { DEFAULT_RULES, RULE_TOGGLES, START_MONEY_OPTIONS, TIME_LIMIT_OPTIONS, TURN_TIME_OPTIONS, AI_STYLE_OPTIONS, QUICK_DEAL_OPTIONS, rulesSummary } from './data.js';

const KEY = 'stadtbaron-rules';

export function loadRules() {
  try { return { ...DEFAULT_RULES, ...(JSON.parse(localStorage.getItem(KEY) || '{}')) }; } catch (e) { return { ...DEFAULT_RULES }; }
}
export function storeRules(r) { localStorage.setItem(KEY, JSON.stringify(r)); }

// editable = false: nur anzeigen (Mitspieler in der Lobby)
export function rulesFormHTML(r, editable = true, open = false) {
  const active = rulesSummary(r);
  const dis = editable ? '' : 'disabled';
  return `<details class="house-rules" ${open ? 'open' : ''}>
    <summary>📜 Hausregeln <small>${active.length ? active.join(' · ') : 'keine – klassische Regeln'}</small></summary>
    <div class="hr-body">
      ${RULE_TOGGLES.map((t) => `<label class="hr-row"><input type="checkbox" data-rule="${t.key}" ${r[t.key] ? 'checked' : ''} ${dis}/>
        <span><b>${t.label}</b><small>${t.desc}</small></span></label>`).join('')}
      <div class="hr-sel">
        <label title="Hausregel „Schnellstart“: Anteil der Grundstücke, die zu Beginn verteilt werden">⚡ Verteilen <select data-rule="quickDealPct" ${dis}>${QUICK_DEAL_OPTIONS.map((v) => `<option value="${v}" ${(r.quickDealPct || 100) === v ? 'selected' : ''}>${v} %</option>`).join('')}</select></label>
        <label>💶 Startgeld <select data-rule="startMoney" ${dis}>${START_MONEY_OPTIONS.map((v) => `<option value="${v}" ${r.startMoney === v ? 'selected' : ''}>${v} €</option>`).join('')}</select></label>
        <label>⏱ Zeitlimit <select data-rule="timeLimit" ${dis}>${TIME_LIMIT_OPTIONS.map((v) => `<option value="${v}" ${r.timeLimit === v ? 'selected' : ''}>${v ? `${v} Min.` : 'ohne'}</option>`).join('')}</select></label>
        <label>🤖 Computer <select data-rule="aiStyle" ${dis}>${AI_STYLE_OPTIONS.map(([v, l]) => `<option value="${v}" ${r.aiStyle === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>⏳ Zugzeit <select data-rule="turnTime" ${dis}>${TURN_TIME_OPTIONS.map((v) => `<option value="${v}" ${r.turnTime === v ? 'selected' : ''}>${v ? `${v} s` : 'unbegrenzt'}</option>`).join('')}</select></label>
      </div>
      <small class="hr-note">Mit Zeitlimit gewinnt nach Ablauf, wer das größte Vermögen hat (Bargeld + Grundstücke + Gebäude).
        „⚡ Verteilen“ legt beim Schnellstart fest, wie viel Prozent der Grundstücke zu Beginn verteilt werden; der Rest kann ganz normal gekauft werden.
        Mit Zugzeit spielt nach Ablauf der Computer den Zug zu Ende (würfeln, nicht kaufen, Zug beenden); Antworten auf Handel und Gebote haben dieselbe Frist.
        Computer-Spielstil: vorsichtig = hohe Geldreserve, handelt selten und nur mit klarem Vorteil; aggressiv = kauft, baut und bietet viel, schlägt oft Tauschgeschäfte vor.</small>
    </div>
  </details>`;
}

export function bindRulesForm(root, r, onChange) {
  const box = root.querySelector('.house-rules');
  if (!box) return;
  box.querySelectorAll('[data-rule]').forEach((el) => {
    el.onchange = () => {
      const k = el.dataset.rule;
      r[k] = el.type === 'checkbox' ? el.checked : (isNaN(+el.value) ? el.value : +el.value);
      // Sich ausschließende Regeln (z. B. „Keine Versteigerungen“ und „Immer versteigern“)
      const t = RULE_TOGGLES.find((x) => x.key === k);
      if (t && t.off && r[k]) {
        r[t.off] = false;
        const other = box.querySelector(`[data-rule="${t.off}"]`);
        if (other) other.checked = false;
      }
      storeRules(r);
      const sum = rulesSummary(r);
      box.querySelector('summary small').textContent = sum.length ? sum.join(' · ') : 'keine – klassische Regeln';
      if (onChange) onChange(r);
    };
  });
}
