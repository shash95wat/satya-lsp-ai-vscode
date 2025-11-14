'use strict';

/**
 * JSX Accessibility Auditor (Axe-Compatible Output)
 * -------------------------------------------------
 * ✅ Uses eslint-plugin-jsx-a11y in "recommended" mode
 * ✅ Flags all official recommended accessibility violations
 * ✅ Axe-core–compatible output format
 * ✅ React-aware & fragment-safe
 */

const { ESLint } = require('eslint');
const path = require('path');

const FILE_NAME = 'jsxAuditor.js';

async function runEslintOnJsx(code, fileName) {
  console.log(`\n[${FILE_NAME}] >>> Starting ESLint A11y audit for: ${fileName}`);

  // --- Skip non-JSX code to avoid noise ---
  if (!/<[A-Za-z]/.test(code)) {
    console.log(`[${FILE_NAME}] ⚪ No JSX detected — skipping audit.`);
    return { violations: [] };
  }

  // --- Load jsx-a11y plugin safely ---
  let jsxA11yPath;
  try {
    jsxA11yPath = require.resolve('eslint-plugin-jsx-a11y');
  } catch {
    console.error(`[${FILE_NAME}] ❌ Missing eslint-plugin-jsx-a11y. Install it first.`);
    return { violations: [] };
  }

  const plugin = require(jsxA11yPath);
  console.log(`[${FILE_NAME}] ✅ Loaded eslint-plugin-jsx-a11y (${Object.keys(plugin.rules).length} rules)`);

  try {
    // --- ESLint Config: Recommended Rule Set ---
    const eslint = new ESLint({
      useEslintrc: false,
      baseConfig: {},
      overrideConfig: {
        parser: require.resolve('@babel/eslint-parser'),
        parserOptions: {
          ecmaVersion: 2020,
          sourceType: 'module',
          ecmaFeatures: { jsx: true },
          requireConfigFile: false,
          babelOptions: { presets: [require.resolve('@babel/preset-react')] },
        },
        plugins: ['jsx-a11y'],
        extends: ['plugin:jsx-a11y/recommended'], // ✅ All recommended rules
        settings: {
          react: { version: 'detect' },
        },
      },
      resolvePluginsRelativeTo: path.dirname(jsxA11yPath),
    });

    console.log(`[${FILE_NAME}] ▶ Running ESLint with recommended rules...`);
    const results = await eslint.lintText(code, { filePath: fileName });
    const messages = results[0]?.messages || [];
    console.log(`[${FILE_NAME}] ✅ ESLint finished — ${messages.length} issue(s) found.`);

    // --- Axe-like impact mapping ---
    const impactMap = {
      'jsx-a11y/alt-text': 'critical',
      'jsx-a11y/aria-role': 'serious',
      'jsx-a11y/aria-props': 'serious',
      'jsx-a11y/anchor-has-content': 'critical',
      'jsx-a11y/anchor-is-valid': 'serious',
      'jsx-a11y/tabindex-no-positive': 'moderate',
      'jsx-a11y/no-autofocus': 'minor',
      'jsx-a11y/media-has-caption': 'serious',
      'jsx-a11y/label-has-associated-control': 'serious',
      'jsx-a11y/button-has-type': 'moderate',
      'jsx-a11y/control-has-associated-label': 'serious',
      'jsx-a11y/heading-has-content': 'moderate',
      'jsx-a11y/no-noninteractive-tabindex': 'moderate',
      'jsx-a11y/no-static-element-interactions': 'moderate',
    };

    // --- Convert ESLint messages → Axe-compatible format ---
    const violations = messages.map((m) => {
      const ruleKey = m.ruleId?.replace('jsx-a11y/', '');
      const meta = plugin.rules?.[ruleKey]?.meta || {};

      const description =
        m.message?.trim() ||
        meta.docs?.description ||
        'Accessibility issue detected.';

      const help =
        meta.docs?.description ||
        m.message ||
        'Accessibility rule violated.';

      const helpUrl =
        meta.docs?.url ||
        (m.ruleId
          ? `https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/tree/main/docs/rules/${ruleKey}.md`
          : '');

      const impact =
        impactMap[m.ruleId] || (m.severity === 2 ? 'serious' : 'moderate');

      return {
        id: m.ruleId || 'jsx-a11y/unknown',
        impact,
        description,
        help,
        helpUrl,
        nodes: [
          {
            line: m.line || 1,
            column: m.column || 1,
            endLine: m.endLine || m.line || 1,
            endColumn: m.endColumn || m.column || 1,
            html: code.split('\n')[m.line - 1]?.trim() || '',
          },
        ],
      };
    });

    console.log(`\n[${FILE_NAME}] ✅ Returning ${violations.length} recommended violation(s).`);
    return { violations };
  } catch (err) {
    console.error(`[${FILE_NAME}] ❌ ESLint audit failed: ${err.message}`);
    console.error(err.stack);
    return { violations: [] };
  }
}

module.exports = { runEslintOnJsx };
