"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type {
  CardCorpoDocenteResumo,
  ConteudoCmsDetalhe,
  ConteudoCmsResumo,
  EventoCmsDetalhe,
  EventoCmsResumo,
  ResumoLeadsCms,
  PalestranteCmsDetalhe,
  PalestranteCmsResumo,
} from "@/lib/cms/painelCms";

import { mostraModuloCrm, mostraModuloFinanceiro, navSiteVisivel, telaInicialSite, type TelaIdSite } from "@/lib/cms/navegacao";
import type { UsuarioGestaoResumo } from "@/lib/cms/painelCmsUsuarios";
import type { AcessoPainel, CapacidadesPainel } from "@/lib/cms/telas";
import type { AreaOpcao, ModuloCrmResumo, ProgramaCrmResumo } from "@/lib/cms/catalogoCrm";

import {
  carregarAreas,
  carregarConteudo,
  carregarCorpoDocente,
  carregarEvento,
  criarEventoEmBranco,
  carregarOpcoesPalestrante,
  carregarPalestrante,
  carregarUsuarios,
} from "./acoes";
import { PainelCatalogo } from "./PainelCatalogo";
import { ShellPainel, type GrupoNav } from "./shell/ShellPainel";
import { TelaDashboard } from "./TelaDashboard";
import { TelaCorpoDocente } from "./TelaCorpoDocente";
import { TelaHome } from "./TelaHome";
import { TelaPalestrantes } from "./TelaPalestrantes";
import { TelaEventos } from "./TelaEventos";
import { TelaConteudos } from "./TelaConteudos";
import { TelaConfiguracoes } from "./TelaConfiguracoes";
import { TelaUsuarios } from "./TelaUsuarios";
import { DetalheConteudo } from "./DetalheConteudo";
import { DetalheEvento } from "./DetalheEvento";
import { DetalhePalestrante } from "./DetalhePalestrante";
import { FormPalestrante } from "./FormPalestrante";

/**
 * Casco do Painel Admin (sidebar Oxford + topbar + conteúdo).
 *
 * Estado de navegação client-side; os DADOS são reais, lidos server-side na
 * page.tsx (Local API do Payload, somente leitura) e recebidos por props.
 */

interface ShellCmsProps {
  /** Usuário autenticado (rodapé da sidebar + guarda do item "Usuários"). */
  usuario: { nome: string; email: string; id: string };
  /** Telas da pessoa: decidem o menu, a tela inicial e o seletor de módulo. */
  acesso: AcessoPainel;
  /**
   * O que este usuário pode escrever, calculado no servidor (page.tsx) por
   * `capacidadesDoAcesso`. Só decide quais controles aparecem — a guarda de
   * cada Server Action continua sendo a barreira real.
   */
  capacidades: CapacidadesPainel;
  eventos: EventoCmsResumo[];
  palestrantes: PalestranteCmsResumo[];
  resumoLeads: ResumoLeadsCms;
  conteudos: ConteudoCmsResumo[];
  eventosHomeIds: string[];
  /** Catálogo (telas Programas e Módulos) — vazio sem as telas. */
  programas: ProgramaCrmResumo[];
  modulos: ModuloCrmResumo[];
  areasCatalogo: AreaOpcao[];
  erroLeitura: boolean;
}

type TelaId = TelaIdSite;

interface ItemNav {
  id: TelaId;
  rotulo: string;
  icone: React.ReactNode;
}

