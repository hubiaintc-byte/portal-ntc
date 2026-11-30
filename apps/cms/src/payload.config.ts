import path from "node:path";
import { fileURLToPath } from "node:url";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { resendAdapter } from "@payloadcms/email-resend";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { s3Storage } from "@payloadcms/storage-s3";
import { en } from "@payloadcms/translations/languages/en";
import { pt } from "@payloadcms/translations/languages/pt";
import { buildConfig } from "payload";
import sharp from "sharp";

import { Areas } from "./collections/Areas";
import { AuditLog } from "./collections/AuditLog";
import { ClientesCrm } from "./collections/ClientesCrm";
import { Clientes } from "./collections/Clientes";
import { Conteudos } from "./collections/Conteudos";
import { DocumentosComerciais } from "./collections/DocumentosComerciais";
import { EnviosEmail } from "./collections/EnviosEmail";
import { Especialistas } from "./collections/Especialistas";
import { Eventos } from "./collections/Eventos";
import { EventosComerciais } from "./collections/EventosComerciais";
import { FinContas } from "./collections/financeiro/FinContas";
import { FinMovimentos } from "./collections/financeiro/FinMovimentos";
import { FinCustos } from "./collections/financeiro/FinCustos";
import { FinEventos } from "./collections/financeiro/FinEventos";
import { FinFaturamentos } from "./collections/financeiro/FinFaturamentos";
import { FinPagamentos } from "./collections/financeiro/FinPagamentos";
import { FinReceitas } from "./collections/financeiro/FinReceitas";
import { Leads } from "./collections/Leads";
import { LinhaDoTempo } from "./collections/LinhaDoTempo";
import { Media } from "./collections/Media";
import { ModelosEmail } from "./collections/ModelosEmail";
import { Modulos } from "./collections/Modulos";
import { EnviosProposta } from "./collections/EnviosProposta";
import { Passkeys } from "./collections/Passkeys";
import { InscricoesAviso } from "./collections/InscricoesAviso";
import { Programas } from "./collections/Programas";
import { Propostas } from "./collections/Propostas";
import { TentativasAcesso } from "./collections/TentativasAcesso";
import { Users } from "./collections/Users";
import { VersoesProposta } from "./collections/VersoesProposta";
import { CorpoDocente } from "./globals/CorpoDocente";
import { Home } from "./globals/Home";
import { OGrupo } from "./globals/OGrupo";
import { Rodape } from "./globals/Rodape";
import { manterRlsLigado } from "./lib/cms/compatibilidadeSchema";
import { lexicalRestrictiveFeatures } from "./shared/lexical-config";

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);

const bucket = process.env.SUPABASE_BUCKET || "ntc-portal-media";
// Bucket dedicado e privado para documentos comerciais (propostas, contratos,
// empenhos). Sem SUPABASE_BUCKET_PRIVADO o plugin precisa de algum nome, mas
// nenhum arquivo chega a ele: o hook `protegerDocumentoComercial` recusa o
// upload antes (falha fechada, desde 19/10/2026). Ver CLAUDE.md §12.
const bucketPrivado = process.env.SUPABASE_BUCKET_PRIVADO || "documentos-comerciais-sem-bucket";

/**
 * Configuração do Payload 3 — Portal Grupo NTC · Sprint F.
 *
 * Banco: Supabase Postgres SP (sa-east-1) via pooler PgBouncer porta 6543.
 * Mídia: Supabase Storage via endpoint S3-compatible.
 * Editor: Lexical restritivo (sem cores/fontes editáveis pelo editor).
 *
 * Coleções editoriais (Area, Programa, Modulo, Evento, Especialista, Conteudo,
 * Cliente) e operacionais (Lead, AuditLog) + Globals (Home, Rodape) conforme
 * docs/11_Schema_Payload_CMS_v1.md §§4-14.
 */
// EMAIL_REMETENTE no formato 'Nome <email@dominio>'. Sem RESEND_API_KEY o
// Payload mantém o comportamento default (e-mail logado no console) — dev
// continua testável e nada quebra em prod até a chave existir.
const remetente = process.env.EMAIL_REMETENTE ?? "Painel NTC <nao-responda@institutontc.com.br>";
const mRemetente = remetente.match(/^(.*)<([^>]+)>\s*$/);

