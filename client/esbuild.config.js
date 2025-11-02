const { build } = require("esbuild");
const fs = require("fs-extra");
const path = require("path");

(async () => {
  try {
    console.log("--------------------------------------------------");
    console.log("[esbuild] Building VSCode Client...");

    const outDir = path.resolve(__dirname, "out");
    await fs.remove(outDir);
    await fs.ensureDir(outDir);

    // 🧱 Bundle main extension entrypoint
    await build({
      entryPoints: ["src/extension.js"],
      bundle: true,
      platform: "node",
      target: "node18",
      format: "cjs",
      outfile: path.join(outDir, "extension.js"),
      sourcemap: true,
      external: ["vscode"],
      banner: {
        js: `"use strict";\n// ⚙️ A11y Linter Client build via esbuild`,
      },
    });

    // 🧩 Copy dashboard and widget files
    const staticFiles = [
      "src/dashboard.html",
      "src/inlineWidget.html",
      "src/dashboardPanel.js",
      "src/widgetManager.js"
    ];

    for (const file of staticFiles) {
      const src = path.resolve(__dirname, file);
      const dest = path.resolve(outDir, path.basename(file));
      if (await fs.pathExists(src)) {
        await fs.copy(src, dest);
        console.log(`✅ Copied ${path.basename(file)} successfully.`);
      } else {
        console.warn(`⚠️ Missing: ${file}`);
      }
    }

    console.log("\n✅ Client build complete!");
    console.log("📁 Output folder:", outDir);
  } catch (err) {
    console.error("❌ Client build failed:", err);
    process.exit(1);
  }
})();