/* Ícones lineares funcionais, peso 1.5 (CLAUDE.md §3). */
const Ico = {
  painel: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="3" width="7" height="9" />
      <rect x="14" y="3" width="7" height="5" />
      <rect x="14" y="12" width="7" height="9" />
      <rect x="3" y="16" width="7" height="5" />
    </svg>
  ),
  palestrantes: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5" />
      <path d="M16 4.5a3.2 3.2 0 0 1 0 6.4" />
      <path d="M17 14.8c2.4.6 4 2.6 4 5.2" />
    </svg>
  ),
  corpoDocente: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h10" />
      <path d="M18 15v6M15 18h6" />
    </svg>
  ),
  eventos: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="16" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
    </svg>
  ),
  conteudos: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4" />
      <path d="M9 12h7M9 16h7" />
    </svg>
  ),
  programas: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3 2 8l10 5 10-5z" /><path d="m6 10.5 6 3 6-3" />
    </svg>
  ),
  modulos: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="4" /><rect x="3" y="10" width="18" height="4" /><rect x="3" y="16" width="18" height="4" />
    </svg>
  ),
  home: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 11 12 4l8 7" />
      <path d="M6 10v10h12V10" />
      <path d="M10 20v-6h4v6" />
    </svg>
  ),
  config: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" />
    </svg>
  ),
  usuarios: (
    <svg className="pcms-nav__ico" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="8.5" cy="7.5" r="3" />
      <path d="M2.5 19.5c0-3.1 2.4-5.5 6-5.5s6 2.4 6 5.5" />
      <circle cx="17" cy="8.5" r="2.4" />
      <path d="M15.8 14.3c2.6.4 4.7 2.3 4.7 5.2" />
    </svg>
  ),
};

const NAV_PRINCIPAL: ItemNav[] = [
  { id: "dashboard", rotulo: "Painel", icone: Ico.painel },
  { id: "palestrantes", rotulo: "Palestrantes", icone: Ico.palestrantes },
  { id: "corpo-docente", rotulo: "Corpo Docente", icone: Ico.corpoDocente },
  { id: "eventos", rotulo: "Eventos", icone: Ico.eventos },
  { id: "programas", rotulo: "Programas", icone: Ico.programas },
  { id: "modulos", rotulo: "Módulos", icone: Ico.modulos },
  { id: "conteudos", rotulo: "Conteúdos", icone: Ico.conteudos },
  { id: "home", rotulo: "Home", icone: Ico.home },
];

const CRUMB: Record<TelaId, string> = {
  dashboard: "Painel",
  palestrantes: "Editorial · Palestrantes",
  "corpo-docente": "Editorial · Corpo Docente",
  eventos: "Editorial · Eventos",
  programas: "Editorial · Programas",
  modulos: "Editorial · Módulos",
  conteudos: "Editorial · Conteúdos",
  home: "Editorial · Home",
  config: "Sistema · Configurações",
  usuarios: "Sistema · Usuários",
};

