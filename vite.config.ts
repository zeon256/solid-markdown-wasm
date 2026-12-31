import { exec } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";
import solid from "@solidjs/vite-plugin";

export default defineConfig({
  plugins: [
    solid(),
    dts({
      insertTypesEntry: true,
      include: ["src"],
      tsconfigPath: "./tsconfig.app.json",
      // The plugin resolves "markdown-renderer" to markdown-renderer/pkg, which
      // is not published. Point at the copy in dist/ (see copy-wasm-files),
      // which is one directory closer to every emitted file.
      beforeWriteFile: (_filePath, content) => ({
        content: content.replaceAll(
          /(['"])\.\.\/((?:\.\.\/)*)markdown-renderer\/pkg\1/g,
          "$1./$2markdown_renderer.js$1",
        ),
      }),
    }),
    {
      name: "cargo-build",
      buildStart: () => {
        const wasmPath = resolve(
          __dirname,
          "markdown-renderer/pkg/markdown_renderer_bg.wasm",
        );

        if (existsSync(wasmPath)) {
          console.log("✓ WASM already built, skipping cargo build.");

          return;
        }

        return new Promise((resolvePromise, reject) => {
          console.log("Building WASM...");
          exec(
            "cd markdown-renderer && wasm-pack build --target web --release --features sanitize && cd .. && node process_wasm_pkg.js",
            (err, stdout, stderr) => {
              if (err) {
                console.log("Stdout:", stdout);
                console.log("Stderr:", stderr);
                reject(err);
              } else {
                console.log(stdout);
                resolvePromise();
              }
            },
          );
        });
      },
    },
    {
      name: "copy-wasm-files",
      closeBundle: () => {
        return new Promise((resolve, reject) => {
          exec(
            "cp markdown-renderer/pkg/markdown_renderer_bg.wasm markdown-renderer/pkg/markdown_renderer_bg.wasm.d.ts markdown-renderer/pkg/markdown_renderer.js markdown-renderer/pkg/markdown_renderer.d.ts dist/",
            (err) => {
              if (err) {
                console.error("Failed to copy wasm and JS files:", err);
                reject(err);
              } else {
                console.log("✓ Copied .wasm, .js and .d.ts files to dist/");
                resolve();
              }
            },
          );
        });
      },
    },
  ],
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      name: "SolidCmark",
      fileName: (format) => `solid-markdown-wasm.${format}.js`,
      formats: ["es"],
    },
    rollupOptions: {
      external: [
        /^solid-js(\/|$)/,
        /^@solidjs\/web(\/|$)/,
        "markdown-renderer",
      ],
      output: {
        assetFileNames: (assetInfo) => {
          // Keep .wasm files with their original names
          if (assetInfo.name?.endsWith(".wasm")) {
            return "[name][extname]";
          }

          return "assets/[name]-[hash][extname]";
        },
        paths: {
          "markdown-renderer": "./markdown_renderer.js",
        },
      },
    },
    assetsInlineLimit: 0, // Disable inlining of assets (prevents base64 encoding)
  },
  // Ensure .wasm files are treated as assets, not modules
  assetsInclude: ["**/*.wasm"],
});
