"use client";

import type { ContaFin, SaldoContaResumo } from "@ntc/lib";

import { listaContas } from "../receber/dadosReceber";
import { Icone } from "../ui/Icone";
import { inteiro, moeda } from "../ui/formato";

/**
 * "Contas financeiras" do Caixa (`Views.caixa`): um cartão por conta (saldo,
 * saldo inicial, entradas, saídas, tipo · banco, "Editar") e o cartão
 * "Saldo consolidado". Os números vêm de `saldosContas`, calculados no
 * servidor sobre o livro inteiro (R11). Conta inativa esmaecida (`off`).
 */

interface CartoesContasProps {
  contas: readonly ContaFin[];
  saldosContas: readonly SaldoContaResumo[];
  /** `saldoGeral` do livro. */
  saldoTotal: number;
  aoEditar: (c: ContaFin) => void;
}

export function CartoesContas({ contas, saldosContas, saldoTotal, aoEditar }: CartoesContasProps) {
  const { linhas, saldoInicial: iniTotal } = listaContas(contas, saldosContas);
  return (
    <div className="acc-grid" style={{ marginBottom: 16 }}>
      {linhas.map((a) => (
        <div className={`acc${a.conta.ativa === false ? " off" : ""}`} key={a.conta.id}>
          <div className="acc-h">
            <Icone nome="wallet" tamanho="sm" />
            <b>{a.conta.nome}</b>
          </div>
          <div className={`acc-v${a.saldo < 0 ? " neg" : ""}`}>{moeda(a.saldo, false)}</div>
          <div className="acc-l">
            <span>Saldo inicial</span>
            <span className="num">{moeda(a.conta.saldoInicial, false)}</span>
          </div>
          <div className="acc-l">
            <span>Entradas</span>
            <span className="num">{moeda(a.entradas, false)}</span>
          </div>
          <div className="acc-l">
            <span>Saídas</span>
            <span className="num">{moeda(0 - a.saidas, false)}</span>
          </div>
          <div className="acc-l acc-rodape">
            <span>
              {a.conta.tipo}
              {a.conta.banco ? ` · ${a.conta.banco}` : ""}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => aoEditar(a.conta)}>
              Editar<span className="sr-only"> {a.conta.nome}</span>
            </button>
          </div>
        </div>
      ))}
      <div className="acc acc-consolidado">
        <div className="acc-h">
          <Icone nome="scale" tamanho="sm" />
          <b>Saldo consolidado</b>
        </div>
        <div className={`acc-v${saldoTotal < 0 ? " neg" : ""}`}>{moeda(saldoTotal, false)}</div>
        <div className="acc-l">
          <span>Saldo inicial consolidado</span>
          <span className="num">{moeda(iniTotal, false)}</span>
        </div>
        <div className="acc-l">
          <span>Movimentação acumulada</span>
          <span className="num">{moeda(saldoTotal - iniTotal, false)}</span>
        </div>
        <div className="acc-l">
          <span>Contas ativas</span>
          <span className="num">{inteiro(contas.filter((c) => c.ativa !== false).length)}</span>
        </div>
      </div>
    </div>
  );
}
