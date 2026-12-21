import type { MetadataRoute } from "next";

import { listarProgramasPublicados } from "@/lib/cms/programas";
import { listarConteudosPublicados } from "@/lib/conteudos";
import { urlPublicaDoSite } from "@/lib/imagemOpenGraph";

import { EVENTOS_AGENDA } from "./(capacitacao)/agenda/[slug]/conteudoEventos";
import { MODULOS_PROGRAMAS } from "./(programas)/programas/[slug]/modulos/[modulo]/conteudoModulos";

/**
 * /sitemap.xml — páginas fixas do site mais as que vêm do CMS (programas,
 * eventos e conteúdos publicados). Uma fonte do CMS fora do ar não derruba o
 * sitemap: ela só fica de fora até a próxima geração.
 */

export const revalidate = 3600;

const PAGINAS_FIXAS = [
  "/",
  "/o-grupo",
  "/o-grupo/corpo-docente",
  "/programas",
  "/solucoes-estrategicas/educacao",
  "/solucoes-estrategicas/gestao-publica",
  "/solucoes-estrategicas/saude",
  "/solucoes",
  "/capacitacao",
  "/agenda",
  "/eventon",
  "/conteudos",
  "/contato",
  "/mapa-do-site",
  "/politica-de-privacidade",
  "/politica-de-cookies",
  "/termos-de-uso",
  "/lgpd",
];

async function seguro<T>(rotulo: string, ler: () => Promise<T[]>): Promise<T[]> {
  try {
    return await ler();
  } catch (erro) {
    console.error(`[sitemap] ${rotulo} sem CMS:`, erro);
    return [];
  }
}

async function slugsDeEventosPublicados(): Promise<string[]> {
  const { obterPayload } = await import("@/lib/payloadClient");
  const payload = await obterPayload();
  const res = await payload.find({
    collection: "eventos",
    where: { _status: { equals: "published" } },
    limit: 500,
    depth: 0,
  });
  return res.docs
    .map((d) => (d as { slug?: string }).slug)
    .filter((s): s is string => Boolean(s));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = urlPublicaDoSite().replace(/\/$/, "");

  const [programas, eventosCms, conteudos] = await Promise.all([
    seguro("programas", listarProgramasPublicados),
    seguro("eventos", slugsDeEventosPublicados),
    seguro("conteúdos", listarConteudosPublicados),
  ]);

  const caminhos = new Set<string>(PAGINAS_FIXAS);
  for (const p of programas) caminhos.add(`/programas/${p.slug}`);
  for (const [programa, modulos] of Object.entries(MODULOS_PROGRAMAS)) {
    for (const modulo of Object.keys(modulos)) {
      caminhos.add(`/programas/${programa}/modulos/${modulo}`);
    }
  }
  for (const slug of [...Object.keys(EVENTOS_AGENDA), ...eventosCms]) {
    caminhos.add(`/agenda/${slug}`);
  }
  // href nulo = conteúdo "em preparação", sem página própria.
  for (const c of conteudos) if (c.href) caminhos.add(c.href);

  return [...caminhos].map((caminho) => ({
    url: `${base}${caminho === "/" ? "" : caminho}`,
  }));
}
