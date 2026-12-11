/**
 * Parser do folder de evento no molde 2027 ("Seminário Nacional", 12 páginas,
 * primeira peça: os seminários do AGIR). Difere do molde "Nova Data" (2026)
 * nos títulos das páginas (Apresentação, Objetivo e formato, Coordenação
 * científica e palestrantes, Programação), na capa (marca do programa na
 * primeira linha, sem a linha "Trilha · Módulo") e na programação (sessões
 * sem horário). Mesma regra do parser de 2026: seção ausente ⇒ campo vazio,
 * nunca lança e nunca inventa conteúdo.
 */

import type {
  DadosFolderEvento,
  DiferencialFolder,
  ItemProgramacaoFolder,
  PalestranteFolder,
  SessaoConteudoFolder,
} from "./parsearFolderEvento";
import {
  chaveDeLinha,
  dataPtParaISO,
  ehLinhaMarcador,
  parsearPlataforma,
  parsearReplay,
  parsearValor,
} from "./parsearFolderEvento";
import { verticalDaCapa } from "./verticalFolder";

// ---- utilidades ----------------------------------------------------------

const CABECALHO_CORRIDO = "Inteligência institucional. Impacto real.";

/**
 * Linhas úteis: aparadas, sem vazias, sem o cabeçalho corrido da página e com
 * o rodapé de contato cortado (o unpdf o cola no fim da última linha:
 * "…corregedoria·contato@institutontc.com.br · (63) … 03 · 12").
 */
function linhasDe(pagina: string | undefined): string[] {
  return (pagina ?? "")
    .split("\n")
    .map((l) => l.replace(/·?\s*contato@institutontc\.com\.br.*$/, "").trim())
    .filter((l) => l.length > 0 && !l.includes(CABECALHO_CORRIDO));
}

/** Página cujo topo (6 primeiras linhas) tem um marcador que satisfaz o teste. */
function paginaDoMarcador(paginas: string[], teste: (chave: string) => boolean): number {
  return paginas.findIndex((pagina) =>
    pagina
      .split("\n")
      .slice(0, 6)
      .some((linha) => ehLinhaMarcador(linha) && teste(chaveDeLinha(linha))),
  );
}

/** Junta linhas quebradas pelo PDF, recolando a hifenização ("ex-" + "diretor"). */
function juntar(linhas: string[]): string {
  return linhas.reduce((acc, linha) => {
    if (acc.length === 0) return linha;
    if (/[a-zà-öø-ÿ]-$/.test(acc) && /^[a-zà-öø-ÿ]/.test(linha)) return `${acc}${linha}`;
    return `${acc} ${linha}`;
  }, "");
}

/** Agrupa linhas em sentenças (quebra quando a linha termina em pontuação final). */
function sentencas(linhas: string[]): string[] {
  const grupos: string[][] = [];
  let atual: string[] = [];
  for (const linha of linhas) {
    atual.push(linha);
    if (/[.!?]$/.test(linha)) {
      grupos.push(atual);
      atual = [];
    }
  }
  if (atual.length > 0) grupos.push(atual);
  return grupos.map(juntar);
}

const TRATAMENTO_RE = /^(?:Profa?\.|Prof\.ª|Min\.|Ministr[oa]|Dra?\.|Des\.|Cons\.)\s+/i;

/** Tira o tratamento do início do nome ("Min. Benjamin Zymler" → "Benjamin Zymler"). */
function semTratamento(nome: string): string {
  return nome.replace(TRATAMENTO_RE, "").trim();
}

/** Palavras do nome, minúsculas e sem acento, para comparar blocos quebrados. */
function palavras(texto: string): string[] {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/\s+/)
    .filter((p) => p.length > 0);
}

function mesmasPalavras(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i]);
}

/** "PALESTRA DE ABERTURA" → "Palestra de abertura". */
function emFrase(caixaAlta: string): string {
  const minusculo = caixaAlta.toLowerCase();
  return minusculo.charAt(0).toUpperCase() + minusculo.slice(1);
}

