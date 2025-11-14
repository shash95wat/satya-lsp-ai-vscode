const fs = require("fs-extra");
const path = require("path");

const outDir = path.resolve(__dirname, "../out/node_modules");

const depsToCopy = [
  "eslint",
  "eslint-plugin-jsx-a11y",
  "@babel/eslint-parser",
  "@typescript-eslint/parser"
];

(async () => {
  console.log("\n📦 Copying runtime ESLint dependencies to /out...");
  await fs.ensureDir(outDir);

  for (const dep of depsToCopy) {
    const src = path.resolve(__dirname, "../../node_modules", dep); // 👈 fixed path
    const dest = path.join(outDir, dep);
    if (await fs.pathExists(src)) {
      await fs.copy(src, dest);
      console.log(`✅ Copied ${dep}`);
    } else {
      console.warn(`⚠️ Missing dependency: ${dep}`);
    }
  }

  console.log("✅ ESLint runtime dependencies ready.\n");
})();
