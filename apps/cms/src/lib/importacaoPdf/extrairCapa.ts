import "server-only";

import { inflateSync } from "node:zlib";

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import sharp from "sharp";

import { desfazerPreditorPng } from "@/lib/comprimirPdf/comprimirPdf";

/**
 * Extrai a foto da capa do folder (maior imagem da primeira página) e a
 * devolve como JPEG 16:9, no formato das capas de evento do site (recorte
 * central, no máximo 1920 px de largura). Só faz sentido no molde 2027, em que
 * a foto vem limpa e o filtro escuro é desenhado por cima; no de 2026 a foto
 * já vem escurecida dentro do PDF — o chamador decide.
 *
 * Nunca lança: PDF ilegível, sem imagem ou com imagem pequena devolve null.
 */

const LARGURA_MAX = 1920;
/** Abaixo disto a imagem não é a foto da capa (selo, logo, ícone). */
const LARGURA_MIN = 800;
const QUALIDADE = 82;

const N = {
  resources: PDFName.of("Resources"),
  xobject: PDFName.of("XObject"),
  subtype: PDFName.of("Subtype"),
  width: PDFName.of("Width"),
  height: PDFName.of("Height"),
  filter: PDFName.of("Filter"),
  colorSpace: PDFName.of("ColorSpace"),
  bpc: PDFName.of("BitsPerComponent"),
  decodeParms: PDFName.of("DecodeParms"),
  predictor: PDFName.of("Predictor"),
  colors: PDFName.of("Colors"),
  columns: PDFName.of("Columns"),
};

function nome(dict: PDFDict, chave: PDFName): string | null {
  const v = dict.get(chave);
  if (v instanceof PDFName) return v.toString();
  if (v instanceof PDFArray && v.size() === 1) {
    const unico = v.get(0);
    return unico instanceof PDFName ? unico.toString() : null;
  }
  return null;
}

function numero(dict: PDFDict, chave: PDFName): number {
  const v = dict.lookup(chave);
  return v instanceof PDFNumber ? v.asNumber() : 0;
}

/** Imagens dos recursos (inclusive dentro de Form XObjects aninhados). */
function imagensDos(doc: PDFDocument, recursos: PDFDict | undefined, vistos = new Set<PDFDict>()): PDFRawStream[] {
  if (!recursos || vistos.has(recursos)) return [];
  vistos.add(recursos);
  const xobjects = recursos.lookupMaybe(N.xobject, PDFDict);
  if (!xobjects) return [];
  const achadas: PDFRawStream[] = [];
  for (const [, valor] of xobjects.entries()) {
    const obj = doc.context.lookup(valor);
    if (!(obj instanceof PDFRawStream)) continue;
    const tipo = nome(obj.dict, N.subtype);
    if (tipo === "/Image") achadas.push(obj);
    else if (tipo === "/Form") achadas.push(...imagensDos(doc, obj.dict.lookupMaybe(N.resources, PDFDict), vistos));
  }
  return achadas;
}

/** Entrada do sharp para a imagem, ou null se o formato não for suportado. */
function entradaSharp(img: PDFRawStream): sharp.Sharp | null {
  const filtro = nome(img.dict, N.filter);
  if (filtro === "/DCTDecode") return sharp(Buffer.from(img.contents));
  if (filtro !== "/FlateDecode" || nome(img.dict, N.colorSpace) !== "/DeviceRGB" || numero(img.dict, N.bpc) !== 8) {
    return null;
  }
  const w = numero(img.dict, N.width);
  const h = numero(img.dict, N.height);
  let dados: Uint8Array = new Uint8Array(inflateSync(img.contents));
  const parms = img.dict.lookupMaybe(N.decodeParms, PDFDict);
  if (parms && numero(parms, N.predictor) >= 10) {
    dados = desfazerPreditorPng(dados, numero(parms, N.columns) || 1, numero(parms, N.colors) || 1);
  }
  if (dados.length !== w * h * 3) return null;
  return sharp(Buffer.from(dados), { raw: { width: w, height: h, channels: 3 } });
}

export async function extrairCapaDoFolder(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const pagina = doc.getPages()[0];
    if (!pagina) return null;

    const imagens = imagensDos(doc, pagina.node.Resources());
    const maior = imagens.reduce<PDFRawStream | null>((acc, img) => {
      const area = numero(img.dict, N.width) * numero(img.dict, N.height);
      return !acc || area > numero(acc.dict, N.width) * numero(acc.dict, N.height) ? img : acc;
    }, null);
    if (!maior || numero(maior.dict, N.width) < LARGURA_MIN) return null;

    const entrada = entradaSharp(maior);
    if (!entrada) return null;
    const largura = Math.min(numero(maior.dict, N.width), LARGURA_MAX);
    const jpeg = await entrada
      .resize({ width: largura, height: Math.round((largura * 9) / 16), fit: "cover", position: "centre" })
      .jpeg({ quality: QUALIDADE })
      .toBuffer();
    return new Uint8Array(jpeg);
  } catch {
    return null;
  }
}
