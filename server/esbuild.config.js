// server/esbuild.config.js
const { build } = require("esbuild");
const fs = require("fs-extra");
const path = require("path");
const { execSync } = require("child_process");

const externals = [
  // 🔧 ESLint core + plugins + runtime deps
  "eslint",
  "@babel/eslint-parser",
  "@typescript-eslint/parser",
  "eslint-plugin-jsx-a11y",
  "jsdom",
  "axe-core",
  "vscode",
  "vscode-languageserver",
  "vscode-languageserver-textdocument",

  // Template Engines (Required for @vue/compiler-sfc to build without errors)
  "react",
  "react-dom",
  "react-dom/server",
  "velocityjs",
  "dustjs-linkedin",
  "atpl",
  "liquor",
  "twig",
  "ejs",
  "eco",
  "jazz",
  "jqtpl",
  "hamljs",
  "hamlet",
  "whiskers",
  "haml-coffee",
  "hogan.js",
  "templayed",
  "handlebars",
  "walrus",
  "mustache",
  "just",
  "ect",
  "mote",
  "toffee",
  "dot",
  "bracket-template",
  "ractive",
  "htmling",
  "babel-core",
  "plates",
  "vash",
  "slm",
  "marko",
  "teacup/lib/express",
  "coffee-script",
  "squirrelly",
  "twing"
];

(async () => {
  try {
    console.log("--------------------------------------------------");
    console.log("[esbuild] Building LSP Server (Robust Automation)...");

    const outDir = path.resolve(__dirname, "out");
    await fs.remove(outDir);
    await fs.ensureDir(outDir);

    // 🧱 1️⃣ Bundle server code (but exclude deps to avoid issues)
    await build({
      entryPoints: ["src/server.js"],
      bundle: true,
      platform: "node",
      target: "node18",
      outfile: path.join(outDir, "server.js"),
      external: externals,
      sourcemap: false, // 🚀 Size Optimization: No Source Maps
      format: "cjs",
      logLevel: "info",
      banner: {
        js: `"use strict";\n// ⚙️ Satya A11y Linter LSP build via esbuild`,
      },
    });

    console.log("✅ Server code bundled.");

    // 🧩 2️⃣ Copy Assets (axe, jsdom worker)
    const assetsDir = path.resolve(__dirname, "assets");
    const outAssetsDir = path.join(outDir); // Put generic assets in root of out or assets? 
    // Legacy logic put axe.min.js in root of out, lets stick to that.

    // Copy local axe.min.js if exists
    if (await fs.pathExists(path.join(assetsDir, "axe.min.js"))) {
      await fs.copy(path.join(assetsDir, "axe.min.js"), path.join(outDir, "axe.min.js"));
      console.log("📦 Copied local axe.min.js");
    }

    // Copy jsdom worker if possible (optional fallback)
    try {
      const jsdomWorkerSrc = require.resolve("jsdom/lib/jsdom/living/xhr/xhr-sync-worker.js");
      if (jsdomWorkerSrc) {
        await fs.copy(jsdomWorkerSrc, path.join(outDir, "xhr-sync-worker.js"));
        console.log("📦 Copied jsdom xhr-sync-worker.js");
      }
    } catch (e) {
      console.warn("⚠️ Could not resolve jsdom worker path automatically.");
    }

    // 🚀 3️⃣ AUTOMATED DEPENDENCY PACKAGING
    // Instead of fragile copying, we install production deps into `out/`
    console.log("\n📦 Installing production dependencies into /out...");

    // Copy package.json to out
    await fs.copy(path.resolve(__dirname, "package.json"), path.join(outDir, "package.json"));

    // Copy package-lock.json if exists for stability
    if (await fs.pathExists(path.resolve(__dirname, "package-lock.json"))) {
      await fs.copy(path.resolve(__dirname, "package-lock.json"), path.join(outDir, "package-lock.json"));
    }

    // Run npm install --production inside out/
    // --no-bin-links avoids symlink issues on Windows/VSCE
    // --omit=dev ensures only runtime deps
    execSync("npm install --omit=dev --no-bin-links", {
      cwd: outDir,
      stdio: "inherit"
    });

    console.log("✅ Production dependencies installed successfully.");

    // Cleanup package.json from out (optional, vsce ignores it usually if main is correct, but let's keep it clean)
    // Actually, keep it so node knows it's a package context if needed, but remove package-lock to save space?
    // Let's remove both to keep the VSIX clean, node_modules is self-contained now.
    await fs.remove(path.join(outDir, "package.json"));
    await fs.remove(path.join(outDir, "package-lock.json"));

    console.log("\n✅ Build & Packaging logic complete!");
    console.log("📁 Output ready at:", outDir);

  } catch (err) {
    console.error("❌ Build failed:", err);
    process.exit(1);
  }
})();
