# Compressor de PDF no painel antes do envio — desenho curto

**Data:** 11/12/2026 · **Aprovado pelo PO:** opção A e a dependência `pdf-lib` (conversa de 11/12).

## Por quê

A Vercel recusa qualquer requisição a função acima de **4,5 MB** (resposta 413, antes de chegar ao Next). Os folders de evento saem do HTML com 10–14 MB, quase tudo em fotos gravadas sem compressão de imagem. Até aqui era preciso rodar `scripts/comprimir-pdf-folder.py` à mão antes de importar; a importação dos dois folders AGIR de 2027 quebrou com "This page couldn't load" por isso.

## Objetivo

O painel comprime o PDF **no navegador** antes de enviar, com a mesma regra do script, nos dois pontos que recebem folder: **Importar PDF** (Eventos) e o campo **Folder (PDF)** do detalhe do evento.

Fora do escopo: capa (imagem), documentos do CRM, upload direto ao Storage.

## Abordagens consideradas

- **A (escolhida):** comprimir no navegador com `pdf-lib` (abrir/regravar o PDF) + APIs nativas (`DecompressionStream`/`CompressionStream`, canvas para redimensionar e gerar JPEG). Nada muda no servidor.
- B: enviar o original direto ao Supabase Storage e comprimir no servidor — acaba com o limite, mas exige URL assinada, objeto provisório e limpeza.
- C: enviar sem comprimir — o "Baixar folder" do site ficaria com 12 MB. Descartada.

## Como funciona

- Núcleo `comprimirPdf(bytes, codec)` com o **codec injetado** (descompactar, compactar, redimensionar para JPEG, redimensionar cinza): no navegador, APIs nativas; nos testes (Node), `zlib` + `sharp` (já dependência do cms).
- Mesma regra do script: imagens `FlateDecode`, 8 bits, `DeviceRGB` (com ou sem `/SMask`) e acima de 40 KB; largura máxima 1240 px, JPEG qualidade 78; `/SMask` reamostrada em Flate cinza e descartada se toda opaca. Preditor PNG (`/Predictor` ≥ 10) é desfeito; qualquer outro formato de imagem fica intocado. Texto e fontes não são tocados — o texto extraído pelo importador tem de sair idêntico.
- `prepararPdfParaEnvio(file)`: comprime (carregando `pdf-lib` só nessa hora), usa o resultado se for menor; se a compressão falhar, segue com o original. Se o arquivo final passar de **4,3 MB** (margem sob os 4,5 MB), não envia e mostra: "O PDF tem X MB mesmo depois de comprimido; o limite de envio é 4,5 MB."
- Telas: botão mostra "Comprimindo…" e depois "Enviando…".

## Decisões do agente (o PO pode corrigir)

- Comprime **todo** PDF enviado nesses dois pontos, mesmo os pequenos (o folder também é o "Baixar folder" do site).
- Mensagem de limite e rótulo "Comprimindo…" escritos pelo agente.
