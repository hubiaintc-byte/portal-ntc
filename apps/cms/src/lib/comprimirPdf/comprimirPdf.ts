/**
 * Recomprime as fotos de um PDF de folder (mesma regra do
 * scripts/comprimir-pdf-folder.py), para o arquivo caber no limite de 4,5 MB
 * de requisição da Vercel. Roda no navegador antes do envio; o codec de
 * imagem é injetado (APIs nativas no navegador, zlib + sharp nos testes).
 *
 * Só toca imagens Flate, 8 bits, DeviceRGB, acima de 40 KB; o resto do PDF
 * (texto, fontes, vetores) é regravado sem alteração. Texto extraído pelo
 * importador continua idêntico.
 */

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from "pdf-lib";

export interface CodecImagem {
  inflar(b: Uint8Array): Promise<Uint8Array>;
  deflar(b: Uint8Array): Promise<Uint8Array>;
  rgbParaJpeg(rgb: Uint8Array, w: number, h: number, nw: number, nh: number, qualidade: number): Promise<Uint8Array>;
  redimensionarCinza(cinza: Uint8Array, w: number, h: number, nw: number, nh: number): Promise<Uint8Array>;
}

export const LARGURA_MAX = 1240;
export const QUALIDADE_JPEG = 78;
/** Imagens menores que isto não valem o risco (mesmo corte do script Python). */
const MIN_BYTES = 40 * 1024;

const N = {
  subtype: PDFName.of("Subtype"),
  filter: PDFName.of("Filter"),
  decodeParms: PDFName.of("DecodeParms"),
  width: PDFName.of("Width"),
  height: PDFName.of("Height"),
  colorSpace: PDFName.of("ColorSpace"),
  bpc: PDFName.of("BitsPerComponent"),
  smask: PDFName.of("SMask"),
  length: PDFName.of("Length"),
  predictor: PDFName.of("Predictor"),
  colors: PDFName.of("Colors"),
  columns: PDFName.of("Columns"),
};

/**
 * Desfaz o preditor PNG (/Predictor ≥ 10): cada linha começa por um byte de
 * filtro (0 None, 1 Sub, 2 Up, 3 Average, 4 Paeth). 8 bits por componente.
 */
