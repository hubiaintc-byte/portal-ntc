"use client";

import { useRef, useState } from "react";

import {
  LISTAS_FIN,
  nomeCentro,
  validarMovimento,
  type LivroFinanceiro,
  type MovimentoFin,
} from "@ntc/lib";

import { salvarMovimentoFinAcao } from "../../acoesFinanceiro";
import {
  CampoAreaTexto,
  CampoChips,
  CampoSelect,
  CampoTexto,
  Nota,
} from "../eventos/CamposWizard";
import { contasSelecionaveis, rotuloConta } from "../eventos/dadosLancamentos";
import { CampoDinheiro } from "../ui/CampoDinheiro";
import { Gaveta } from "../ui/Gaveta";
import { Historico } from "../ui/Historico";
import { Icone } from "../ui/Icone";
import {
  comValidade,
  ERRO_FORMATO_DINHEIRO,
  primeiroDinheiroInvalido,
  type ValidadeDinheiro,
} from "../ui/formato";
import {
  comTipoMovimento,
  dadosDoMovimento,
  descricaoMovimentoSalvo,
  formMovimento,
  type FormMovimento,
  type TipoMovimento,
} from "./dadosCaixa";

/**
 * Transferência entre contas ou entrada/saída avulsa (`openMovimentoDrawer`
 * do protótipo FIN-05). Destino só na transferência; classificação, centro e
 * categoria só no avulso. O valor aceita negativo no avulso (saída). Ao
 * editar, o Histórico e, só para administrador, o botão Excluir (a
 * confirmação fica com a tela).
 */

interface GavetaMovimentoProps {
  /** `null` = nova. */
  movimento: MovimentoFin | null;
  livro: LivroFinanceiro;
  hojeISO: string;
  /** Administrador: mostra "Excluir" ao editar. */
  podeExcluir: boolean;
  aoSalvo: (titulo: string, descricao: string) => void;
  aoExcluir: (m: MovimentoFin) => void;
  aoFechar: () => void;
}

const TIPOS = [
  { valor: "Transferência", rotulo: "Transferência entre contas" },
  { valor: "Ajuste/avulso", rotulo: "Entrada/saída avulsa" },
] as const;

const CLASSIFICACAO = [
  { valor: "false", rotulo: "A identificar" },
  { valor: "true", rotulo: "Classificada" },
] as const;

const CENTROS = LISTAS_FIN.centrosCusto.map((c) => c.cod);
const rotuloCentro = (cod: string) => `${cod} · ${nomeCentro(cod)}`;

const ROTULOS_HISTORICO: Record<string, string> = {
  tipo: "Tipo de movimentação",
  data: "Data",
  valor: "Valor",
  conta: "Conta de origem",
  contaDestino: "Conta de destino",
  descricao: "Descrição",
  classificado: "Classificação econômica",
  centroCusto: "Centro de custo",
  categoria: "Categoria",
  observacao: "Observação",
};

