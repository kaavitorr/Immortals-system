/** Remove stock implementation notes from item and activity HTML without touching rule tables or links. */
export function cleanEquipmentDescription(html) {
  if (typeof html !== "string") return html;
  return html
    .replace(/(^| — )(Aplicar inscrição|Operar matriz) \(resolução manual\)$/u, "$1$2")
    .replace(/(^| — )Vincular aviso à alma \(manual\)$/u, "$1Vincular aviso à alma")
    .replace(/(^| — )Consumir pílula \(resolver efeito\)$/u, "$1Consumir pílula")
    .replace(/(^| — )Liberar explosão \(resultado pendente\)$/u, "$1Liberar explosão")
    .replace(/<p><strong>(?:Resolução|Pendente|Configuração pendente|Uso bloqueado — pendente):<\/strong>[^<]*<\/p>/gu, "")
    .replace(/<p data-profession-author-rules="2"><strong>Regras confirmadas:<\/strong>[^<]*<\/p>/gu, "")
    .replace(/<p>Efeito Pendente<\/p>\r?\n?/gu, "")
    .replaceAll('<p class="iw-recipe-note">O efeito desta matriz depende de definição do mestre; consulte a descrição antes da criação.</p>', "")
    .replaceAll(' <strong>Venda por unidade:</strong> não definida pela fonte.', "")
    .replaceAll('<p data-iw-recipe-pricing="2">Escolha o elemento para consultar o custo de criação e a venda.</p>', "")
    .replaceAll("<p>Escolha o elemento para ver os ingredientes desta receita.</p>", "<p>Os ingredientes e o custo variam conforme o elemento.</p>")
    .replaceAll("; gastos opcionais de energia são configurados no uso.</p>", ".</p>")
    .replaceAll(" Consulte o elemento e o reino nos detalhes deste item para verificar os requisitos de treinamentos e receitas.", "")
    .replaceAll("<p>Use Consumir núcleo somente quando uma regra exigir seu consumo. Cada uso remove uma unidade; possuir o núcleo não concede afinidade, transformação ou PEQ automaticamente.</p>", "")
    .replaceAll("O calendário desconta somente a Essência extra concedida, permitindo um último dia parcial.", "Somente a Essência extra é descontada da reserva, permitindo um último dia parcial.")
    .replaceAll(" Cristais com saldos diferentes devem ficar em itens separados.", "");
}
