'use strict';

const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const { parse } = require('angular-html-parser');

const FILE_NAME = 'angularAuditor.js';
const AXE_PATH = path.join(__dirname, 'axe.min.js');

/**
 * Recursively serializes an AST node from 'angular-html-parser' back into an HTML string.
 * @param {object} node The AST node to serialize.
 * @returns {string} The resulting HTML string.
 */
function serializeNode(node) {
    if (node.type === 'text') return node.value || '';
    if (node.type !== 'element') {
        return node.children && Array.isArray(node.children) ? node.children.map(serializeNode).join('') : '';
    }

    const tagName = node.name || 'div';
    const attrsArray = Array.isArray(node.attrs) ? node.attrs : [];
    const attrs = attrsArray.map(attr => {
        const val = attr.value == null ? '' : String(attr.value);
        if (val === '') return attr.name;
        const sanitizedValue = val.replace(/"/g, '&quot;');
        return `${attr.name}="${sanitizedValue}"`;
    }).join(' ');

    const childrenHtml = Array.isArray(node.children) ? node.children.map(serializeNode).join('') : '';
    const voidElements = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
    const attrsString = attrs ? ` ${attrs}` : '';

    if (voidElements.has(tagName.toLowerCase())) {
        return `<${tagName}${attrsString}>`;
    }
    return `<${tagName}${attrsString}>${childrenHtml}</${tagName}>`;
}

/**
 * Parses an Angular template, injects source location attributes, and serializes it back to HTML.
 * @param {string} code The raw Angular template code.
 * @returns {string} The augmented HTML string.
 */
function transformAngularToAugmentedHtml(code) {
    console.log(`[${FILE_NAME}] -> TRANSFORM: Starting Angular template to augmented HTML transformation.`);
    let parsed;
    try {
        console.log(`[${FILE_NAME}] --> Step 1: Parsing Angular template with 'angular-html-parser'...`);
        parsed = parse(code, { canParseAsEnclosedTag: true, recognizeSelfClosing: true });
    } catch (err) {
        console.warn(`[${FILE_NAME}] XXX Angular parser FAILED: ${err.message}. Aborting transformation.`);
        return '';
    }

    if (parsed.errors.length > 0) {
        console.warn(`[${FILE_NAME}] --> WARNING: Parser found ${parsed.errors.length} issue(s) in the template. Proceeding with partial AST.`);
        parsed.errors.forEach(e => console.warn(`    - ${e.msg}`));
    } else {
        console.log(`[${FILE_NAME}] --> Parser completed successfully with no errors.`);
    }

    let augmentedElements = 0;
    function traverseAndAugment(nodes) {
        if (!Array.isArray(nodes)) return;
        for (const node of nodes) {
            if (!node || typeof node !== 'object') continue;
            if (node.type === 'element') {
                node.attrs = Array.isArray(node.attrs) ? node.attrs : [];
                if (node.sourceSpan && node.sourceSpan.start) {
                    const { line, col } = node.sourceSpan.start;
                    node.attrs.push({ name: 'data-source-line', value: String((line || 0) + 1) });
                    node.attrs.push({ name: 'data-source-column', value: String((col || 0) + 1) });
                    augmentedElements++;
                }
            }
            if (Array.isArray(node.children)) {
                traverseAndAugment(node.children);
            }
        }
    }

    console.log(`[${FILE_NAME}] --> Step 2: Traversing AST to augment elements with source locations...`);
    const rootNodes = Array.isArray(parsed.rootNodes) ? parsed.rootNodes : [];
    traverseAndAugment(rootNodes);
    console.log(`[${FILE_NAME}] ---> Augmented ${augmentedElements} element(s) with data attributes.`);

    console.log(`[${FILE_NAME}] --> Step 3: Serializing augmented AST back to HTML string...`);
    const finalHtml = rootNodes.map(serializeNode).join('');
    console.log(`[${FILE_NAME}] -> TRANSFORM: Transformation complete. Final HTML length: ${finalHtml.length}`);
    return finalHtml;
}

/**
 * Runs the full analysis pipeline: transform and then audit with axe-core.
 * @param {string} originalAngularText The original Angular template text.
 * @param {string} fileName The name of the file being audited.
 * @returns {Promise<{violations: Array}>}
 */
async function runAxeCoreAnalysis(originalAngularText, fileName) {
    console.log(`[${FILE_NAME}] Step 1: Transforming Angular template for file: ${fileName}...`);
    const augmentedHtml = transformAngularToAugmentedHtml(originalAngularText);
    if (!augmentedHtml.trim()) {
        console.log(`[${FILE_NAME}] Transformation produced empty HTML for ${fileName}. Skipping axe audit.`);
        return { violations: [] };
    }

    console.log(`[${FILE_NAME}] Step 2: Verifying presence of axe-core script at ${AXE_PATH}...`);
    if (!fs.existsSync(AXE_PATH)) {
        console.warn(`[${FILE_NAME}] CRITICAL: axe.min.js not found. Skipping axe run.`);
        return { violations: [] };
    }
    console.log(`[${FILE_NAME}] -> axe.min.js found.`);

    try {
        console.log(`[${FILE_NAME}] Step 3: Setting up JSDOM environment and injecting axe-core...`);
        const axeScript = fs.readFileSync(AXE_PATH, 'utf8');
        const htmlWrapper = `<!DOCTYPE html><html><body>${augmentedHtml}</body></html>`;
        const dom = new JSDOM(htmlWrapper, { runScripts: 'dangerously' });
        const { window } = dom;

        const scriptElement = window.document.createElement('script');
        scriptElement.textContent = axeScript;
        window.document.head.appendChild(scriptElement);

        console.log(`[${FILE_NAME}] -> Waiting for axe-core to initialize in JSDOM...`);
        await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Timeout waiting for axe-core to load')), 5000);
            const interval = setInterval(() => {
                if (window.axe) {
                    clearInterval(interval);
                    clearTimeout(timeout);
                    console.log(`[${FILE_NAME}] -> axe-core initialized successfully.`);
                    resolve();
                }
            }, 50);
        });

        const axeOptions = {
            rules: { 'region': { enabled: false }, 'color-contrast': { enabled: false } }
        };
        console.log(`[${FILE_NAME}] Step 4: Running axe.run() with options:`, JSON.stringify(axeOptions));
        const results = await window.axe.run(window.document.body, axeOptions);
        console.log(`[${FILE_NAME}] <<< Axe audit completed. Found ${results.violations.length} raw violation(s).`);

        console.log(`[${FILE_NAME}] Step 5: Processing and mapping violations back to source code...`);
        const violations = results.violations.flatMap(violation =>
            violation.nodes.map(node => {
                const selector = node.target[0];
                console.log(`[${FILE_NAME}] --> Processing violation '${violation.id}' on selector '${selector}'`);
                let line = 1, column = 1;
                const violatingElement = window.document.querySelector(selector);
                if (violatingElement) {
                    line = parseInt(violatingElement.getAttribute('data-source-line'), 10) || 1;
                    column = parseInt(violatingElement.getAttribute('data-source-column'), 10) || 1;
                    console.log(`[${FILE_NAME}] ---> Element found. Mapped to Line: ${line}, Column: ${column}.`);
                } else {
                    console.warn(`[${FILE_NAME}] ---> WARN: Could not find element in JSDOM for selector: ${selector}. Cannot map to source.`);
                }
                return {
                    id: violation.id,
                    impact: violation.impact,
                    description: violation.description,
                    help: violation.help,
                    nodes: [{ line, column, html: node.html }],
                };
            })
        );
        console.log(`[${FILE_NAME}] -> Finished processing. Returning ${violations.length} mapped violation(s).`);
        return { violations };
    } catch (err) {
        console.error(`[${FILE_NAME}] XXX Unrecoverable error during axe-core analysis for ${fileName}: ${err.message}`);
        console.error(`[${FILE_NAME}] -> Error Stack: ${err.stack}`);
        return { violations: [] };
    }
}

/**
 * The main exported linter function for Angular.
 * @param {string} text The file content.
 * @param {string} fileName The name of the file.
 * @returns {Promise<{violations: Array}>}
 */
async function runLinterOnAngular(text, fileName) {
    console.log(`\n[${FILE_NAME}] >>>>>>>> Starting Angular Audit for ${fileName} <<<<<<<<<<`);
    const results = await runAxeCoreAnalysis(text, fileName);
    console.log(`[${FILE_NAME}] >>>>>>>> Finished Angular Audit for ${fileName} <<<<<<<<<<\n`);
    return results;
}

module.exports = { runLinterOnAngular };