export function ShellCms({
  usuario,
  acesso,
  capacidades,
  eventos,
  palestrantes,
  resumoLeads,
  conteudos,
  eventosHomeIds,
  programas,
  modulos,
  areasCatalogo,
  erroLeitura,
}: ShellCmsProps) {
  const [tela, setTela] = useState<TelaId>(() => telaInicialSite(acesso));
  /** Sobe a cada clique na sidebar: remonta o catálogo e fecha o detalhe dele. */
  const [navegacoes, setNavegacoes] = useState(0);
  const [eventoDet, setEventoDet] = useState<EventoCmsDetalhe | null>(null);
  // true ⇒ o detalhe abre direto em edição (revisão pós-importação de PDF).
  const [eventoEmEdicao, setEventoEmEdicao] = useState(false);
  const [palestranteDet, setPalestranteDet] = useState<PalestranteCmsDetalhe | null>(null);
  const [conteudoDet, setConteudoDet] = useState<ConteudoCmsDetalhe | null>(null);
  const [criandoConteudo, setCriandoConteudo] = useState(false);
  const [criandoEvento, setCriandoEvento] = useState(false);
  const [erroNovoEvento, setErroNovoEvento] = useState<string | null>(null);
  const [areas, setAreas] = useState<{ id: string; nome: string }[]>([]);
  const [criandoPalestrante, setCriandoPalestrante] = useState(false);
  const [opcoesPalestrante, setOpcoesPalestrante] = useState<
    Awaited<ReturnType<typeof carregarOpcoesPalestrante>>
  >({ areas: [], programas: [] });
  const [carregando, iniciarCarga] = useTransition();
  const router = useRouter();
  // Mensagem do fluxo de palestrante mostrada na lista (falha ao abrir o
  // formulário, ou "salvo, mas não deu para reler").
  const [avisoPalestrante, setAvisoPalestrante] = useState<{ erro: boolean; texto: string } | null>(null);
  const [avisoEvento, setAvisoEvento] = useState<string | null>(null);

  const ehAdministrador = capacidades.gerirUsuarios;

  // Lista de usuários NUNCA vem no payload inicial da page.tsx (evitaria
  // enviar dados de gestão de usuários a quem não é administrador) — carrega
  // sob demanda quando a tela "Usuários" é aberta pela primeira vez.
  const [usuarios, setUsuarios] = useState<UsuarioGestaoResumo[]>([]);
  const [usuariosCarregados, setUsuariosCarregados] = useState(false);
  const [carregandoUsuarios, iniciarCargaUsuarios] = useTransition();

  function abrirUsuarios() {
    if (usuariosCarregados) return;
    iniciarCargaUsuarios(async () => {
      const lista = await carregarUsuarios();
      setUsuarios(lista);
      setUsuariosCarregados(true);
    });
  }

  // Cards do Corpo Docente: lidos ao abrir a tela (e a cada reabertura, para
  // não mostrar ordem velha depois de editar um palestrante).
  const [cardsCorpo, setCardsCorpo] = useState<CardCorpoDocenteResumo[] | null>(null);
  const [erroCorpo, setErroCorpo] = useState<string | null>(null);
  const [carregandoCorpo, iniciarCargaCorpo] = useTransition();

  /** Só a transição de leitura dos cards — sem setState síncrono, cabe no efeito de montagem. */
  function lerCardsCorpo() {
    iniciarCargaCorpo(async () => {
      try {
        setCardsCorpo(await carregarCorpoDocente());
      } catch {
        setErroCorpo("Não foi possível carregar o Corpo Docente. Recarregue a página.");
      }
    });
  }

  function abrirCorpoDocente() {
    setErroCorpo(null);
    lerCardsCorpo();
  }

  // Quem começa no Corpo Docente (única tela do Site, por exemplo) não passa
  // por `irPara`: a primeira carga dos cards sai daqui, uma vez só.
  const cargaInicialFeita = useRef(false);
  useEffect(() => {
    if (cargaInicialFeita.current) return;
    cargaInicialFeita.current = true;
    if (tela !== "corpo-docente") return;
    lerCardsCorpo();
  }, [tela]);

  function novoEvento() {
    if (!capacidades.editarEventos) return;
    setCriandoEvento(true);
    setErroNovoEvento(null);
    void (async () => {
      try {
        const r = await criarEventoEmBranco();
        if (r.ok && r.id) {
          router.refresh();
          abrirEvento(r.id, true);
        } else {
          setErroNovoEvento(r.erro ?? "Não foi possível criar o evento.");
        }
      } finally {
        setCriandoEvento(false);
      }
    })();
  }

  function abrirEvento(id: string, emEdicao = false) {
    setAvisoEvento(null);
    iniciarCarga(async () => {
      const det = await carregarEvento(id);
      if (det) {
        setEventoDet(det);
        setEventoEmEdicao(emEdicao);
      }
    });
  }

  function abrirPalestrante(id: string) {
    setAvisoPalestrante(null);
    iniciarCarga(async () => {
      const det = await carregarPalestrante(id);
      if (det) setPalestranteDet(det);
    });
  }

  function novoPalestrante() {
    if (!capacidades.editarPalestrantes) return;
    setAvisoPalestrante(null);
    iniciarCarga(async () => {
      try {
        setOpcoesPalestrante(await carregarOpcoesPalestrante());
        setPalestranteDet(null);
        setCriandoPalestrante(true);
      } catch {
        setAvisoPalestrante({
          erro: true,
          texto: "Não foi possível abrir o formulário — verifique a conexão e tente de novo.",
        });
      }
    });
  }

  /** Gravou, mas a releitura falhou: volta à lista com o aviso e recarrega. */
  function salvouSemReleitura(aviso: string | undefined) {
    setCriandoPalestrante(false);
    setPalestranteDet(null);
    setAvisoPalestrante({ erro: false, texto: aviso ?? "Salvo." });
    router.refresh();
    if (tela === "corpo-docente") abrirCorpoDocente();
  }

  function abrirConteudo(id: string) {
    iniciarCarga(async () => {
      const [det, listaAreas] = await Promise.all([carregarConteudo(id), carregarAreas()]);
      if (det) {
        setAreas(listaAreas);
        setConteudoDet(det);
        setCriandoConteudo(false);
      }
    });
  }

  function novoConteudo() {
    if (!capacidades.editarConteudos) return;
    iniciarCarga(async () => {
      setAreas(await carregarAreas());
      setConteudoDet(null);
      setCriandoConteudo(true);
    });
  }

  // Trocar de tela pela sidebar sempre fecha qualquer detalhe aberto.
  function irPara(id: TelaId) {
    setAvisoPalestrante(null);
    setEventoDet(null);
    setPalestranteDet(null);
    setConteudoDet(null);
    setCriandoConteudo(false);
    setCriandoPalestrante(false);
    setNavegacoes((n) => n + 1);
    setTela(id);
    if (id === "usuarios") abrirUsuarios();
    if (id === "corpo-docente") abrirCorpoDocente();
  }

  const detalheAberto =
    eventoDet ?? palestranteDet ?? conteudoDet ?? (criandoConteudo || criandoPalestrante ? true : null);

  const navSistema: ItemNav[] = ehAdministrador
    ? [
        { id: "config", rotulo: "Configurações", icone: Ico.config },
        { id: "usuarios", rotulo: "Usuários", icone: Ico.usuarios },
      ]
    : [{ id: "config", rotulo: "Configurações", icone: Ico.config }];

  // Menu: só as telas marcadas; Configurações (Minha conta) sempre.
  const editoriais = new Set(navSiteVisivel(acesso));
  const itensEditoriais = NAV_PRINCIPAL.filter((i) => editoriais.has(i.id));
  const grupos: GrupoNav[] = [
    ...(itensEditoriais.length > 0 ? [{ rotulo: "Editorial", itens: itensEditoriais }] : []),
    { rotulo: "Sistema", itens: navSistema },
  ];
  // Spec §5: sem nenhuma tela marcada, a pessoa cai em Minha conta com um aviso.
  const semTelas = !acesso.administrador && acesso.telas.length === 0;

  return (
    <ShellPainel
      modulo="site"
      mostrarCrm={mostraModuloCrm(acesso)}
      mostrarFinanceiro={mostraModuloFinanceiro(acesso)}
      usuario={usuario}
      administrador={acesso.administrador}
      grupos={grupos}
      telaAtiva={tela}
      onIrPara={(id) => irPara(id as TelaId)}
      breadcrumb={CRUMB[tela]}
      carregando={carregando}
    >
      {eventoDet ? (
        <DetalheEvento
          key={eventoDet.id}
          evento={eventoDet}
          palestrantesDisponiveis={palestrantes}
          edicaoInicial={eventoEmEdicao}
          podeEditar={capacidades.editarEventos}
          onVoltar={() => {
            setEventoDet(null);
            setEventoEmEdicao(false);
          }}
          onExcluido={(aviso) => {
            setEventoDet(null);
            setEventoEmEdicao(false);
            setAvisoEvento(aviso ?? "Evento excluído.");
            router.refresh();
          }}
        />
      ) : conteudoDet || criandoConteudo ? (
        <DetalheConteudo
          key={conteudoDet?.id ?? "novo"}
          conteudo={conteudoDet}
          areas={areas}
          palestrantes={palestrantes}
          onVoltar={() => {
            setConteudoDet(null);
            setCriandoConteudo(false);
          }}
          onSalvou={() => router.refresh()}
          podeEditar={capacidades.editarConteudos}
        />
      ) : criandoPalestrante ? (
        <FormPalestrante
          palestrante={null}
          opcoes={opcoesPalestrante}
          podeEditarCard={capacidades.editarCardCorpoDocente}
          onCancelar={() => setCriandoPalestrante(false)}
          onSalvou={(salvo, aviso) => {
            if (!salvo) {
              salvouSemReleitura(aviso);
              return;
            }
            router.refresh();
            setCriandoPalestrante(false);
            setPalestranteDet(salvo);
          }}
        />
      ) : palestranteDet ? (
        <DetalhePalestrante
          key={palestranteDet.id}
          palestrante={palestranteDet}
          onVoltar={() => setPalestranteDet(null)}
          podeEditar={capacidades.editarPalestrantes}
          podeEditarCard={capacidades.editarCardCorpoDocente}
          onSalvou={(avisoSemReleitura) => {
            if (avisoSemReleitura !== undefined) salvouSemReleitura(avisoSemReleitura);
            else router.refresh();
          }}
        />
      ) : (
        !detalheAberto && (
          <>
            {avisoPalestrante && (
              <p
                className={`pcms-form-aviso${avisoPalestrante.erro ? " pcms-form-aviso--erro" : ""}`}
                role={avisoPalestrante.erro ? "alert" : "status"}
              >
                {avisoPalestrante.texto}
              </p>
            )}
            {avisoEvento && tela === "eventos" && (
              <p className="pcms-form-aviso" role="status">
                {avisoEvento}
              </p>
            )}
            {tela === "dashboard" && (
              <TelaDashboard
                eventos={eventos}
                palestrantes={palestrantes}
                resumoLeads={resumoLeads}
                conteudos={conteudos}
                erroLeitura={erroLeitura}
              />
            )}
            {tela === "palestrantes" && (
              <TelaPalestrantes
                palestrantes={palestrantes}
                onAbrir={abrirPalestrante}
                onNovo={novoPalestrante}
                podeEditar={capacidades.editarPalestrantes}
              />
            )}
            {tela === "corpo-docente" && (
              <TelaCorpoDocente
                cards={cardsCorpo}
                carregando={carregandoCorpo}
                erroCarga={erroCorpo}
                onAbrirPalestrante={abrirPalestrante}
                onSalvou={setCardsCorpo}
                podeEditar={capacidades.editarCorpoDocente}
              />
            )}
            {tela === "eventos" && (
              <TelaEventos
                eventos={eventos}
                onAbrir={abrirEvento}
                onAbrirImportado={(id) => abrirEvento(id, true)}
                onNovo={novoEvento}
                criando={criandoEvento}
                erroNovo={erroNovoEvento}
                podeEditar={capacidades.editarEventos}
              />
            )}
            {(tela === "programas" || tela === "modulos") && (
              <PainelCatalogo
                key={`${tela}:${navegacoes}`}
                tela={tela}
                programas={programas}
                modulos={modulos}
                areas={areasCatalogo}
                podeEditarProgramas={capacidades.editarProgramas}
                podeEditarModulos={capacidades.editarModulos}
              />
            )}
            {tela === "conteudos" && (
              <TelaConteudos
                conteudos={conteudos}
                onAbrir={abrirConteudo}
                onNovo={novoConteudo}
                podeEditar={capacidades.editarConteudos}
              />
            )}
            {tela === "home" && (
              <TelaHome
                eventos={eventos}
                selecionadosIniciais={eventosHomeIds}
                podeEditar={capacidades.editarHome}
              />
            )}
            {tela === "config" && semTelas && (
              <p className="pcms-form-aviso" role="status">
                Você ainda não tem telas liberadas. Peça a um administrador para liberar as telas de que precisa.
              </p>
            )}
            {tela === "config" && (
              <TelaConfiguracoes usuario={usuario} mostrarContatos={capacidades.editarContatos} />
            )}
            {tela === "usuarios" && ehAdministrador && (
              <TelaUsuarios
                usuarios={usuarios}
                usuarioAtualId={usuario.id}
                carregando={carregandoUsuarios}
                onUsuariosAtualizados={(lista) => {
                  setUsuarios(lista);
                  setUsuariosCarregados(true);
                }}
              />
            )}
          </>
        )
      )}
    </ShellPainel>
  );
}
