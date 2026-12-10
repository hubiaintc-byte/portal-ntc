import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ehMolde2027, parsearFolderEvento } from "./parsearFolderEvento";

function fixture(slug: string): string[] {
  const bruto = readFileSync(join(__dirname, "__fixtures__", `${slug}.json`), "utf8");
  return (JSON.parse(bruto) as { paginas: string[] }).paginas;
}

const MOLDE_2026 = ["edutec-m01", "edutec-m02", "edutec-m04", "proge-m01", "proge-m03"] as const;
const MOLDE_2027 = ["agir-sicx", "agir-contratar"] as const;

describe("detecção do molde", () => {
  it("reconhece os folders de seminário nacional (2027)", () => {
    for (const slug of MOLDE_2027) expect(ehMolde2027(fixture(slug))).toBe(true);
  });

  it("não confunde os folders de módulo (2026) com o molde novo", () => {
    for (const slug of MOLDE_2026) expect(ehMolde2027(fixture(slug))).toBe(false);
  });

  it("entrada vazia não é molde 2027", () => {
    expect(ehMolde2027([])).toBe(false);
    expect(ehMolde2027(["", ""])).toBe(false);
  });
});

describe("capa (agir-sicx)", () => {
  const dados = parsearFolderEvento(fixture("agir-sicx"));

  it("nome limpo, sem a linha de modalidade nem o subtítulo", () => {
    expect(dados.nome).toBe("SICX e Compras Expressas");
  });

  it("modalidade, data e carga horária", () => {
    expect(dados.modalidade).toBe("online");
    expect(dados.dataInicioISO).toBe("2027-01-27");
    expect(dados.cargaHoraria).toBe("8 horas · quatro sessões");
  });

  it("eyebrow com sigla, tipo e ano do próprio folder", () => {
    expect(dados.eyebrow).toBe("AGIR · SEMINÁRIO NACIONAL · 2027");
  });

  it("resumo é o subtítulo da capa", () => {
    expect(dados.resumo).toBe(
      "Preparação, governança e segurança no novo ambiente das contratações públicas",
    );
  });
});

describe("capa (agir-contratar)", () => {
  const dados = parsearFolderEvento(fixture("agir-contratar"));

  it("nome, resumo e data", () => {
    expect(dados.nome).toBe("Contratar para Não Faltar");
    expect(dados.resumo).toBe("Planejamento, preços e segurança do abastecimento na saúde pública");
    expect(dados.dataInicioISO).toBe("2027-01-28");
    expect(dados.modalidade).toBe("online");
  });
});

describe("apresentação, objetivo e público (agir-sicx)", () => {
  const dados = parsearFolderEvento(fixture("agir-sicx"));

  it("sobre vem da Apresentação, sem o subtítulo nem o índice da página", () => {
    expect(dados.sobre[0]).toMatch(/^Entre a norma publicada e o sistema em funcionamento/);
    expect(dados.sobre.join(" ")).not.toContain("tempo de preparação.");
    expect(dados.sobre.join(" ")).not.toMatch(/O QUE VOCÊ|Objetivo e formato/);
    expect(dados.sobre.at(-1)).toMatch(/está em desenvolvimento\.$/);
  });

  it("objetivo é o parágrafo da seção, sem o subtítulo", () => {
    expect(dados.objetivo).toHaveLength(1);
    expect(dados.objetivo[0]).toMatch(/^Ao final, o participante é capaz de distinguir/);
    expect(dados.objetivo[0]).toMatch(/precisará tomar\.$/);
  });

  it("público-alvo a partir dos cartões numerados", () => {
    expect(dados.publicoAlvo).toEqual([
      "Secretários, dirigentes e autoridades competentes para decidir sobre a adesão",
      "Agentes de contratação, pregoeiros e equipes de compras e de catálogo",
      "Equipes de planejamento das contratações e de gestão de materiais",
      "Advogados públicos, procuradores e assessores jurídicos",
      "Equipes de tecnologia da informação envolvidas em integração de sistemas",
      "Controladores internos, auditores e integrantes de corregedoria",
    ]);
  });
});

describe("público (agir-contratar)", () => {
  it("sete cartões, sem o rodapé de contato", () => {
    const { publicoAlvo } = parsearFolderEvento(fixture("agir-contratar"));
    expect(publicoAlvo).toHaveLength(7);
    expect(publicoAlvo[0]).toBe("Dirigentes e equipes de assistência farmacêutica e de abastecimento");
    expect(publicoAlvo[6]).toBe("Controladores internos, auditores e integrantes de corregedoria");
  });
});

describe("diferenciais (agir-contratar)", () => {
  const { diferenciais } = parsearFolderEvento(fixture("agir-contratar"));

  it("destaques formativos e diferenciais institucionais", () => {
    expect(diferenciais).toHaveLength(15);
    expect(diferenciais.at(-1)?.descricao).toMatch(/data de corte declarada\.$/);
    for (const d of diferenciais) expect(d.descricao).not.toContain("contato@");
  });

  it("separa o título quando ele é um dos destaques da capa", () => {
    expect(diferenciais[0]).toEqual({
      titulo: "Consumo ajustado, e não compra repetida",
      descricao:
        "A demanda do exercício se estima pelo consumo corrigido, pela sazonalidade e pelo estoque de segurança da rede.",
    });
  });

  it("sem título conhecido, o texto vai inteiro na descrição", () => {
    const ciclo = diferenciais.find((d) => d.descricao.startsWith("Ciclo completo"));
    expect(ciclo?.titulo).toBe("");
  });
});

