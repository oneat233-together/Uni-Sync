import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    inlineCss: true,
    optimizePackageImports: ["lucide-react"],
  },
  webpack: (config) => {
    config.resolve.fallback = {
      ...config.resolve.fallback,
      "@monaco-editor/react": false,
      yjs: false,
      "y-websocket": false,
      "y-monaco": false,
      jspdf: false,
      "jspdf-autotable": false,
    };
    return config;
  },
};

export default nextConfig;
