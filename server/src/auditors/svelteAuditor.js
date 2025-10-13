'use strict';
const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");
const svelte = require("svelte/compiler");

const FILE_NAME = "svelteAuditor.js";
const AXE_PATH = path.join(__dirname, 'axe.min.js');

/**
 * Convert character offset to line/column from source code
 */
function offsetToLineCol(src, offset) {
    const lines = src.slice(0, offset).split(/\r?\n/);
    const line = lines.length;
    const column = lines[lines.length - 1].length + 1; // 1-based
    return { line, column };
}

/**
 * A robust function to stringify the modified Svelte AST back into HTML.
 */
function stringifyNode(node) {
    if (node.type === 'Text') return node.data;
    if (node.type === 'Comment') return ''; // Comments are stripped out for the audit
    if (node.type === 'Element') {
        const attrs = node.attributes.map(attr => {
            if (attr.value === true) return attr.name;
            // Attribute value may be an array of nodes
            if (Array.isArray(attr.value)) {
                const staticText = attr.value
                    .map(v => (v.type === 'Text' ? v.data : '[dynamic-value]'))
                    .join('');
                return `${attr.name}="${staticText.replace(/"/g, '&quot;')}"`;
            }
            return `${attr.name}="${String(attr.value).replace(/"/g, '&quot;')}"`;
        }).join(' ');

        const children = (node.children || []).map(stringifyNode).join('');
        const voidElements = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
        if (voidElements.has(node.name.toLowerCase())) {
            return `<${node.name}${attrs ? ' ' + attrs : ''}>`;
        }
        return `<${node.name}${attrs ? ' ' + attrs : ''}>${children}</${node.name}>`;
    }
    return '';
}

/**
 * Transforms Svelte source code into plain, augmented HTML for Axe auditing.
 */
function transformSvelteToAugmentedHtml(code) {
    console.log(`[${FILE_NAME}] -> TRANSFORM: Starting Svelte to augmented HTML transformation.`);
    try {
        console.log(`[${FILE_NAME}] --> Step 1: Parsing Svelte component with 'svelte.parse'...`);
        const ast = svelte.parse(code);
        console.log(`[${FILE_NAME}] --> Svelte parsing successful.`);

        let elementsModified = 0;
        console.log(`[${FILE_NAME}] --> Step 2: Traversing AST to inject source location attributes...`);
        svelte.walk(ast.html, {
            enter(node) {
                if (node.type === 'Element') {
                    const { line, column } = offsetToLineCol(code, node.start);
                    
                    const newAttributes = [
                        { type: 'Attribute', name: 'data-source-line', value: [ { type: 'Text', data: String(line) } ], "start": 0, "end": 0 },
                        { type: 'Attribute', name: 'data-source-column', value: [ { type: 'Text', data: String(column) } ], "start": 0, "end": 0 }
                    ];

                    for (const attr of node.attributes) {
                        if (attr.type === 'Attribute') {
                            // Replace dynamic attributes with a static placeholder for the audit
                            if (Array.isArray(attr.value) && attr.value.some(v => v.type === 'MustacheTag')) {
                                newAttributes.push({ ...attr, value: [{ type: 'Text', data: '[dynamic-value]' }] });
                            } else {
                                newAttributes.push(attr);
                            }
                        }
                    }
                    node.attributes = newAttributes;
                    elementsModified++;
                }
            }
        });
        console.log(`[${FILE_NAME}] ---> Injected attributes into ${elementsModified} element(s).`);
        
        console.log(`[${FILE_NAME}] --> Step 3: Serializing augmented AST back to HTML string...`);
        const finalHtml = (ast.html.children || []).map(stringifyNode).join('');
        console.log(`[${FILE_NAME}] -> TRANSFORM: Transformation complete. Final HTML length: ${finalHtml.length}`);
        return finalHtml;

    } catch (err) {
        console.error(`[${FILE_NAME}] XXX Failed to parse or transform Svelte component: ${err.message}`);
        console.error(`[${FILE_NAME}] -> Error Stack: ${err.stack}`);
        return '';
    }
}

/**
 * The main audit function for Svelte files.
 * @param {string} text The original Svelte code.
 * @param {string} fileName The name of the file being audited.
 */
async function runLintOnSvelte(text, fileName) {
    console.log(`\n[${FILE_NAME}] >>>>>>>> Starting Svelte Audit for ${fileName} <<<<<<<<<<`);
    
    console.log(`[${FILE_NAME}] Step 1: Verifying presence of axe-core script at ${AXE_PATH}...`);
    if (!fs.existsSync(AXE_PATH)) {
        console.warn(`[${FILE_NAME}] CRITICAL: axe.min.js not found. Skipping Svelte audit.`);
        return { violations: [] };
    }
    console.log(`[${FILE_NAME}] -> axe.min.js found.`);

    console.log(`[${FILE_NAME}] Step 2: Transforming Svelte to augmented HTML...`);
    const augmentedHtml = transformSvelteToAugmentedHtml(text);
    if (!augmentedHtml.trim()) {
        console.log(`[${FILE_NAME}] -> Transformation produced empty HTML for ${fileName}. Skipping Axe audit.`);
        return { violations: [] };
    }

    try {
        console.log(`[${FILE_NAME}] Step 3: Setting up JSDOM environment and injecting axe-core...`);
        const axeScript = fs.readFileSync(AXE_PATH, "utf8");
        const htmlWrapper = `<!DOCTYPE html><html><body>${augmentedHtml}</body></html>`;
        const dom = new JSDOM(htmlWrapper, { runScripts: "dangerously" });
        const { window } = dom;

        const scriptElement = window.document.createElement("script");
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
            rules: {
                'region': { enabled: false },
                'color-contrast': { enabled: false }
            }
        };
        console.log(`[${FILE_NAME}] Step 4: Running axe.run() with options:`, JSON.stringify(axeOptions));
        const results = await window.axe.run(window.document.body, axeOptions);

        console.log(`[${FILE_NAME}] Step 5: Processing and mapping violations back to source code...`);
        const violations = results.violations.flatMap(violation =>
            violation.nodes.map(node => {
                const selector = node.target[0];
                console.log(`[${FILE_NAME}] --> Processing violation '${violation.id}' on selector '${selector}'`);
                const violatingElement = window.document.querySelector(selector);
                let line = 1, column = 1;

                if (violatingElement) {
                    line = parseInt(violatingElement.getAttribute("data-source-line"), 10) || 1;
                    column = parseInt(violatingElement.getAttribute("data-source-column"), 10) || 1;
                    console.log(`[${FILE_NAME}] ---> Element found. Mapped to Line: ${line}, Column: ${column}.`);
                } else {
                    console.warn(`[${FILE_NAME}] ---> WARN: Could not map selector '${selector}' back to Svelte source.`);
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
        console.log(`[${FILE_NAME}] >>>>>>>> Finished Svelte Audit for ${fileName} <<<<<<<<<<\n`);
        return { violations };
    } catch (err) {
        console.error(`[${FILE_NAME}] XXX Unrecoverable error during Svelte a11y audit for ${fileName}: ${err.message}`);
        console.error(`[${FILE_NAME}] -> Error Stack: ${err.stack}`);
        return { violations: [] };
    }
}

module.exports = { runLintOnSvelte };