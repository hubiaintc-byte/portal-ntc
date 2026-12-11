# Compressor de PDF no painel — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** comprimir no navegador o PDF de folder antes de enviar, para não bater no limite de 4,5 MB da Vercel.

**Architecture:** núcleo `comprimirPdf` com `pdf-lib` e codec injetado (navegador: APIs nativas; testes: `zlib` + `sharp`); `prepararPdfParaEnvio` decide entre comprimido, original ou recusa; os dois pontos de envio de folder chamam esse helper.

**Tech Stack:** TypeScript, `pdf-lib` (nova, aprovada), Vitest em `node`, `sharp` (já no cms) só nos testes.

**Spec:** `docs/superpowers/specs/2026-12-11-compressor-pdf-no-painel-design.md`

## Global Constraints

- Largura máxima 1240 px, JPEG qualidade 78, imagens < 40 KB intocadas.
- Só imagens `FlateDecode`, `BitsPerComponent` 8, `DeviceRGB`; `/SMask` em Flate cinza, removida se toda 255; preditor PNG (`/Predictor` ≥ 10) desfeito; o resto intocado.
- Limite do arquivo final: 4,3 MB (4,3 × 1024 × 1024 bytes).
- Mensagem: "O PDF tem X MB mesmo depois de comprimido; o limite de envio é 4,5 MB." (X com uma casa, vírgula).
- `pdf-lib` só por `import()` dinâmico no cliente.

## Review Focus

- PDF sem imagens (ou só pequenas) → devolve bytes válidos, não maiores que a entrada (helper usa o original).
- Texto extraído pelo `unpdf` idêntico antes e depois (o importador depende disso).
- PDF corrompido/não-PDF → `prepararPdfParaEnvio` segue com o original se couber, sem lançar.
- Imagem com preditor PNG → decodificada corretamente (pixels conferidos).
- Arquivo acima do limite mesmo comprimido → mensagem, nada enviado.

---

### Task 1: núcleo `comprimirPdf`

**Files:**
- Create: `apps/cms/src/lib/comprimirPdf/comprimirPdf.ts`
- Test: `apps/cms/src/lib/comprimirPdf/comprimirPdf.test.ts`
- Modify: `apps/cms/package.json` (dependência `pdf-lib`)

**Interfaces:**
- Produces:
  - `interface CodecImagem { inflar(b: Uint8Array): Promise<Uint8Array>; deflar(b: Uint8Array): Promise<Uint8Array>; rgbParaJpeg(rgb: Uint8Array, w: number, h: number, nw: number, nh: number, qualidade: number): Promise<Uint8Array>; redimensionarCinza(cinza: Uint8Array, w: number, h: number, nw: number, nh: number): Promise<Uint8Array> }`
  - `comprimirPdf(entrada: Uint8Array, codec: CodecImagem): Promise<{ bytes: Uint8Array; recomprimidas: number }>`
  - `desfazerPreditorPng(dados: Uint8Array, colunas: number, cores: number): Uint8Array` (exportada para teste)

- [ ] **Step 1:** testes com PDF sintético gerado por `pdf-lib` (`embedPng` de PNG 2400×1600 com alfa, feito com `sharp`, + `drawText`), codec de teste com `zlib`/`sharp`:
  - `reduz o PDF e troca a imagem por JPEG de no máximo 1240 px` — saída menor; imagem `/Filter /DCTDecode`, `/Width` 1240, `/Height` 827; `/SMask` com `/Width` 1240.
  - `remove a SMask toda opaca` (PNG sem transparência real mas com canal alfa 255).
  - `mantém o texto extraído pelo unpdf` (igualdade de `extractText`).
  - `PDF sem imagem grande volta com recomprimidas 0`.
  - `desfazerPreditorPng` com linhas Sub/Up/Average/Paeth conhecidas → pixels esperados.
- [ ] **Step 2:** `pnpm --filter @ntc/cms exec vitest run src/lib/comprimirPdf` → FAIL (módulo inexistente).
- [ ] **Step 3:** implementar; percorrer `pdf.context.enumerateIndirectObjects()`, tratar `PDFRawStream` de imagem elegível, substituir com `context.flateStream`/`PDFRawStream.of` e atualizar `/Width`, `/Height`, `/Filter`, `/ColorSpace`, removendo `/DecodeParms`. Salvar com `pdf.save()`.
- [ ] **Step 4:** testes PASS.
- [ ] **Step 5:** commit.

### Task 2: navegador e telas

**Files:**
- Create: `apps/cms/src/lib/comprimirPdf/codecNavegador.ts`, `apps/cms/src/lib/comprimirPdf/prepararPdfParaEnvio.ts`
- Test: `apps/cms/src/lib/comprimirPdf/prepararPdfParaEnvio.test.ts`
- Modify: `apps/cms/src/app/(painel)/ModalImportarPdf.tsx`, `apps/cms/src/app/(painel)/CampoUpload.tsx`

**Interfaces:**
- Consumes: `comprimirPdf`, `CodecImagem` (Task 1).
- Produces: `prepararPdfParaEnvio(arquivo: File, comprimir?: (b: Uint8Array) => Promise<Uint8Array>): Promise<{ ok: true; arquivo: File } | { ok: false; erro: string }>` — o 2º parâmetro existe para teste; o padrão importa `pdf-lib`/codec do navegador dinamicamente.

- [ ] **Step 1:** testes: `usa o comprimido quando menor`, `usa o original quando a compressão lança`, `usa o original quando o comprimido não é menor`, `recusa acima de 4,3 MB com a mensagem` (texto exato com "X,X MB"), nome e tipo `application/pdf` preservados.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar helper e codec (`DecompressionStream`/`CompressionStream("deflate")`, `OffscreenCanvas` com `imageSmoothingQuality = "high"`, `convertToBlob({ type: "image/jpeg", quality })`). Telas: fase "comprimindo" antes do envio, botão "Comprimindo…"; `CampoUpload` só comprime quando `campo === "folderPdf"`.
- [ ] **Step 4:** PASS; `typecheck`, `lint`, suíte do cms, `build`.
- [ ] **Step 5:** commit.