export default buildConfig({
  serverURL: process.env.PAYLOAD_PUBLIC_SERVER_URL,
  ...(process.env.RESEND_API_KEY
    ? {
        email: resendAdapter({
          apiKey: process.env.RESEND_API_KEY,
          defaultFromAddress: mRemetente?.[2]?.trim() ?? remetente,
          defaultFromName: mRemetente?.[1]?.trim() ?? "Painel NTC",
        }),
      }
    : {}),
  // A UI do admin Payload foi removida — o painel próprio em / (route group
  // (painel)) é o único admin. `user` continua definindo a collection de
  // autenticação usada por payload.login()/payload.auth().
  admin: {
    user: Users.slug,
  },
  i18n: {
    fallbackLanguage: "pt",
    supportedLanguages: { pt, en },
  },
  collections: [
    Users,
    Passkeys,
    InscricoesAviso,
    Media,
    Areas,
    Programas,
    Modulos,
    Eventos,
    Especialistas,
    Conteudos,
    Clientes,
    Leads,
    ClientesCrm,
    Propostas,
    VersoesProposta,
    EnviosProposta,
    DocumentosComerciais,
    EventosComerciais,
    ModelosEmail,
    EnviosEmail,
    LinhaDoTempo,
    FinEventos,
    FinReceitas,
    FinFaturamentos,
    FinCustos,
    FinPagamentos,
    FinContas,
    FinMovimentos,
    TentativasAcesso,
    AuditLog,
  ],
  globals: [Home, OGrupo, CorpoDocente, Rodape],
  editor: lexicalEditor({ features: () => lexicalRestrictiveFeatures }),
  sharp,
  secret: process.env.PAYLOAD_SECRET || "",
  typescript: {
    outputFile: path.resolve(dirname, "../../../packages/types/src/payload-types.ts"),
  },
  graphQL: {
    // O painel não usa GraphQL; desligado para não abrir caminho paralelo de
    // login/leitura (ver lib/cms/rotasApiBloqueadas.ts).
    disable: true,
    schemaOutputFile: path.resolve(dirname, "generated-schema.graphql"),
  },
  db: postgresAdapter({
    // push desabilitado por padrão (dev-mode do drizzle re-puxa o schema a cada
    // request e um push acidental pode descartar dados). Sincronização de schema
    // é manual e pontual: PAYLOAD_DB_PUSH=1 pnpm payload:push:schema.
    push: process.env.PAYLOAD_DB_PUSH === "1",
    // RLS ligado em todas as tabelas — ver compatibilidadeSchema.ts. Sem isto
    // o push desligaria o RLS das 126 tabelas, em silêncio.
    afterSchemaInit: [manterRlsLigado],
    pool: {
      connectionString: process.env.DATABASE_URI || "",
    },
  }),
  plugins: [
    s3Storage({
      collections: {
        media: {
          prefix: "media",
          // disableLocalStorage: os arquivos vivem SÓ no Supabase Storage,
          // não há cópia em apps/cms/media/. Sem isto, o admin tenta servir
          // as variantes do disco local (que não existem) e responde 500
          // em GET /api/media/file/X-400x460.png — embora o upload ao
          // Supabase tenha sido bem-sucedido. Com isto, admin e front usam
          // a URL pública via generateFileURL.
          disableLocalStorage: true,
          // disablePayloadAccessControl: o Payload deixa de servir
          // /api/media/file/X e o front consome a URL pública do
          // Supabase Storage direto. O bucket ntc-portal-media é
          // público para leitura.
          disablePayloadAccessControl: true,
          // generateFileURL: o adapter padrão devolve a URL do
          // endpoint S3 (.../storage/v1/s3/...) que requer assinatura.
          // O Supabase expõe um endpoint público em
          // .../storage/v1/object/public/<bucket>/<path> — usamos esse
          // para que <Image src> funcione no front sem assinar.
          generateFileURL: ({ filename, prefix }) => {
            const supabaseUrl = process.env.SUPABASE_URL ?? "";
            const bucketName = process.env.SUPABASE_BUCKET || "ntc-portal-media";
            const fullPath = prefix ? `${prefix}/${filename}` : filename;
            return `${supabaseUrl}/storage/v1/object/public/${bucketName}/${fullPath}`;
          },
        },
      },
      bucket,
      config: {
        endpoint: process.env.SUPABASE_S3_ENDPOINT || "",
        region: process.env.SUPABASE_S3_REGION || "sa-east-1",
        credentials: {
          accessKeyId: process.env.SUPABASE_S3_ACCESS_KEY_ID || "",
          secretAccessKey: process.env.SUPABASE_S3_SECRET_ACCESS_KEY || "",
        },
        forcePathStyle: true,
      },
    }),
    // Plugin separado (bucket próprio) para documentos comerciais — nunca
    // compartilha bucket com `media`, que é público para leitura. Enquanto
    // SUPABASE_BUCKET_PRIVADO não existir, bucketPrivado cai no bucket
    // público como fallback (ver comentário acima da constante).
    s3Storage({
      collections: {
        "documentos-comerciais": {
          prefix: "documentos-comerciais",
          disableLocalStorage: true,
        },
      },
      bucket: bucketPrivado,
      config: {
        endpoint: process.env.SUPABASE_S3_ENDPOINT || "",
        region: process.env.SUPABASE_S3_REGION || "sa-east-1",
        credentials: {
          accessKeyId: process.env.SUPABASE_S3_ACCESS_KEY_ID || "",
          secretAccessKey: process.env.SUPABASE_S3_SECRET_ACCESS_KEY || "",
        },
        forcePathStyle: true,
      },
    }),
    // Precisa vir depois dos s3Storage — ver compatibilidadeSchema.ts.
  ],
});
