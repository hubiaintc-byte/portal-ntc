"use client";

import { useMemo, useState, type Dispatch, type SetStateAction } from "react";

import {
  periodosDisponiveis,
  projecaoCaixa,
  saldoGeral,
  type ContaFin,
  type LinhaExtrato,
  type MovimentoFin,
} from "@ntc/lib";

import { navFinVisivel } from "@/lib/cms/navegacao";

import { excluirMovimentoFinAcao } from "../../acoesFinanceiro";
import type { PropsTelaFin } from "../ShellFinanceiro";
import { BuscaAba } from "../eventos/AbaReceitas";
import { ExclusaoLancamento } from "../eventos/ExclusaoLancamento";
import { GavetaConta } from "../receber/GavetaConta";
import { CORES_GRAFICO as C, Grafico } from "../ui/Grafico";
import { Icone } from "../ui/Icone";
import { Kpi } from "../ui/Kpi";
import { Selo } from "../ui/Selo";
import { dataCurta, moeda } from "../ui/formato";
import { CartoesContas } from "./CartoesContas";
import {
  algumFiltroCaixa,
  csvExtrato,
  FILTROS_CAIXA_INICIAIS,
  graficoSaldoMensal,
  linhasExtratoCaixa,
  naoClassificadas,
  NOME_CSV_EXTRATO,
  OPCOES_TIPO_MOV,
  resumoExtrato,
  rotuloSaldoExtrato,
  saldosCorridos,
  type FiltrosCaixa,
} from "./dadosCaixa";
import { GavetaMovimento } from "./GavetaMovimento";

/**
 * Caixa (`Views.caixa` do protótipo FIN-05, ambiente 05): contas e saldos,
 * projeção 30/60/90 dias, evolução do saldo, extrato unificado com filtros e
 * CSV, e as movimentações (transferência e avulso). Os cartões de conta usam
 * `saldosContas` (servidor, livro inteiro); o extrato e a projeção, o livro
 * recortado, que para quem vê o Caixa traz parcelas, títulos e movimentações.
 */

interface TelaCaixaProps extends PropsTelaFin {
  /** Filtros guardados no casco (o `UI.caixa` do protótipo vale para a sessão). */
  filtros: FiltrosCaixa;
  aoMudarFiltros: Dispatch<SetStateAction<FiltrosCaixa>>;
}

type ChaveSelect = "conta" | "periodo" | "tipoMov";

const DIAS = [30, 60, 90] as const;

