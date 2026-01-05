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
    // 🧩 Copy dashboard and widget templates
    const staticFiles = [
      { src: "src/templates/dashboard.html", dest: "templates/dashboard.html" },
      { src: "src/templates/inlineWidget.html", dest: "templates/inlineWidget.html" }
    ];

    for (const file of staticFiles) {
      const srcPath = path.resolve(__dirname, file.src);
      const destPath = path.resolve(outDir, file.dest);

      // Ensure dest dir exists
      await fs.ensureDir(path.dirname(destPath));

      if (await fs.pathExists(srcPath)) {
        await fs.copy(srcPath, destPath);
        console.log(`✅ Copied ${path.basename(file.src)} to ${file.dest}`);
      } else {
        console.warn(`⚠️ Missing: ${file.src}`);
      }
    }

    console.log("\n✅ Client build complete!");
    console.log("📁 Output folder:", outDir);
  } catch (err) {
    console.error("❌ Client build failed:", err);
    process.exit(1);
  }
})();
