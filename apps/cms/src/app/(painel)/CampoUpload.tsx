"use client";

import { useRef, useState, useTransition } from "react";

import type { EventoCmsDetalhe } from "@/lib/cms/painelCms";
import { prepararPdfParaEnvio } from "@/lib/comprimirPdf/prepararPdfParaEnvio";

import { enviarMidia } from "./acoes";

interface CampoUploadProps {
  eventoId: string;
  campo: "imagemCapa" | "folderPdf";
  rotulo: string;
  accept: string;
  /** Resumo do arquivo atual (ex. "Capa vinculada" ou nome do PDF). */
  atual: string;
  onAtualizado: (evento: EventoCmsDetalhe) => void;
  /** false ⇒ só mostra o arquivo atual, sem controle de envio. */
  podeEnviar: boolean;
}

/**
 * Campo de upload (capa ou PDF) — envia via Server Action e atualiza o pai.
 * O folder é comprimido no navegador antes (limite de 4,5 MB da Vercel).
 */
export function CampoUpload({
  eventoId,
  campo,
  rotulo,
  accept,
  atual,
  onAtualizado,
  podeEnviar,
}: CampoUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [enviando, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [nomeArquivo, setNomeArquivo] = useState<string | null>(null);
  const [comprimindo, setComprimindo] = useState(false);

  function aoEscolher(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setNomeArquivo(file.name);
    setErro(null);

    // Fora da transição: dentro dela o estado só apareceria quando o envio terminasse.
    if (campo === "folderPdf") setComprimindo(true);
    iniciar(async () => {
      let envio = file;
      if (campo === "folderPdf") {
        const preparo = await prepararPdfParaEnvio(file);
        setComprimindo(false);
        if (!preparo.ok) {
          setErro(preparo.erro);
          setNomeArquivo(null);
          return;
        }
        envio = preparo.arquivo;
      }
      const fd = new FormData();
      fd.append("arquivo", envio);
      let r: Awaited<ReturnType<typeof enviarMidia>>;
      try {
        r = await enviarMidia(eventoId, campo, fd);
      } catch {
        // Rede ou recusa da plataforma (ex.: 413): mensagem em vez de derrubar a tela.
        setErro("Não foi possível enviar o arquivo. Tente de novo.");
        setNomeArquivo(null);
        return;
      }
      const { resultado, evento } = r;
      if (resultado.ok && evento) {
        onAtualizado(evento);
      } else {
        setErro(resultado.erro ?? "Falha no upload.");
        setNomeArquivo(null);
      }
    });
  }

  if (!podeEnviar) {
    return (
      <div className="pcms-upload">
        <span className="pcms-det-meta__rot">{rotulo}</span>
        <p className="pcms-upload__atual">{atual}</p>
      </div>
    );
  }

  return (
    <div className="pcms-upload">
      <span className="pcms-det-meta__rot">{rotulo}</span>
      <p className="pcms-upload__atual">{nomeArquivo ?? atual}</p>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="pcms-upload__input"
        onChange={aoEscolher}
        disabled={enviando}
        aria-label={`Enviar ${rotulo}`}
      />
      <button
        type="button"
        className="pcms-btn pcms-btn--ghost"
        onClick={() => inputRef.current?.click()}
        disabled={enviando}
      >
        {comprimindo ? "Comprimindo…" : enviando ? "Enviando…" : "Escolher arquivo"}
      </button>
      {erro && <p className="pcms-upload__erro">{erro}</p>}
    </div>
  );
}
