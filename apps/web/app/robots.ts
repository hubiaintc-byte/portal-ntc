import type { MetadataRoute } from "next";

import { urlPublicaDoSite } from "@/lib/imagemOpenGraph";

/** /robots.txt — libera o site inteiro, menos as rotas de API, e aponta o sitemap. */
export default function robots(): MetadataRoute.Robots {
  const base = urlPublicaDoSite().replace(/\/$/, "");
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
