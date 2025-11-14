// server/esbuild.config.js
const { build } = require("esbuild");
const fs = require("fs-extra");
const path = require("path");

const externals = [
  // 🔧 ESLint core + plugins (keep unbundled for dynamic require)
  "eslint",
  "@babel/eslint-parser",
  "@typescript-eslint/parser",
  "eslint-plugin-jsx-a11y",

  // VSCode and core template engines
  "vscode",
  "react",
  "react-dom",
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
    console.log("[esbuild] Building LSP Server...");

    const outDir = path.resolve(__dirname, "out");
    await fs.remove(outDir);
    await fs.ensureDir(outDir);

    // 🧱 1️⃣ Bundle server
    await build({
      entryPoints: ["src/server.js"],
      bundle: true,
      platform: "node",
      target: "node18",
      outfile: path.join(outDir, "server.js"),
      external: externals,
      sourcemap: true,
      format: "cjs",
      logLevel: "info",
      banner: {
        js: `"use strict";\n// ⚙️ Satya A11y Linter LSP build via esbuild`,
      },
    });

    // 🧩 2️⃣ Copy jsdom worker file (for axe or HTML parsing)
    const jsdomWorkerSrc = path.resolve(
      __dirname,
      "../node_modules/jsdom/lib/jsdom/living/xhr/xhr-sync-worker.js"
    );
    const jsdomWorkerDest = path.resolve(outDir, "xhr-sync-worker.js");
    if (fs.existsSync(jsdomWorkerSrc)) {
      await fs.copy(jsdomWorkerSrc, jsdomWorkerDest);
      console.log("📦 Copied jsdom xhr-sync-worker.js successfully.");
    } else {
      console.warn("⚠️ jsdom worker not found! Check node_modules/jsdom path.");
    }

    // 🧠 3️⃣ Copy local axe.min.js (legacy audit fallback)
    const localAxeSrc = path.resolve(__dirname, "assets/axe.min.js");
    const localAxeDest = path.resolve(outDir, "axe.min.js");
    if (await fs.pathExists(localAxeSrc)) {
      await fs.copy(localAxeSrc, localAxeDest);
      console.log("📦 Copied local axe.min.js successfully.");
    } else {
      console.warn("⚠️ Local axe.min.js not found in server/assets.");
    }

    // ✅ 4️⃣ Copy runtime dependencies (for non-bundled modules)
    const depsToCopy = [
      "@vue",
      "jsdom",
      "eslint",
      "@babel/eslint-parser",
      "@typescript-eslint/parser",
      "eslint-plugin-jsx-a11y"
    ];

    console.log("\n📦 Copying runtime dependencies...");
    for (const dep of depsToCopy) {
      const src = path.resolve(__dirname, "node_modules", dep);
      const dest = path.resolve(outDir, "node_modules", dep);
      if (await fs.pathExists(src)) {
        await fs.copy(src, dest);
        console.log(`✅ Copied dependency: ${dep}`);
      } else {
        console.warn(`⚠️ Dependency ${dep} not found in node_modules.`);
      }
    }

    console.log("\n✅ Build complete!");
    console.log("📁 Output folder:", outDir);
  } catch (err) {
    console.error("❌ Build failed:", err);
    process.exit(1);
  }
})();
