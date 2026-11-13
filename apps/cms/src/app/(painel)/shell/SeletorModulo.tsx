"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import type { ModuloPainel } from "@/lib/cms/telas";

interface OpcaoModulo {
  id: ModuloPainel;
  rotulo: string;
  descricao: string;
  href: string;
}

const OPCOES: OpcaoModulo[] = [
  { id: "site", rotulo: "Site", descricao: "Conteúdo editorial", href: "/" },
  { id: "crm", rotulo: "CRM", descricao: "Comercial", href: "/crm" },
  { id: "financeiro", rotulo: "Financeiro", descricao: "Gestão financeira", href: "/financeiro" },
];

interface SeletorModuloProps {
  modulo: ModuloPainel;
  /** false = a pessoa não tem tela do CRM: só o Site aparece (é onde fica Minha conta). */
  mostrarCrm: boolean;
  /** false = a pessoa não tem tela do Financeiro. */
  mostrarFinanceiro: boolean;
}

/**
 * Droplist de módulo (workspace switcher) da sidebar do painel. A troca de
 * módulo navega dentro de uma transição: a tela atual fica visível e o botão
 * mostra "Abrindo…" até o módulo novo chegar do servidor (as rotas são
 * dinâmicas e não têm tela de carregamento própria).
 */
export function SeletorModulo({ modulo, mostrarCrm, mostrarFinanceiro }: SeletorModuloProps) {
  const [aberto, setAberto] = useState(false);
  const router = useRouter();
  const [abrindo, iniciarTransicao] = useTransition();
  const [destino, setDestino] = useState<ModuloPainel | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!aberto) return;
    function aoClicarFora(e: MouseEvent) {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    }
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setAberto(false);
        botaoRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", aoClicarFora);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("mousedown", aoClicarFora);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [aberto]);

  const opcoes = OPCOES.filter((o) => (o.id !== "crm" || mostrarCrm) && (o.id !== "financeiro" || mostrarFinanceiro));
  const atual = opcoes.find((o) => o.id === modulo);
  if (!atual) return null;
  const alvo = abrindo ? opcoes.find((o) => o.id === destino) : undefined;

  function trocar(e: React.MouseEvent<HTMLAnchorElement>, o: OpcaoModulo) {
    setAberto(false);
    // Ctrl/Cmd/Shift/clique do meio seguem o comportamento normal do link (nova aba/janela).
    if (o.id === modulo || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setDestino(o.id);
    iniciarTransicao(() => router.push(o.href));
  }

  return (
    <div className="pcms-seletor-modulo" ref={raiz}>
      <button
        type="button"
        className={`pcms-seletor-modulo__botao${alvo ? " pcms-seletor-modulo__botao--abrindo" : ""}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-busy={alvo ? true : undefined}
        disabled={Boolean(alvo)}
        onClick={() => setAberto((v) => !v)}
        ref={botaoRef}
      >
        <span className="pcms-seletor-modulo__textos">
          <span className="pcms-seletor-modulo__modulo">{alvo ? alvo.rotulo : atual.rotulo}</span>
          <span className="pcms-seletor-modulo__desc" role="status">
            {alvo ? "Abrindo…" : atual.descricao}
          </span>
        </span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="pcms-seletor-modulo__seta">
          <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      {aberto && (
        <div className="pcms-seletor-modulo__menu" role="menu" aria-label="Trocar de módulo">
          {opcoes.map((o) => (
            <Link
              key={o.id}
              role="menuitem"
              href={o.href}
              className={`pcms-seletor-modulo__opcao${o.id === modulo ? " pcms-seletor-modulo__opcao--ativa" : ""}`}
              aria-current={o.id === modulo ? "page" : undefined}
              onClick={(e) => trocar(e, o)}
            >
              <span className="pcms-seletor-modulo__modulo">{o.rotulo}</span>
              <span className="pcms-seletor-modulo__desc">{o.descricao}</span>
              {o.id === modulo && (
                <svg viewBox="0 0 24 24" aria-hidden="true" className="pcms-seletor-modulo__check">
                  <path d="m5 12 5 5 9-10" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
