import type { NextConfig } from "next";

// Taille maximale d'un téléversement (Mo). Doit être connue à la compilation :
// la limite est figée dans le serveur autonome produit par `next build`.
const maxUploadMb = Number(process.env.MAX_UPLOAD_MB) || 20;

const nextConfig: NextConfig = {
  // Image Docker autonome (serveur Node minimal)
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // Sans ce réglage, Next refuse tout envoi de plus de 1 Mo (HTTP 413) avant
      // même d'appeler l'action : les dépôts de documents échouaient sans message.
      // Marge de 5 Mo pour l'encodage multipart et les autres champs du formulaire.
      bodySizeLimit: `${maxUploadMb + 5}mb`,
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
