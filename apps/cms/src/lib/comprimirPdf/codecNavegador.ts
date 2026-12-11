/**
 * Codec de imagem do compressor de PDF no navegador, só com APIs nativas:
 * DecompressionStream/CompressionStream ("deflate" = zlib, o formato do
 * FlateDecode) e OffscreenCanvas para redimensionar e gerar JPEG.
 */

import type { CodecImagem } from "./comprimirPdf";

async function passarPor(bytes: Uint8Array, transformacao: CompressionStream | DecompressionStream) {
  const fluxo = new Blob([bytes.slice()]).stream().pipeThrough(transformacao);
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** Desenha os pixels RGBA e, se preciso, reamostra para nw × nh. */
function telaRedimensionada(rgba: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, nw: number, nh: number) {
  const origem = new OffscreenCanvas(w, h);
  const ctxOrigem = origem.getContext("2d");
  if (!ctxOrigem) throw new Error("Canvas 2D indisponível.");
  ctxOrigem.putImageData(new ImageData(rgba, w, h), 0, 0);
  if (nw === w && nh === h) return origem;

  const destino = new OffscreenCanvas(nw, nh);
  const ctx = destino.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponível.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(origem, 0, 0, nw, nh);
  return destino;
}

export const codecNavegador: CodecImagem = {
  inflar: (b) => passarPor(b, new DecompressionStream("deflate")),
  deflar: (b) => passarPor(b, new CompressionStream("deflate")),

  async rgbParaJpeg(rgb, w, h, nw, nh, qualidade) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
      rgba[j] = rgb[i] ?? 0;
      rgba[j + 1] = rgb[i + 1] ?? 0;
      rgba[j + 2] = rgb[i + 2] ?? 0;
      rgba[j + 3] = 255;
    }
    const blob = await telaRedimensionada(rgba, w, h, nw, nh).convertToBlob({
      type: "image/jpeg",
      quality: qualidade / 100,
    });
    return new Uint8Array(await blob.arrayBuffer());
  },

  async redimensionarCinza(cinza, w, h, nw, nh) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < cinza.length; i++) {
      const v = cinza[i] ?? 0;
      rgba[i * 4] = v;
      rgba[i * 4 + 1] = v;
      rgba[i * 4 + 2] = v;
      rgba[i * 4 + 3] = 255;
    }
    const tela = telaRedimensionada(rgba, w, h, nw, nh);
    const ctx = tela.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D indisponível.");
    const { data } = ctx.getImageData(0, 0, nw, nh);
    const out = new Uint8Array(nw * nh);
    for (let i = 0; i < out.length; i++) out[i] = data[i * 4] ?? 0;
    return out;
  },
};