describe("palestrantes", () => {
  it("agir-sicx: nomes da capa, sem tratamento, com minicurrículo da página", () => {
    const { palestrantes } = parsearFolderEvento(fixture("agir-sicx"));
    expect(palestrantes.map((p) => p.nome)).toEqual([
      "José Anacleto Abduch Santos",
      "Benjamin Zymler",
      "Tatiana Camarão",
      "Karine Lílian de Sousa Costa Machado",
    ]);
    const jose = palestrantes[0];
    expect(jose?.minicurriculo).toMatch(/^Coordenação científica do seminário/);
    expect(jose?.minicurriculo).toContain("Doutor e mestre em Direito pela UFPR");
    expect(jose?.linhaTitulacao).toMatch(/^Doutor e mestre em Direito/);
    expect(palestrantes[3]?.minicurriculo).not.toMatch(/Composição confirmada/);
  });

  it("agir-contratar: a nota de curadoria não entra no último currículo", () => {
    const { palestrantes } = parsearFolderEvento(fixture("agir-contratar"));
    expect(palestrantes.map((p) => p.nome)).toEqual([
      "José Anacleto Abduch Santos",
      "Renato Fenili",
      "Maria José Sartório",
      "Licurgo Mourão",
    ]);
    const licurgo = palestrantes[3];
    expect(licurgo?.minicurriculo).toMatch(/pela USP\.$/);
    expect(licurgo?.minicurriculo).not.toContain("Indicação de curadoria");
    expect(palestrantes[2]?.linhaTitulacao).toMatch(/^Farmacêutica, mestre/);
  });
});

describe("programação", () => {
  it("agir-sicx: sessões com palestrante e tópicos", () => {
    const { programacao } = parsearFolderEvento(fixture("agir-sicx"));
    expect(programacao).toHaveLength(4);
    expect(programacao[0]).toEqual({
      horario: "Sessão 01",
      titulo: "Governança, controle e gestão de riscos de compras eletrônicas via SICX",
      nomePalestrante: "Benjamin Zymler",
      descricao:
        "Recebimento dos bens e serviços contratados: providências e cautelas · Riscos da compra eletrônica e os controles que os enfrentam · Regime sancionatório aplicável a fornecedores e prestadores",
    });
    expect(programacao[1]?.nomePalestrante).toBe("José Anacleto Abduch Santos");
    expect(programacao[3]?.titulo).toBe("O que ainda será construído: plataforma, regulamentação e etapas");
    expect(programacao[3]?.nomePalestrante).toBe("Karine Lílian de Sousa Costa Machado");
  });

  it("agir-contratar: tipo da sessão entra na descrição, tópicos de várias linhas", () => {
    const { programacao } = parsearFolderEvento(fixture("agir-contratar"));
    expect(programacao).toHaveLength(4);
    expect(programacao[0]?.horario).toBe("Sessão I");
    expect(programacao[0]?.titulo).toBe("Planejar para não faltar: demanda, consumo, estoque e calendário");
    expect(programacao[0]?.nomePalestrante).toBeNull();
    expect(programacao[0]?.descricao).toMatch(/^Palestra de abertura — Consumo histórico/);
    expect(programacao[1]?.descricao).toContain(
      "Descrição e padronização com CATMAT; apresentação, concentração, forma farmacêutica e unidade · ",
    );
    expect(programacao[1]?.descricao).toContain("PMVG — e propostas inexequíveis");
    expect(programacao[3]?.descricao).toMatch(/^Oficina aplicada — /);
    expect(programacao[3]?.descricao).toMatch(/prevenção da emergência recorrente$/);
  });
});

describe("o que você aprenderá", () => {
  it("agir-sicx: títulos das sessões e perguntas, inclusive a de duas linhas", () => {
    const { sessoesConteudo } = parsearFolderEvento(fixture("agir-sicx"));
    expect(sessoesConteudo).toHaveLength(4);
    expect(sessoesConteudo[0]?.titulo).toBe(
      "Governança, controle e gestão de riscos de compras eletrônicas via SICX",
    );
    for (const s of sessoesConteudo) expect(s.itens).toHaveLength(3);
    expect(sessoesConteudo[0]?.itens[2]).toMatch(/relacionadas às compras expressas\?$/);
    expect(sessoesConteudo[3]?.itens[0]).toMatch(/^O que é mais eficiente/);
  });

  it("agir-contratar: os resultados formativos não entram nas perguntas", () => {
    const { sessoesConteudo } = parsearFolderEvento(fixture("agir-contratar"));
    expect(sessoesConteudo.map((s) => s.titulo)).toEqual([
      "Planejar para não faltar: demanda, consumo, estoque e calendário",
      "Especificar e formar preços com segurança",
      "Escolher e instruir a estratégia de contratação",
      "Garantir a entrega: logística, recebimento, risco e controle",
    ]);
    expect(sessoesConteudo[3]?.itens.at(-1)).toBe(
      "Como se estrutura o recebimento com conferência de lote e rastreabilidade?",
    );
  });
});

describe("todas as fixtures 2027", () => {
  for (const slug of MOLDE_2027) {
    it(`${slug}: valor, replay e plataforma`, () => {
      const dados = parsearFolderEvento(fixture(slug));
      expect(dados.valor).toBe("R$ 1.670");
      expect(dados.replayDisponivel).toBe(true);
      expect(dados.prazoReplay).toContain("15 dias");
      expect(dados.plataforma).toBe("EventON NTC");
    });
  }
});
