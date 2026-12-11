import { deflateSync, inflateSync } from "node:zlib";

import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
} from "pdf-lib";
import sharp from "sharp";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";

import { type CodecImagem, comprimirPdf, desfazerPreditorPng } from "./comprimirPdf";

/** Codec dos testes: zlib + sharp (no navegador o codec usa APIs nativas). */
const codecNode: CodecImagem = {
  inflar: async (b) => new Uint8Array(inflateSync(b)),
  deflar: async (b) => new Uint8Array(deflateSync(b)),
  rgbParaJpeg: async (rgb, w, h, nw, nh, qualidade) =>
    new Uint8Array(
      await sharp(Buffer.from(rgb), { raw: { width: w, height: h, channels: 3 } })
        .resize(nw, nh)
        .jpeg({ quality: qualidade })
        .toBuffer(),
    ),
  redimensionarCinza: async (cinza, w, h, nw, nh) =>
    new Uint8Array(
      await sharp(Buffer.from(cinza), { raw: { width: w, height: h, channels: 1 } })
        .resize(nw, nh)
        .extractChannel(0)
        .raw()
        .toBuffer(),
    ),
};

/** Ruído determinístico: não comprime em Flate, como foto. */
function ruido(tamanho: number, semente: number): Uint8Array {
  const out = new Uint8Array(tamanho);
  let x = semente;
  for (let i = 0; i < tamanho; i++) {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    out[i] = (x >>> 16) & 0xff; // bits baixos do LCG têm período curto e comprimiriam
  }
  return out;
}

/** Aplica o filtro PNG "Up" (2) em todas as linhas, como faz um gerador com /Predictor 15. */
function preverUp(dados: Uint8Array, larguraBytes: number): Uint8Array {
  const linhas = dados.length / larguraBytes;
  const out = new Uint8Array(linhas * (larguraBytes + 1));
  for (let y = 0; y < linhas; y++) {
    out[y * (larguraBytes + 1)] = 2;
    for (let x = 0; x < larguraBytes; x++) {
      const atual = dados[y * larguraBytes + x] ?? 0;
      const acima = y > 0 ? (dados[(y - 1) * larguraBytes + x] ?? 0) : 0;
      out[y * (larguraBytes + 1) + 1 + x] = (atual - acima) & 0xff;
    }
  }
  return out;
}

interface OpcoesPdf {
  largura: number;
  altura: number;
  alfa: "variado" | "opaco" | "nenhum";
  preditor?: boolean;
}

/** PDF de uma página com uma imagem Flate DeviceRGB (+ SMask) e uma linha de texto. */
async function pdfComImagem(op: OpcoesPdf): Promise<{ bytes: Uint8Array; rgb: Uint8Array }> {
  const pdf = await PDFDocument.create();
  const ctx = pdf.context;
  const rgb = ruido(op.largura * op.altura * 3, 7);
  const conteudoRgb = op.preditor ? preverUp(rgb, op.largura * 3) : rgb;

  const dictImagem: Record<string, unknown> = {
    Type: "XObject",
    Subtype: "Image",
    Width: op.largura,
    Height: op.altura,
    ColorSpace: "DeviceRGB",
    BitsPerComponent: 8,
    Filter: "FlateDecode",
  };
  if (op.preditor) dictImagem.DecodeParms = { Predictor: 15, Colors: 3, Columns: op.largura };
  if (op.alfa !== "nenhum") {
    const alfa =
      op.alfa === "opaco" ? new Uint8Array(op.largura * op.altura).fill(255) : ruido(op.largura * op.altura, 3);
    const smask = ctx.stream(deflateSync(alfa), {
      Type: "XObject",
      Subtype: "Image",
      Width: op.largura,
      Height: op.altura,
      ColorSpace: "DeviceGray",
      BitsPerComponent: 8,
      Filter: "FlateDecode",
    });
    dictImagem.SMask = ctx.register(smask);
  }
  const ref = ctx.register(ctx.stream(deflateSync(conteudoRgb), dictImagem as never));

  const pagina = pdf.addPage([595, 842]);
  pagina.node.setXObject(PDFName.of("Im1"), ref);
  pagina.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(400, 0, 0, 266, 100, 400),
    drawObject("Im1"),
    popGraphicsState(),
  );
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  pagina.drawText("Seminario Nacional SICX e Compras Expressas", { x: 50, y: 100, size: 14, font: fonte });
  return { bytes: await pdf.save(), rgb };
}

