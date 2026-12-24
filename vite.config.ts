import { networkInterfaces } from "node:os";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins, loadEnv } from "vite-plus";

// Phones can't open "localhost". While developing, the join link and QR code point at this
// computer's address on the local network instead. Home Wi-Fi ranges are preferred over the
// virtual adapters (WSL, Hyper-V, VPNs) that usually sit in 172.x.
function lanAddress(): string {
  const found: string[] = [];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal) found.push(address.address);
    }
  }
  const rank = (ip: string) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : 2);
  return found.sort((a, b) => rank(a) - rank(b))[0] ?? "";
}

const generated = ["convex/_generated/**", "dist/**"];

// https://viteplus.dev/guide/
export default defineConfig(({ command, mode }) => {
  // With no Convex account the backend runs on this computer, where phones can't reach it
  // directly. The dev server passes their traffic along (see convexAddress in src/App.tsx).
  const convexUrl = loadEnv(mode, process.cwd(), "VITE_").VITE_CONVEX_URL ?? "";
  const localBackend = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.exec(convexUrl)?.[0];

  return {
    define: {
      __LAN_HOST__: JSON.stringify(command === "serve" ? lanAddress() : ""),
    },
    server: {
      // Listen on the local network so phones on the same Wi-Fi can open the remote.
      host: true,
      port: 5173,
      proxy: localBackend ? { "/api": { target: localBackend, ws: true } } : undefined,
    },
    test: {
      // The runtime Convex functions run in is closer to this than to Node.
      environment: "edge-runtime",
      include: ["tests/**/*.test.ts"],
    },
    fmt: {
      ignorePatterns: generated,
    },
    lint: {
      ignorePatterns: generated,
      plugins: ["react", "typescript", "oxc"],
      rules: {
        "react/rules-of-hooks": "error",
        "react/only-export-components": [
          "warn",
          {
            allowConstantExport: true,
          },
        ],
        "vite-plus/prefer-vite-plus-imports": "error",
      },
      options: {
        typeAware: true,
        typeCheck: true,
      },
      jsPlugins: [
        {
          name: "vite-plus",
          specifier: "vite-plus/oxlint-plugin",
        },
      ],
    },
    plugins: lazyPlugins(() => [react(), tailwindcss()]),
  };
});
