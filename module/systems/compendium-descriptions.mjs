import {cleanEquipmentDescription} from "./equipment-description.mjs";

const escape = value => value.replace(/[&<>"']/gu, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[c]);

// Remove the original stock notes, preserving any house rules added after them.
function cleanGeneralDescription(html, flags) {
  if (flags.talentoQi) {
    html = html
      .replace(/<p><strong>Categoria:<\/strong> [^<]*<strong>Caminho:<\/strong> [^<]*<\/p>/gu, "")
      .replace(/<p><strong>(?:Resolução|Pendente|Custo pendente — uso bloqueado):<\/strong>[^<]*<\/p>/gu, "");
  }
  const technique = flags.combatManualTechnique;
  if (technique) {
    const notes = [...(technique.sourceCorrections ?? []), ...(technique.manualResolution ?? [])];
    if (notes.length) {
      const paragraphs = notes.map(line => "<p>" + escape(line) + "</p>").join("");
      html = html.replace("<h3>Observações</h3>" + paragraphs, "");
    }
    if (["corte-de-papel", "laminas-de-vento"].includes(technique.id)) {
      html = html.replace("<th>Requisito do quadro</th><td>Citara</td>", "<th>Requisito do quadro</th><td>Leque</td>");
    } else if (technique.id === "tiro-de-advertencia") {
      html = html.replace("<th>Alcance</th><td>Toque</td>", "<th>Alcance</th><td>Alcance do arco utilizado.</td>");
    } else if (technique.id === "marca-do-cacador") {
      html = html.replace("<th>Alcance</th><td>Até 15 metros, Linha</td>", "<th>Alcance</th><td>Até 12 metros</td>");
    }
  }
  if (flags.backgroundFeature) {
    html = html.replace(/<p><em>Controle de uso: uma vez por (?:semana|mês)\. Reponha o uso manualmente quando esse período terminar no calendário da campanha\.<\/em><\/p>/gu, "");
  }
  if (flags.speciesContentVersion) {
    html = html.replace(" Suas características são recebidas pela progressão.", "")
      .replace("Características e escolhas são concedidas pela Progressão. ", "");
  }
  return html;
}

/** Only called for stock IDs. Compose with other migrations without replacing activities. */
export function prepareDescriptionUpdate(source, pack, previous = {}) {
  const flags = source.flags?.["Immortals-system"] ?? {};
  const clean = pack === "geral" ? cleanGeneralDescription : cleanEquipmentDescription;
  const patch = {...previous, _id: source._id ?? source.id};
  function revise(path, current) {
    const value = Object.hasOwn(patch, path) ? patch[path] : current;
    if (typeof value !== "string" || !value) return;
    const next = clean(value, flags);
    if (next !== value && next.trim()) patch[path] = next;
  }
  revise("system.description.value", source.system?.description?.value);
  for (const [key, activity] of Object.entries(source.system?.activities ?? {})) {
    if (!/^[A-Za-z0-9_-]{1,64}$/u.test(key) || ["constructor", "prototype", "__proto__"].includes(key)) continue;
    const prefix = "system.activities." + key + ".";
    revise(prefix + "description.value", activity.description?.value);
    if (flags.professionProduct) {
      revise(prefix + "name", activity.name);
      revise(prefix + "roll.name", activity.roll?.name);
      revise(prefix + "description.chatFlavor", activity.description?.chatFlavor);
    }
  }
  return Object.keys(patch).length > 1 ? patch : null;
}