export function TelaCaixa({
  livro,
  saldosContas,
  hojeISO,
  capacidades,
  acesso,
  irPara,
  avisar,
  filtros,
  aoMudarFiltros,
}: TelaCaixaProps) {
  const [movimento, setMovimento] = useState<{ m: MovimentoFin | null } | null>(null);
  const [conta, setConta] = useState<{ c: ContaFin | null } | null>(null);
  const [excluindo, setExcluindo] = useState<MovimentoFin | null>(null);
  const [limpezas, setLimpezas] = useState(0);

  const temEventos = navFinVisivel(acesso).includes("eventos");

  const linhas = useMemo(() => linhasExtratoCaixa(livro, filtros), [livro, filtros]);
  const resumo = resumoExtrato(livro, filtros, linhas);
  const corridos = saldosCorridos(resumo.saldoInicial, linhas);
  const saldoTotal = saldoGeral(livro);
  const proj = DIAS.map((d) => projecaoCaixa(livro, d, hojeISO));
  const p0 = proj[0]!;
  const grafico = useMemo(() => graficoSaldoMensal(livro), [livro]);
  const nNaoClass = naoClassificadas(livro).length;

  const defs: {
    chave: ChaveSelect;
    cap: string;
    todos: string;
    opcoes: readonly (readonly [string, string])[];
  }[] = [
    {
      chave: "conta",
      cap: "Conta",
      todos: "Todas as contas",
      opcoes: livro.contas.map((c) => [c.id, c.nome] as const),
    },
    {
      chave: "periodo",
      cap: "Período",
      todos: "Todo o período",
      opcoes: periodosDisponiveis(livro, hojeISO)
        .filter((p) => p.valor !== "all")
        .map((p) => [p.valor, p.rotulo] as const),
    },
    { chave: "tipoMov", cap: "Tipo", todos: "Todos os tipos", opcoes: OPCOES_TIPO_MOV },
  ];

  const mudar = (p: Partial<FiltrosCaixa>) => aoMudarFiltros((s) => ({ ...s, ...p }));
  const limpar = () => {
    aoMudarFiltros(FILTROS_CAIXA_INICIAIS);
    setLimpezas((x) => x + 1);
  };

  const nomeConta = (id: string) => livro.contas.find((c) => c.id === id)?.nome ?? "—";

  const exportarCsv = () => {
    const blob = new Blob([csvExtrato(livro.contas, linhas)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = NOME_CSV_EXTRATO;
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    avisar("Exportação gerada", `${linhas.length} linha(s)`);
  };

  const origem = (m: LinhaExtrato) => {
    if (m.eventoId)
      return temEventos ? (
        <button
          type="button"
          className="linkbtn lnk"
          onClick={() => irPara("eventos", { eventoId: m.eventoId })}
        >
          {m.eventoId}
        </button>
      ) : (
        <span className="strong">{m.eventoId}</span>
      );
    return m.transferencia ? <Selo cor="dourado">Interna</Selo> : <Selo>Corporativo</Selo>;
  };

  const abrirMovimento = (ref: string) => {
    const m = livro.movimentos.find((x) => x.id === ref);
    if (m) setMovimento({ m });
  };

  return (
    <>
      <div className="page-head">
        <div className="ph-text">
          <div className="eyebrow">Ambiente 05 · Disponibilidade financeira</div>
          <h1 className="page-title">Caixa</h1>
          <div className="page-sub">
            Contas, saldos, extrato unificado e projeção de disponibilidade. Lucro não é caixa.
          </div>
        </div>
        <div className="ph-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setConta({ c: null })}>
            <Icone nome="plus" tamanho="sm" />
            Nova conta
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setMovimento({ m: null })}
          >
            <Icone nome="flow" tamanho="sm" />
            Transferência / avulso
          </button>
        </div>
      </div>

      <div className="section-title">
        <h2>Contas financeiras</h2>
        <span className="st-line" />
        <span className="st-note">saldo = saldo inicial + movimentações</span>
      </div>
      <CartoesContas
        contas={livro.contas}
        saldosContas={saldosContas}
        saldoTotal={saldoTotal}
        aoEditar={(c) => setConta({ c })}
      />

      <div className="section-title">
        <h2>Projeção de disponibilidade</h2>
        <span className="st-line" />
        <span className="st-note">saldo atual + exigível a vencer − obrigações a vencer</span>
      </div>
      <div className="card kpi-group" style={{ marginBottom: 16 }}>
        <div className="kg-title">
          <div className="kg-name" style={{ color: "var(--azul)" }}>
            Projeção
          </div>
          <div className="kg-desc">
            Projeção aritmética sobre vencimentos futuros registrados.
            <br />
            Vencidos ficam de fora: {moeda(p0.entraVencido, false)} a receber e{" "}
            {moeda(p0.saiVencido, false)} a pagar.
            <br />
            Não considera atrasos históricos nem sazonalidade.
          </div>
        </div>
        <div className="kg-cells">
          <Kpi
            rotulo="Saldo atual"
            valor={saldoTotal}
            rodape={<span className="muted">todas as contas</span>}
            dica="Soma dos saldos de todas as contas financeiras."
          />
          {proj.map((p) => (
            <Kpi
              key={p.dias}
              rotulo={`Projeção ${p.dias} dias`}
              valor={p.projetado}
              rodape={
                <span className="muted">
                  +{moeda(p.entra, false)} a receber / −{moeda(p.sai, false)} a pagar
                </span>
              }
              destaque={p.projetado < 0 ? "vermelho" : undefined}
              dica={`Até ${dataCurta(p.limite)}. Considera apenas vencimentos futuros dentro da janela. Valores já vencidos (${moeda(p.entraVencido, false)} a receber e ${moeda(p.saiVencido, false)} a pagar) ficam de fora porque não têm data prevista de realização.`}
            />
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h3>Evolução do saldo consolidado</h3>
            <div className="ch-sub">Saldo acumulado ao fim de cada mês · todas as contas</div>
          </div>
        </div>
        <div className="card-body">
          {grafico.labels.length ? (
            <Grafico
              tipo="combo"
              dados={grafico}
              altura={220}
              cores={[C.azul3, C.azul]}
              rotulo="Evolução do saldo consolidado"
            />
          ) : (
            <div className="chart-box short" />
          )}
        </div>
      </div>

      {nNaoClass > 0 && (
        <div className="ctx-note gold" style={{ marginBottom: 16 }}>
          <Icone nome="alert" tamanho="sm" />
          <div>
            <b>{nNaoClass} movimentação(ões) de caixa sem classificação econômica.</b> São entradas
            ou saídas confirmadas no extrato que ainda não foram associadas a uma receita ou
            despesa. Elas afetam o saldo, mas <b>não</b> o resultado econômico, até serem
            identificadas.
          </div>
        </div>
      )}

      <div className="filterbar">
        <span className="fb-label">
          <Icone nome="filter" tamanho="xs" /> Recorte
        </span>
        {defs.map((d) => {
          const valor = filtros[d.chave] || "all";
          return (
            <div className="fsel" key={d.chave}>
              <span className="fcap">{d.cap}</span>
              <select
                className={valor !== "all" ? "set" : undefined}
                aria-label={d.cap}
                value={valor}
                onChange={(e) => mudar({ [d.chave]: e.target.value } as Partial<FiltrosCaixa>)}
              >
                <option value="all">{d.todos}</option>
                {d.opcoes.map(([v, rot]) => (
                  <option key={v} value={v}>
                    {rot}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        {algumFiltroCaixa(filtros) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={limpar}>
            <Icone nome="x" tamanho="xs" />
            Limpar
          </button>
        )}
        <span className="fb-spacer" />
        <BuscaAba
          key={limpezas}
          valor={filtros.q}
          aoMudar={(q) => mudar({ q })}
          placeholder="Buscar no extrato…"
        />
      </div>

      <div className="card">
        <div className="card-head" style={{ paddingBottom: 12 }}>
          <div>
            <h3 style={{ fontSize: 18 }}>Extrato unificado</h3>
            <div className="ch-sub">
              Recebimentos, pagamentos, transferências e avulsos — cada movimentação registrada uma
              única vez
            </div>
          </div>
          <div className="ch-right">
            <button type="button" className="btn btn-secondary btn-sm" onClick={exportarCsv}>
              <Icone nome="download" tamanho="sm" />
              Exportar CSV
            </button>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <div className="summary-box" style={{ marginBottom: 0 }}>
            <div className="cline">
              <span className="cl">Saldo inicial do recorte</span>
              <span className="cv num">{moeda(resumo.saldoInicial, false)}</span>
            </div>
            <div className="cline">
              <span className="cl">Entradas</span>
              <span className="cv num">{moeda(resumo.entradas, false)}</span>
            </div>
            <div className="cline">
              <span className="cl">Saídas</span>
              <span className="cv num">{moeda(0 - resumo.saidas, false)}</span>
            </div>
            <div className="cline">
              <span className="cl">
                Transferências internas <span className="muted">(efeito líquido)</span>
              </span>
              <span className="cv num">{moeda(resumo.efeitoTransferencias, false)}</span>
            </div>
            <div className="cline">
              <span className="cl">
                <b>Movimentação líquida</b>
              </span>
              <span className={`cv num${resumo.movimentacaoLiquida < 0 ? " neg" : ""}`}>
                <b>{moeda(resumo.movimentacaoLiquida, false)}</b>
              </span>
            </div>
            <div className="cline total">
              <span className="cl">Saldo final do recorte</span>
              <span className="cv num">{moeda(resumo.saldoFinal, false)}</span>
            </div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="t">
            <caption className="sr-only">Extrato unificado no recorte</caption>
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Movimentação</th>
                <th scope="col">Conta</th>
                <th scope="col">Origem</th>
                <th scope="col" className="r">
                  Entrada
                </th>
                <th scope="col" className="r">
                  Saída
                </th>
                <th scope="col" className="r">
                  {rotuloSaldoExtrato(filtros.tipoMov)}
                </th>
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.length ? (
                linhas.map((m, i) => (
                  <tr key={`${m.origem}:${m.id}`} className={m.transferencia ? "transf" : undefined}>
                    <td className="num">{dataCurta(m.data)}</td>
                    <td>
                      <div className="strong">{m.descricao}</div>
                      <div className="sub">
                        {m.tipo} · {m.ref}
                        {m.classificado === false && (
                          <>
                            {" · "}
                            <b className="a-identificar">a identificar</b>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="sub">{nomeConta(m.contaId)}</td>
                    <td>{origem(m)}</td>
                    <td className="r num">
                      {m.valor > 0 ? moeda(m.valor) : <span className="muted">—</span>}
                    </td>
                    <td className="r num">
                      {m.valor < 0 ? moeda(0 - m.valor) : <span className="muted">—</span>}
                    </td>
                    <td className="r num saldo">{moeda(corridos[i]!, false)}</td>
                    <td className="actions">
                      {m.origem === "movimento" && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon sm"
                          aria-label={`Editar ${m.ref}`}
                          onClick={() => abrirMovimento(m.ref)}
                        >
                          <Icone nome="edit" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8}>
                    <div className="empty" style={{ padding: 26 }}>
                      <p>Nenhuma movimentação neste recorte.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ctx-note gold" style={{ marginTop: 16 }}>
        <Icone nome="scale" tamanho="sm" />
        <div>
          <b>Transferência interna não gera receita nem despesa.</b> O valor sai de uma conta e
          entra em outra: aparece duas vezes no extrato, uma por conta, e o efeito sobre o saldo
          consolidado é exatamente zero ({moeda(resumo.efeitoTransferencias, false)} no recorte
          atual). Da mesma forma, <b>faturar não altera o caixa</b> e{" "}
          <b>incorrer uma despesa não altera o caixa</b> — só o recebimento e o pagamento o fazem.
        </div>
      </div>

      {movimento && (
        <GavetaMovimento
          movimento={movimento.m}
          livro={livro}
          hojeISO={hojeISO}
          podeExcluir={capacidades.excluirFinanceiro}
          aoSalvo={(titulo, descricao) => {
            setMovimento(null);
            avisar(titulo, descricao);
          }}
          aoExcluir={(m) => {
            setMovimento(null);
            setExcluindo(m);
          }}
          aoFechar={() => setMovimento(null)}
        />
      )}

      {conta && (
        <GavetaConta
          conta={conta.c}
          hojeISO={hojeISO}
          aoCriar={(_c, aviso) => {
            setConta(null);
            avisar(aviso.titulo, aviso.descricao);
          }}
          aoFechar={() => setConta(null)}
        />
      )}

      {excluindo && (
        <ExclusaoLancamento
          tipo="movimentação"
          rotulo={`${excluindo.id} · ${excluindo.descricao}`}
          excluir={() => excluirMovimentoFinAcao(excluindo.id)}
          avisar={avisar}
          aoFechar={() => setExcluindo(null)}
        />
      )}
    </>
  );
}
