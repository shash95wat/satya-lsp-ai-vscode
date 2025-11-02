// server/esbuild.config.js
const { build } = require("esbuild");
const fs = require("fs-extra");
const path = require("path");

const externals = [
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
  // 🆕 additional template engines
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

    // 🧹 Clean output directory
    const outDir = path.resolve(__dirname, "out");
    await fs.remove(outDir);
    await fs.ensureDir(outDir);

    // 🧱 Build server bundle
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

    // 🧩 Copy jsdom worker file (needed for XMLHttpRequest)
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

    // 🧠 Copy local axe.min.js (important for audit)
    const localAxeSrc = path.resolve(__dirname, "assets/axe.min.js");
    const localAxeDest = path.resolve(outDir, "axe.min.js");
    if (await fs.pathExists(localAxeSrc)) {
      await fs.copy(localAxeSrc, localAxeDest);
      console.log("📦 Copied local axe.min.js successfully.");
    } else {
      console.warn("⚠️ Local axe.min.js not found in server/assets.");
    }

    // ✅ Copy optional runtime dependencies
    const depsToCopy = ["@vue", "jsdom"];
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
