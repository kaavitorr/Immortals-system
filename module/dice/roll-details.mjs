export const COMPACT_ROLL_TEMPLATE = "systems/Immortals-system/templates/chat/parts/roll-compact.hbs";
const DETAILS_TEMPLATE = "systems/Immortals-system/templates/chat/parts/roll-details.hbs";
const requests = new WeakMap();

/** Read only evaluated values, including kept dice after advantage and rerolls. */
export function rollDetails(roll, { label, damage=false }={}) {
  const total = damage ? Math.max(0, roll.total) : roll.total;
  const faces = roll.dice.flatMap(die => die.results.map(r => ({
    value: r.result, die: "d" + die.faces, discarded: r.active === false || !!r.discarded || !!r.rerolled
  })));
  const part = { label, total, faces, formula: roll.formula.replace(/^\s*\+\s*/, "") };
  const equation = () => ({ ...part, equation: roll.result, rawTotal: roll.total, clamped: roll.total !== total });
  let dice = 0, modifier = 0, sign = 1;
  for ( const term of roll.terms ) {
    if ( term.operator === "+" ) continue;
    if ( term.operator === "-" ) {
      sign *= -1;
      continue;
    }
    if ( term.faces && Array.isArray(term.results) ) dice += sign * term.total;
    else if ( Number.isFinite(term.number) && !term.results ) modifier += sign * term.total;
    else return equation();
    sign = 1;
  }
  // Multiplication, pools and negative damage clamped to zero are not plain sums.
  if ( !faces.length || !Number.isFinite(dice + modifier) || Math.abs(dice + modifier - total) > 1e-8 ) return equation();
  return { ...part, split: true, dice, modifier: modifier > 0 ? "+" + modifier : String(modifier) };
}

function damageParts(system) {
  return system.getDisplayRolls().map(roll => {
    const type = roll.options.type;
    const config = CONFIG.DND5E.damageTypes[type] ?? CONFIG.DND5E.healingTypes[type];
    const label = config?.label || config?.labelShort || roll.options.flavor || (system.isHealing ? "Cura" : "Dano");
    return rollDetails(roll, { label, damage: true });
  });
}

/** A summary may have a narrower audience than its parent card. */
function sourceOf(popover) {
  const host = popover.closest(".chat-message[data-message-id]");
  const parent = game.messages.get(host?.dataset.messageId);
  if ( !parent?.visible || !parent.isContentVisible ) return null;
  const summary = popover.closest(".card-summary[data-message-id]");
  const message = summary ? game.messages.get(summary.dataset.messageId) : parent;
  if ( !message?.visible || !message.isContentVisible ) return null;
  if ( summary && (message.getOriginatingMessage?.()?.id !== parent.id) ) return null;
  const key = popover.dataset.immortalsRoll;
  if ( key === "damage" ) {
    if ( !message.system?.getDisplayRolls ) return null;
    return { message, source: message.rolls, damage: true };
  }
  if ( !/^\d+$/.test(key) ) return null;
  const source = message.rolls[Number(key)];
  return source ? { message, source } : null;
}

async function onBeforeToggle(event) {
  if ( event.newState !== "open" ) return;
  const popover = event.currentTarget;
  const request = sourceOf(popover);
  if ( !request ) {
    event.preventDefault();
    requests.delete(popover);
    popover.replaceChildren();
    return;
  }
  const { message, source, damage } = request;
  const previous = requests.get(popover);
  if ( (previous?.source === source) && (previous.message === message) ) return;
  requests.set(popover, request);
  popover.replaceChildren();
  try {
    const parts = damage ? damageParts(message.system) : [rollDetails(source)];
    const html = await foundry.applications.handlebars.renderTemplate(DETAILS_TEMPLATE, { parts });
    if ( requests.get(popover) !== request ) return;
    const current = sourceOf(popover);
    if ( !popover.isConnected || (current?.message !== message) || (current.source !== source) ) {
      requests.delete(popover);
      return;
    }
    popover.innerHTML = html;
  } catch (error) {
    if ( requests.get(popover) !== request ) return;
    requests.delete(popover);
    popover.textContent = "Falha ao exibir a rolagem. Abra novamente para tentar.";
    console.warn("Immortals | Falha ao exibir detalhes da rolagem.", error);
  }
}

export function bindRollBreakdown(popover) {
  const button = popover.previousElementSibling;
  if ( !button?.matches("button.dice-roll:not(:disabled)") ) return;
  button.popoverTargetElement = popover;
  // Both the card and each summary can render. Reusing the listener prevents duplicate processing.
  if ( popover.dataset.immortalsRoll ) popover.addEventListener("beforetoggle", onBeforeToggle);
}
