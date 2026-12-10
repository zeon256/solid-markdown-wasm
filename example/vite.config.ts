import stylex from "@stylexjs/unplugin";
import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import wasm from "vite-plugin-wasm";

export default defineConfig({
  // StyleX must run before solid(): the Solid plugin only compiles JSX files,
  // so `*.stylex.ts` modules would otherwise reach the browser uncompiled.
  plugins: [stylex.vite({ useCSSLayers: true }), wasm(), solid()],
  resolve: {
    dedupe: ["solid-js", "@solidjs/web"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/monaco-editor")) {
            return "monaco-editor";
          }
        },
        assetFileNames(assetInfo) {
          if (assetInfo.name?.endsWith(".wasm")) {
            return "assets/[name][extname]";
          }

          return "assets/[name]-[hash][extname]";
        },
      },
    },
    assetsInlineLimit: 0,
  },
  assetsInclude: ["**/*.wasm"],
  optimizeDeps: {
    exclude: ["markdown-renderer"],
  },
});
