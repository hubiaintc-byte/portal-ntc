import { deflateSync } from "node:zlib";

import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  PDFName,
  type PDFRef,
  popGraphicsState,
  pushGraphicsState,
} from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { extrairCapaDoFolder } from "./extrairCapa";

/** Gradiente determinístico (imagem "de verdade", não constante). */
function pixels(w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      out[i] = x % 256;
      out[i + 1] = y % 256;
      out[i + 2] = (x + y) % 256;
    }
  }
  return out;
}

/** PDF de uma página A4 com a imagem desenhada na página inteira. */
async function pdfComCapa(tipo: "flate" | "jpeg", w: number, h: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  let ref: PDFRef;
  if (tipo === "jpeg") {
    const jpg = await sharp(Buffer.from(pixels(w, h)), { raw: { width: w, height: h, channels: 3 } })
      .jpeg()
      .toBuffer();
    ref = (await pdf.embedJpg(jpg)).ref;
  } else {
    ref = pdf.context.register(
      pdf.context.stream(deflateSync(pixels(w, h)), {
        Type: "XObject",
        Subtype: "Image",
        Width: w,
        Height: h,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
        Filter: "FlateDecode",
      }),
    );
  }
  const pagina = pdf.addPage([595, 842]);
  pagina.node.setXObject(PDFName.of("Capa"), ref);
  pagina.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(595, 0, 0, 842, 0, 0),
    drawObject("Capa"),
    popGraphicsState(),
  );
  pdf.addPage([595, 842]).drawText("pagina 2");
  return pdf.save();
}

async function dimensoes(jpeg: Uint8Array) {
  const meta = await sharp(Buffer.from(jpeg)).metadata();
  return { formato: meta.format, largura: meta.width, altura: meta.height };
}

describe("extrairCapaDoFolder", () => {
  it("recorta a foto retrato da capa em 16:9 (imagem JPEG, já comprimida)", async () => {
    const capa = await extrairCapaDoFolder(await pdfComCapa("jpeg", 1240, 1754));
    expect(capa).not.toBeNull();
    expect(await dimensoes(capa as Uint8Array)).toEqual({ formato: "jpeg", largura: 1240, altura: 698 });
  });

  it("decodifica a imagem Flate sem compressão e limita a 1920 px", async () => {
    const capa = await extrairCapaDoFolder(await pdfComCapa("flate", 2481, 3509));
    expect(await dimensoes(capa as Uint8Array)).toEqual({ formato: "jpeg", largura: 1920, altura: 1080 });
  });

  it("imagem pequena demais para capa devolve null", async () => {
    expect(await extrairCapaDoFolder(await pdfComCapa("flate", 400, 560))).toBeNull();
  });

  it("PDF sem imagem na primeira página devolve null", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage().drawText("só texto");
    expect(await extrairCapaDoFolder(await pdf.save())).toBeNull();
  });

  it("bytes que não são PDF devolvem null sem lançar", async () => {
    expect(await extrairCapaDoFolder(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