export function GavetaMovimento({
  movimento: m,
  livro,
  hojeISO,
  podeExcluir,
  aoSalvo,
  aoExcluir,
  aoFechar,
}: GavetaMovimentoProps) {
  const [f, setF] = useState<FormMovimento>(() => formMovimento(m, livro.contas, hojeISO));
  const [erro, setErro] = useState<{ campo: string; texto: string } | null>(null);
  const [validade, setValidade] = useState<ValidadeDinheiro>({});
  const [salvando, setSalvando] = useState(false);
  const corpo = useRef<HTMLDivElement>(null);

  const transferencia = f.tipo === "Transferência";

  const mudar =
    <K extends keyof FormMovimento>(k: K) =>
    (v: FormMovimento[K]) => {
      setF((x) => ({ ...x, [k]: v }));
      if (erro?.campo === k) setErro(null);
    };
  const erroDe = (campo: string) => (erro?.campo === campo ? erro.texto : undefined);

  const mostrarErro = (campo: string, texto: string) => {
    const visivel = !!campo && corpo.current?.querySelector(`#f_${campo}`) !== null;
    setErro({ campo: visivel ? campo : "", texto });
    window.setTimeout(() => corpo.current?.querySelector<HTMLElement>(`#f_${campo}`)?.focus(), 0);
  };

  const salvar = async () => {
    if (salvando) return;
    if (primeiroDinheiroInvalido(validade, ["valor"])) return mostrarErro("valor", ERRO_FORMATO_DINHEIRO);
    const dados = dadosDoMovimento(f);
    const v = validarMovimento(dados, livro, m?.id ?? null);
    if (!v.ok) return mostrarErro(v.campo, v.erro);
    setSalvando(true);
    try {
      const res = await salvarMovimentoFinAcao(m?.id ?? null, dados);
      if (res.ok)
        aoSalvo(
          m ? "Movimentação atualizada" : "Movimentação registrada",
          descricaoMovimentoSalvo(res.id, dados),
        );
      else mostrarErro(res.campo ?? "", res.erro);
    } catch {
      setErro({ campo: "", texto: "Não foi possível salvar. Tente de novo." });
    } finally {
      setSalvando(false);
    }
  };

  const opcoesConta = (atual: string) => contasSelecionaveis(livro.contas, atual);
  const rotulos = new Map(livro.contas.map((c) => [c.id, rotuloConta(c)]));
  const rotuloDeConta = (id: string) => rotulos.get(id) ?? id;

  const rodape = (
    <>
      {m && podeExcluir && (
        <button type="button" className="btn btn-danger-ghost" onClick={() => aoExcluir(m)}>
          <Icone nome="trash" tamanho="sm" />
          Excluir
        </button>
      )}
      <span className="spacer" />
      <button type="button" className="btn btn-secondary" onClick={aoFechar}>
        Cancelar
      </button>
      <button
        type="button"
        className="btn btn-primary"
        disabled={salvando}
        onClick={() => void salvar()}
      >
        <Icone nome="check" tamanho="sm" />
        {m ? "Salvar alterações" : "Registrar movimentação"}
      </button>
    </>
  );

  return (
    <Gaveta
      titulo={m ? "Editar movimentação" : "Nova movimentação"}
      eyebrow={`Caixa · Movimentações${m ? ` · ${m.id}` : ""}`}
      aoFechar={aoFechar}
      rodape={rodape}
    >
      <div
        ref={corpo}
        className="form"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void salvar();
        }}
      >
        {erro && !erro.campo && (
          <div className="form-error" role="alert">
            <Icone nome="alert" tamanho="sm" />
            {erro.texto}
          </div>
        )}
        <CampoChips
          campo="tipo"
          rotulo="Tipo de movimentação"
          obrigatorio
          opcoes={TIPOS}
          valor={f.tipo}
          aoMudar={(v) => {
            setF((x) => comTipoMovimento(x, v as TipoMovimento));
            if (erro?.campo === "tipo" || erro?.campo === "contaDestinoId") setErro(null);
          }}
          erro={erroDe("tipo")}
        />
        <Nota>
          {transferencia ? (
            <>
              <b>Transferência interna não gera receita nem despesa.</b> O valor sai de uma conta e
              entra em outra; o efeito sobre o caixa consolidado é zero.
            </>
          ) : (
            <>
              Movimentação de caixa <b>sem fato econômico classificado</b>. Use valor positivo para
              entrada e negativo para saída. O lançamento fica marcado como pendente de
              identificação até ser classificado.
            </>
          )}
        </Nota>
        <CampoTexto
          campo="data"
          rotulo="Data"
          span={3}
          obrigatorio
          tipo="date"
          valor={f.data}
          aoMudar={mudar("data")}
          erro={erroDe("data")}
        />
        <CampoDinheiro
          id="f_valor"
          rotulo="Valor"
          span={3}
          obrigatorio
          comSinal={!transferencia}
          valor={f.valor}
          aoMudar={mudar("valor")}
          aoMudarValidade={(ok) => setValidade((v) => comValidade(v, "valor", ok))}
          erro={erroDe("valor")}
        />
        <CampoSelect
          campo="contaId"
          rotulo="Conta de origem"
          span={3}
          obrigatorio
          opcoes={opcoesConta(f.contaId).map((c) => c.id)}
          rotuloDe={rotuloDeConta}
          valor={f.contaId}
          aoMudar={mudar("contaId")}
          erro={erroDe("contaId")}
        />
        {transferencia && (
          <CampoSelect
            campo="contaDestinoId"
            rotulo="Conta de destino"
            span={3}
            obrigatorio
            opcoes={opcoesConta(f.contaDestinoId).map((c) => c.id)}
            rotuloDe={rotuloDeConta}
            valor={f.contaDestinoId}
            aoMudar={mudar("contaDestinoId")}
            erro={erroDe("contaDestinoId")}
          />
        )}
        <CampoTexto
          campo="descricao"
          rotulo="Descrição"
          obrigatorio
          valor={f.descricao}
          aoMudar={mudar("descricao")}
          erro={erroDe("descricao")}
        />
        {!transferencia && (
          <>
            <CampoChips
              campo="classificado"
              rotulo="Classificação econômica"
              opcoes={CLASSIFICACAO}
              valor={String(f.classificado)}
              aoMudar={(v) => mudar("classificado")(v === "true")}
              erro={erroDe("classificado")}
            />
            <CampoSelect
              campo="centroCusto"
              rotulo="Centro de custo"
              span={3}
              opcional
              opcoes={CENTROS}
              rotuloDe={rotuloCentro}
              valor={f.centroCusto}
              aoMudar={mudar("centroCusto")}
              erro={erroDe("centroCusto")}
            />
            <CampoTexto
              campo="categoria"
              rotulo="Categoria"
              span={3}
              opcional
              valor={f.categoria}
              aoMudar={mudar("categoria")}
              erro={erroDe("categoria")}
            />
          </>
        )}
        <CampoAreaTexto
          campo="observacao"
          rotulo="Observação"
          opcional
          valor={f.observacao}
          aoMudar={mudar("observacao")}
          erro={erroDe("observacao")}
        />
        {m && (
          <Historico
            key={m.id}
            slug="fin-movimentos"
            id={m.id}
            rotulos={ROTULOS_HISTORICO}
            camposDinheiro={["valor"]}
          />
        )}
      </div>
    </Gaveta>
  );
}