function capitalizar(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---- detecção ------------------------------------------------------------

/** true quando o folder segue o molde 2027 (tem Apresentação e não tem "Sobre este módulo"). */
export function ehMolde2027(paginas: string[]): boolean {
  return (
    paginaDoMarcador(paginas, (c) => c === "APRESENTACAO") >= 0 &&
    paginaDoMarcador(paginas, (c) => c.startsWith("SOBREESTEMODULO")) < 0
  );
}

// ---- capa ----------------------------------------------------------------

/**
 * Nome do evento pelo cabeçalho corrido das páginas internas
 * ("Inteligência institucional. Impacto real.<Nome> · <Seção>NTC GESTÃO…"),
 * que traz o nome numa linha só — na capa ele vem quebrado e colado ao subtítulo.
 */
function nomeDoCabecalho(paginas: string[]): string | null {
  for (const pagina of paginas.slice(1)) {
    const m = pagina.match(/Impacto real\.\s*([^·\n]+?)\s+·\s+[^·\n]*?NTC [A-ZÀ-Ü]/);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

/**
 * O tipo do evento vem na capa em letras espaçadas sem separação de palavras
 * ("S E M I N Á R I O N A C I O N A L"); a forma com espaços certos é
 * procurada nas páginas internas, onde aparece em caixa alta comum.
 */
function recomporTipo(despacado: string, paginas: string[]): string | null {
  if (despacado.length === 0) return null;
  const re = new RegExp(
    Array.from(despacado)
      .map(escaparRegex)
      .join("\\s?"),
  );
  const m = paginas.slice(1).join("\n").match(re);
  return m ? m[0].replace(/\s+/g, " ") : null;
}

function parsearCapa(paginas: string[]) {
  const linhas = linhasDe(paginas[0]);
  const idxData = linhas.findIndex((l) => chaveDeLinha(l) === "DATA");
  const limite = idxData >= 0 ? idxData : linhas.length;

  const idxModal = linhas.findIndex(
    (l, i) => i < limite && ehLinhaMarcador(l) && /ONLINE|HIBRID|PRESENCIAL/.test(chaveDeLinha(l)),
  );
  const chaveModal = idxModal >= 0 ? chaveDeLinha(linhas[idxModal] ?? "") : "";
  const modalidade: DadosFolderEvento["modalidade"] = chaveModal.includes("HIBRID")
    ? "hibrido"
    : chaveModal.includes("ONLINE")
      ? "online"
      : chaveModal.includes("PRESENCIAL")
        ? "presencial"
        : null;

  // Bloco entre a linha de modalidade e "DATA": nome + subtítulo.
  const bloco = idxModal >= 0 && idxData > idxModal + 1 ? juntar(linhas.slice(idxModal + 1, idxData)) : "";
  const nomeCabecalho = nomeDoCabecalho(paginas);
  let nome: string | null = bloco.length > 0 ? bloco : null;
  let resumo: string | null = null;
  if (nomeCabecalho) {
    nome = nomeCabecalho;
    if (bloco.startsWith(`${nomeCabecalho} `)) resumo = bloco.slice(nomeCabecalho.length).trim();
  }

  const dataInicioISO = idxData >= 0 ? dataPtParaISO(linhas[idxData + 1] ?? "") : null;
  const idxCarga = linhas.findIndex((l) => chaveDeLinha(l) === "CARGAHORARIA");
  const proxCarga = idxCarga >= 0 ? (linhas[idxCarga + 1] ?? "") : "";
  const cargaHoraria = proxCarga.length > 0 && !ehLinhaMarcador(proxCarga) ? proxCarga : null;

  // Eyebrow: sigla do programa (marca da capa, após "|") · tipo · ano.
  const marca = linhas.find((l) => l.includes("|")) ?? "";
  const sigla = (marca.split("|")[1] ?? "").replace(/\s/g, "");
  const tipo = recomporTipo(
    ((idxModal >= 0 ? linhas[idxModal] : "") ?? "").split("·")[0]?.replace(/\s/g, "") ?? "",
    paginas,
  );
  const ano = dataInicioISO?.slice(0, 4) ?? null;
  const eyebrow = sigla && tipo && ano ? `${sigla} · ${tipo} · ${ano}` : null;

  // Destaques da capa: títulos curtos que abrem os destaques formativos.
  const destaques: string[] = [];
  const idxDest = linhas.findIndex((l) => chaveDeLinha(l).startsWith("DESTAQUESDO"));
  for (let i = idxDest + 1; idxDest >= 0 && i < linhas.length; i++) {
    const m = (linhas[i] ?? "").match(/^\d{2}\s+(.+)$/);
    if (!m?.[1]) break;
    destaques.push(m[1].trim());
  }

  // Nomes completos dos palestrantes (na página interna vêm quebrados).
  const nomesPalestrantes: string[] = [];
  const idxPal = linhas.findIndex((l) => chaveDeLinha(l) === "PALESTRANTES");
  for (let i = idxPal + 1; idxPal >= 0 && i < linhas.length; i++) {
    const linha = linhas[i] ?? "";
    if (ehLinhaMarcador(linha) || linha.includes("·")) break;
    nomesPalestrantes.push(semTratamento(linha));
  }

  return { nome, resumo, modalidade, dataInicioISO, cargaHoraria, eyebrow, destaques, nomesPalestrantes };
}

// ---- apresentação, objetivo, público, diferenciais ------------------------

function parsearApresentacao(paginas: string[]): string[] {
  const linhas = linhasDe(paginas[paginaDoMarcador(paginas, (c) => c === "APRESENTACAO")]);
  const inicio = linhas.findIndex((l) => chaveDeLinha(l) === "APRESENTACAO");
  if (inicio < 0) return [];
  const fim = linhas.findIndex((l, i) => i > inicio && ehLinhaMarcador(l) && chaveDeLinha(l).startsWith("OQUEVOCE"));
  // inicio + 1 é o subtítulo editorial da página.
  const corpo = linhas.slice(inicio + 2, fim >= 0 ? fim : undefined).filter((l) => !ehLinhaMarcador(l));
  return sentencas(corpo);
}

function parsearObjetivoPublico(paginas: string[]): { objetivo: string[]; publicoAlvo: string[] } {
  const linhas = linhasDe(paginas[paginaDoMarcador(paginas, (c) => c.startsWith("OBJETIVOEFORMATO"))]);
  const idxObjetivo = linhas.findIndex((l) => chaveDeLinha(l) === "OBJETIVO");
  const idxFormato = linhas.findIndex((l) => chaveDeLinha(l) === "FORMATO");

  // idxObjetivo + 1 é o subtítulo ("Por que este seminário existe").
  const objetivo =
    idxObjetivo >= 0
      ? sentencas(
          linhas
            .slice(idxObjetivo + 2, idxFormato > idxObjetivo ? idxFormato : undefined)
            .filter((l) => !ehLinhaMarcador(l)),
        )
      : [];

  // Cartões numerados do público, colados pelo unpdf: "01Dirigentes e … 02Equipes …".
  const idxCartoes = linhas.findIndex((l, i) => i > idxFormato && /^\d{2}[A-ZÀ-Ü]/.test(l));
  const publicoAlvo =
    idxFormato >= 0 && idxCartoes >= 0
      ? juntar(linhas.slice(idxCartoes))
          .split(/(?:^|\s)\d{2}(?=[A-ZÀ-Ü])/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
      : [];

  return { objetivo, publicoAlvo };
}

function parsearDiferenciais(paginas: string[], destaques: string[]): DiferencialFolder[] {
  const linhas = linhasDe(paginas[paginaDoMarcador(paginas, (c) => c.startsWith("DESTAQUESFORMATIVOS"))]);
  const inicio = linhas.findIndex((l) => /^Destaques formativos$/i.test(l));
  if (inicio < 0) return [];
  const corpo = linhas
    .slice(inicio + 1)
    .filter((l) => !ehLinhaMarcador(l) && !/^Diferenciais institucionais$/i.test(l));

  // O título de cada item vem colado à descrição, sem pontuação. Só se separa
  // quando ele é um dos destaques listados na capa; senão vai tudo na descrição.
  return sentencas(corpo).map((texto) => {
    const titulo = destaques.find((d) => texto.startsWith(`${d} `));
    return titulo
      ? { titulo, descricao: capitalizar(texto.slice(titulo.length).trim()) }
      : { titulo: "", descricao: texto };
  });
}

// ---- palestrantes ----------------------------------------------------------

/** Linhas de largura de página (notas de curadoria), nunca de coluna de currículo. */
const LINHA_LARGA = 60;

function parsearPalestrantes(paginas: string[], nomes: string[]): PalestranteFolder[] {
  if (nomes.length === 0) return [];
  const linhas = linhasDe(
    paginas[paginaDoMarcador(paginas, (c) => c.startsWith("COORDENACAO") && c.includes("PALESTRANTES"))],
  );
  const pendentes = nomes.map((nome) => ({ nome, palavras: palavras(nome) }));
  const encontrados: { nome: string; bio: string[] }[] = [];
  let atual: { nome: string; bio: string[] } | null = null;

  /** Tenta casar um nome (quebrado em várias linhas) a partir da linha i; devolve quantas linhas consumiu. */
  function casarNome(i: number): { nome: string; linhas: number } | null {
    for (const p of pendentes) {
      const acumulado: string[] = [];
      for (let j = i; j < linhas.length; j++) {
        const linha = j === i ? semTratamento(linhas[j] ?? "") : (linhas[j] ?? "");
        acumulado.push(...palavras(linha));
        const prefixo = p.palavras.slice(0, acumulado.length);
        if (!mesmasPalavras(acumulado, prefixo)) break;
        if (acumulado.length === p.palavras.length) return { nome: p.nome, linhas: j - i + 1 };
      }
    }
    return null;
  }

  for (let i = 0; i < linhas.length; i++) {
    const casado = casarNome(i);
    if (casado) {
      atual = { nome: casado.nome, bio: [] };
      encontrados.push(atual);
      pendentes.splice(
        pendentes.findIndex((p) => p.nome === casado.nome),
        1,
      );
      i += casado.linhas - 1;
      continue;
    }
    const linha = linhas[i] ?? "";
    if (!atual || ehLinhaMarcador(linha)) continue;
    if (linha.length > LINHA_LARGA) {
      atual = null;
      continue;
    }
    atual.bio.push(linha);
  }

  return encontrados.map(({ nome, bio }) => {
    const partes = sentencas(bio);
    return {
      nome,
      // O 1º parágrafo descreve o papel no evento; a formação vem depois.
      linhaTitulacao: partes.slice(1).join(" "),
      minicurriculo: juntar(bio),
    };
  });
}

// ---- programação e "o que você aprenderá" ---------------------------------

function parsearProgramacao(paginas: string[], nomes: string[]): ItemProgramacaoFolder[] {
  const linhas = linhasDe(paginas[paginaDoMarcador(paginas, (c) => c === "PROGRAMACAO")]);
  const itens: ItemProgramacaoFolder[] = [];
  let atual: { horario: string; cabecalho: string[]; titulo: string[]; topicos: string[]; buffer: string[] } | null =
    null;
  let fase: "cabecalho" | "titulo" | "topicos" = "cabecalho";

  function descarregarTopico() {
    if (atual && atual.buffer.length > 0) atual.topicos.push(juntar(atual.buffer));
    if (atual) atual.buffer = [];
  }

  function fecharSessao() {
    if (!atual) return;
    descarregarTopico();
    const cabecalho = atual.cabecalho.join(" ");
    const nome = nomes.find((n) => mesmasPalavras(palavras(n), palavras(semTratamento(cabecalho))));
    const tipo = cabecalho.length > 0 && !nome ? emFrase(cabecalho) : null;
    const topicos = atual.topicos.join(" · ");
    const descricao = [tipo, topicos.length > 0 ? topicos : null].filter(Boolean).join(" — ");
    if (atual.titulo.length > 0) {
      itens.push({
        horario: atual.horario,
        titulo: juntar(atual.titulo),
        descricao: descricao.length > 0 ? descricao : null,
        nomePalestrante: nome ?? null,
      });
    }
    atual = null;
  }

  for (const linha of linhas) {
    const sessao = linha.match(/^Sess[ãa]o\s+(\S+)$/);
    if (sessao) {
      fecharSessao();
      atual = { horario: `Sessão ${sessao[1] ?? ""}`, cabecalho: [], titulo: [], topicos: [], buffer: [] };
      fase = "cabecalho";
      continue;
    }
    if (!atual) continue;
    // "·" sozinho fecha o tópico anterior (o unpdf às vezes o põe em linha própria).
    if (linha === "·") {
      descarregarTopico();
      continue;
    }
    if (ehLinhaMarcador(linha)) {
      if (fase === "cabecalho") atual.cabecalho.push(linha);
      continue;
    }
    if (fase === "cabecalho") {
      atual.titulo.push(linha);
      fase = "titulo";
      continue;
    }
    if (fase === "titulo" && /^[a-zà-öø-ÿ]/.test(linha)) {
      atual.titulo.push(linha);
      continue;
    }
    fase = "topicos";
    if (linha.endsWith("·")) {
      atual.buffer.push(linha.replace(/\s*·+$/, ""));
      descarregarTopico();
    } else {
      atual.buffer.push(linha);
    }
  }
  fecharSessao();
  return itens;
}

const SESSAO_APRENDERA_RE = /^S\s?E\s?S\s?S\s?[ÃA]\s?O\s*·?\s*(?:\d\s?\d)?\s*(.*)$/;

function parsearAprendera(paginas: string[], titulosProgramacao: string[]): SessaoConteudoFolder[] {
  const linhas = linhasDe(paginas[paginaDoMarcador(paginas, (c) => c.startsWith("OQUEVOCEAPRENDERA"))]);
  const sessoes: SessaoConteudoFolder[] = [];
  let atual: SessaoConteudoFolder | null = null;

  for (const linha of linhas) {
    const chave = chaveDeLinha(linha);
    if (ehLinhaMarcador(linha) && chave.startsWith("RESULTADOSFORMATIVOS")) break;
    if (chave.startsWith("SESSAO")) {
      atual = { titulo: (linha.match(SESSAO_APRENDERA_RE)?.[1] ?? "").trim(), itens: [] };
      sessoes.push(atual);
      continue;
    }
    if (!atual) continue;
    const item = linha.match(/^\d{2}\s+(.+)$/);
    if (item?.[1]) {
      atual.itens.push(item[1].trim());
    } else if (atual.itens.length > 0 && !ehLinhaMarcador(linha)) {
      const ultimo = atual.itens.length - 1;
      atual.itens[ultimo] = juntar([atual.itens[ultimo] ?? "", linha]);
    }
  }

  // Na linha "SESSÃO · NN" o título vem colado ao tipo ou ao palestrante; quando
  // a programação tem as mesmas sessões, o título limpo vem de lá.
  const usarProgramacao = titulosProgramacao.length === sessoes.length;
  return sessoes
    .map((s, i) => ({ ...s, titulo: usarProgramacao ? (titulosProgramacao[i] ?? s.titulo) : s.titulo }))
    .filter((s) => s.titulo.length > 0 || s.itens.length > 0);
}

// ---- entrada principal ----------------------------------------------------

export function parsearFolderEvento2027(paginas: string[]): DadosFolderEvento {
  const capa = parsearCapa(paginas);
  const { objetivo, publicoAlvo } = parsearObjetivoPublico(paginas);
  const programacao = parsearProgramacao(paginas, capa.nomesPalestrantes);
  const replay = parsearReplay(paginas);

  return {
    nome: capa.nome,
    eyebrow: capa.eyebrow,
    modalidade: capa.modalidade,
    resumo: capa.resumo,
    dataInicioISO: capa.dataInicioISO,
    cargaHoraria: capa.cargaHoraria,
    sobre: parsearApresentacao(paginas),
    publicoAlvo,
    objetivo,
    diferenciais: parsearDiferenciais(paginas, capa.destaques),
    palestrantes: parsearPalestrantes(paginas, capa.nomesPalestrantes),
    programacao,
    sessoesConteudo: parsearAprendera(
      paginas,
      programacao.map((p) => p.titulo),
    ),
    valor: parsearValor(paginas),
    replayDisponivel: replay.replayDisponivel,
    prazoReplay: replay.prazoReplay,
    plataforma: parsearPlataforma(paginas),
    vertical: paginas[0] !== undefined ? verticalDaCapa(paginas[0]) : null,
  };
}