/** Streams de imagem do PDF salvo, com os campos que os testes conferem. */
async function imagensDe(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  const imagens: { filtro: string; largura: number; altura: number; cor: string; smask: boolean; tamanho: number }[] = [];
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (obj.dict.get(PDFName.of("Subtype"))?.toString() !== "/Image") continue;
    imagens.push({
      filtro: obj.dict.get(PDFName.of("Filter"))?.toString() ?? "",
      largura: obj.dict.lookup(PDFName.of("Width"), PDFNumber).asNumber(),
      altura: obj.dict.lookup(PDFName.of("Height"), PDFNumber).asNumber(),
      cor: obj.dict.get(PDFName.of("ColorSpace"))?.toString() ?? "",
      smask: obj.dict.has(PDFName.of("SMask")),
      tamanho: obj.contents.length,
    });
  }
  return imagens;
}

async function textoDe(bytes: Uint8Array): Promise<string[]> {
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: false });
  return text;
}

describe("comprimirPdf", () => {
  it("reduz o PDF e troca a imagem por JPEG de no máximo 1240 px", async () => {
    const { bytes } = await pdfComImagem({ largura: 2400, altura: 1600, alfa: "variado" });
    const r = await comprimirPdf(bytes, codecNode);

    expect(r.recomprimidas).toBe(1);
    expect(r.bytes.length).toBeLessThan(bytes.length);
    const imagens = await imagensDe(r.bytes);
    const foto = imagens.find((i) => i.cor === "/DeviceRGB");
    expect(foto).toMatchObject({ filtro: "/DCTDecode", largura: 1240, altura: 827, smask: true });
    const mascara = imagens.find((i) => i.cor === "/DeviceGray");
    expect(mascara).toMatchObject({ filtro: "/FlateDecode", largura: 1240, altura: 827 });
  });

  it("não aumenta a imagem que já cabe na largura máxima", async () => {
    const { bytes } = await pdfComImagem({ largura: 800, altura: 600, alfa: "nenhum" });
    const r = await comprimirPdf(bytes, codecNode);
    const [foto] = await imagensDe(r.bytes);
    expect(foto).toMatchObject({ filtro: "/DCTDecode", largura: 800, altura: 600, smask: false });
  });

  it("remove a SMask toda opaca", async () => {
    const { bytes } = await pdfComImagem({ largura: 1600, altura: 1000, alfa: "opaco" });
    const r = await comprimirPdf(bytes, codecNode);
    const foto = (await imagensDe(r.bytes)).find((i) => i.filtro === "/DCTDecode");
    expect(foto?.smask).toBe(false);
  });

  it("desfaz o preditor PNG antes de recomprimir", async () => {
    const { bytes } = await pdfComImagem({ largura: 1300, altura: 900, alfa: "nenhum", preditor: true });
    const r = await comprimirPdf(bytes, codecNode);
    expect(r.recomprimidas).toBe(1);
    const [foto] = await imagensDe(r.bytes);
    expect(foto).toMatchObject({ filtro: "/DCTDecode", largura: 1240 });
  });

  it("mantém o texto extraído pelo unpdf", async () => {
    const { bytes } = await pdfComImagem({ largura: 2400, altura: 1600, alfa: "variado" });
    const r = await comprimirPdf(bytes, codecNode);
    expect(await textoDe(r.bytes)).toEqual(await textoDe(bytes));
  });

  it("PDF sem imagem grande volta com recomprimidas 0", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText("Só texto");
    const r = await comprimirPdf(await pdf.save(), codecNode);
    expect(r.recomprimidas).toBe(0);
  });
});

describe("desfazerPreditorPng", () => {
  // 2 linhas × 2 pixels × 1 cor; cada linha começa pelo byte do filtro.
  it("decodifica Sub, Up, Average e Paeth", () => {
    const original = Uint8Array.from([10, 20, 30, 45]);
    expect(desfazerPreditorPng(Uint8Array.from([1, 10, 10, 1, 30, 15]), 2, 1)).toEqual(original); // Sub
    expect(desfazerPreditorPng(Uint8Array.from([0, 10, 20, 2, 20, 25]), 2, 1)).toEqual(original); // None + Up
    // Average: linha 2 = [30 - floor((0+10)/2), 45 - floor((30+20)/2)] = [25, 20]
    expect(desfazerPreditorPng(Uint8Array.from([0, 10, 20, 3, 25, 20]), 2, 1)).toEqual(original);
    // Paeth: linha 2 px0: a=0,b=10,c=0 → pred 10 → 20; px1: a=30,b=20,c=10 → p=40, pa=10, pb=20, pc=30 → pred a=30 → 15
    expect(desfazerPreditorPng(Uint8Array.from([0, 10, 20, 4, 20, 15]), 2, 1)).toEqual(original);
  });
});