export function desfazerPreditorPng(dados: Uint8Array, colunas: number, cores: number): Uint8Array {
  const bpp = cores;
  const larguraLinha = colunas * cores;
  const linhas = Math.floor(dados.length / (larguraLinha + 1));
  const out = new Uint8Array(linhas * larguraLinha);
  for (let y = 0; y < linhas; y++) {
    const filtro = dados[y * (larguraLinha + 1)] ?? 0;
    const origem = y * (larguraLinha + 1) + 1;
    const destino = y * larguraLinha;
    for (let x = 0; x < larguraLinha; x++) {
      const bruto = dados[origem + x] ?? 0;
      const a = x >= bpp ? (out[destino + x - bpp] ?? 0) : 0;
      const b = y > 0 ? (out[destino - larguraLinha + x] ?? 0) : 0;
      const c = x >= bpp && y > 0 ? (out[destino - larguraLinha + x - bpp] ?? 0) : 0;
      let previsto = 0;
      if (filtro === 1) previsto = a;
      else if (filtro === 2) previsto = b;
      else if (filtro === 3) previsto = (a + b) >> 1;
      else if (filtro === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        previsto = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[destino + x] = (bruto + previsto) & 0xff;
    }
  }
  return out;
}

function nome(dict: PDFDict, chave: PDFName): string | null {
  const valor = dict.get(chave);
  if (valor instanceof PDFName) return valor.toString();
  // Filtro em array de um elemento só ([/FlateDecode]).
  if (valor instanceof PDFArray && valor.size() === 1) {
    const unico = valor.get(0);
    return unico instanceof PDFName ? unico.toString() : null;
  }
  return null;
}

function numero(dict: PDFDict, chave: PDFName): number | null {
  const valor = dict.get(chave);
  return valor instanceof PDFNumber ? valor.asNumber() : null;
}

/**
 * Pixels crus de uma imagem Flate 8 bits com `cores` componentes, ou null se
 * o formato não for o esperado (o chamador então deixa a imagem intocada).
 */
async function pixels(stream: PDFRawStream, cores: number, codec: CodecImagem): Promise<Uint8Array | null> {
  const dict = stream.dict;
  if (nome(dict, N.filter) !== "/FlateDecode" || numero(dict, N.bpc) !== 8) return null;
  const w = numero(dict, N.width);
  const h = numero(dict, N.height);
  if (!w || !h) return null;

  let dados = await codec.inflar(stream.contents);
  const parms = dict.get(N.decodeParms);
  if (parms !== undefined) {
    if (!(parms instanceof PDFDict)) return null;
    const preditor = numero(parms, N.predictor) ?? 1;
    if (preditor >= 10) {
      dados = desfazerPreditorPng(dados, numero(parms, N.columns) ?? 1, numero(parms, N.colors) ?? 1);
    } else if (preditor !== 1) {
      return null;
    }
  }
  return dados.length === w * h * cores ? dados : null;
}

function substituir(doc: PDFDocument, ref: PDFRef, dict: PDFDict, conteudo: Uint8Array) {
  dict.set(N.length, PDFNumber.of(conteudo.length));
  doc.context.assign(ref, PDFRawStream.of(dict, conteudo));
}

export async function comprimirPdf(
  entrada: Uint8Array,
  codec: CodecImagem,
): Promise<{ bytes: Uint8Array; recomprimidas: number }> {
  const doc = await PDFDocument.load(entrada, { updateMetadata: false });
  const ctx = doc.context;

  const imagens: [PDFRef, PDFRawStream][] = [];
  const mascaras = new Set<string>();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || nome(obj.dict, N.subtype) !== "/Image") continue;
    imagens.push([ref, obj]);
    const sm = obj.dict.get(N.smask);
    if (sm instanceof PDFRef) mascaras.add(sm.toString());
  }

  let recomprimidas = 0;
  for (const [ref, stream] of imagens) {
    if (mascaras.has(ref.toString())) continue; // tratada junto com a dona
    const dict = stream.dict;
    if (nome(dict, N.colorSpace) !== "/DeviceRGB" || stream.contents.length < MIN_BYTES) continue;
    const w = numero(dict, N.width) ?? 0;
    const h = numero(dict, N.height) ?? 0;
    const rgb = await pixels(stream, 3, codec);
    if (!rgb) continue;

    // A máscara precisa ter as mesmas dimensões, senão a imagem fica como está.
    const smRef = dict.get(N.smask);
    let mascara: { ref: PDFRef; stream: PDFRawStream; cinza: Uint8Array } | null = null;
    if (smRef instanceof PDFRef) {
      const smStream = ctx.lookup(smRef);
      if (!(smStream instanceof PDFRawStream)) continue;
      if (numero(smStream.dict, N.width) !== w || numero(smStream.dict, N.height) !== h) continue;
      const cinza = await pixels(smStream, 1, codec);
      if (!cinza) continue;
      mascara = { ref: smRef, stream: smStream, cinza };
    }

    const nw = Math.min(w, LARGURA_MAX);
    const nh = Math.max(1, Math.round((h * nw) / w));

    const jpeg = await codec.rgbParaJpeg(rgb, w, h, nw, nh, QUALIDADE_JPEG);
    dict.set(N.filter, PDFName.of("DCTDecode"));
    dict.set(N.width, PDFNumber.of(nw));
    dict.set(N.height, PDFNumber.of(nh));
    dict.delete(N.decodeParms);

    if (mascara) {
      if (mascara.cinza.every((v) => v === 255)) {
        dict.delete(N.smask);
      } else {
        const novaMascara = await codec.deflar(await codec.redimensionarCinza(mascara.cinza, w, h, nw, nh));
        const smDict = mascara.stream.dict;
        smDict.set(N.width, PDFNumber.of(nw));
        smDict.set(N.height, PDFNumber.of(nh));
        smDict.set(N.filter, PDFName.of("FlateDecode"));
        smDict.delete(N.decodeParms);
        substituir(doc, mascara.ref, smDict, novaMascara);
      }
    }
    substituir(doc, ref, dict, jpeg);
    recomprimidas++;
  }

  return { bytes: await doc.save(), recomprimidas };
}
