'use strict';

const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");
const { parse: parseSFC } = require("@vue/compiler-sfc");
const { baseParse, NodeTypes } = require("@vue/compiler-dom");

const FILE_NAME = "vueA11yAuditor.js";
const AXE_PATH = path.join(__dirname, 'axe.min.js');

function stringifyNode(node) {
    if (!node) return "";
    if (node.type === NodeTypes.TEXT) return node.content;
    if (node.type === NodeTypes.INTERPOLATION) return `{{${stringifyNode(node.content)}}}`;
    if (node.type === NodeTypes.SIMPLE_EXPRESSION) return node.content;
    if (node.type === NodeTypes.COMMENT) return ""; // Strip comments for audit

    if (node.type === NodeTypes.ELEMENT) {
        const attrs = node.props.map(p => {
            if (p.type === NodeTypes.ATTRIBUTE) {
                return p.value ? `${p.name}="${p.value.content}"` : p.name;
            }
            // For directives like v-if, etc., we can return a placeholder or nothing
            if (p.type === NodeTypes.DIRECTIVE) {
                return `[${p.name}]`; // Represent directives as a placeholder attribute
            }
            return "";
        }).filter(Boolean).join(" ");
        const children = node.children.map(stringifyNode).join("");

        const voidElements = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
        const tag = node.tag;
        const attrsString = attrs ? " " + attrs : "";

        if (voidElements.has(tag.toLowerCase())) {
            return `<${tag}${attrsString}>`;
        }
        return `<${tag}${attrsString}>${children}</${tag}>`;
    }
    return "";
}


function transformVueTemplateToAugmentedHtml(templateCode, templateStartLine) {
    console.log(`[${FILE_NAME}] -> TRANSFORM: Starting Vue template to augmented HTML transformation.`);
    console.log(`[${FILE_NAME}] --> Template starts at line: ${templateStartLine}`);
    let ast;
    try {
        console.log(`[${FILE_NAME}] --> Step 1: Parsing Vue template with '@vue/compiler-dom'...`);
        ast = baseParse(templateCode, { locations: true });
        console.log(`[${FILE_NAME}] --> Vue template parsing successful.`);
    } catch (err) {
        console.error(`[${FILE_NAME}] XXX Failed to parse Vue template: ${err.message}`);
        return ""; // Return empty on failure
    }

    let elementsModified = 0;
    function walk(node) {
        if (!node) return;
        if (node.type === NodeTypes.ELEMENT) {
            const absoluteLine = node.loc.start.line + templateStartLine - 1;
            const column = node.loc.start.column;
            node.props.push(
                { type: NodeTypes.ATTRIBUTE, name: "data-source-line", value: { type: NodeTypes.TEXT, content: String(absoluteLine) } },
                { type: NodeTypes.ATTRIBUTE, name: "data-source-column", value: { type: NodeTypes.TEXT, content: String(column) } }
            );
            elementsModified++;
        }
        if (node.children) node.children.forEach(walk);
    }

    console.log(`[${FILE_NAME}] --> Step 2: Traversing AST to inject source location attributes...`);
    walk(ast);
    console.log(`[${FILE_NAME}] ---> Injected attributes into ${elementsModified} element(s).`);

    console.log(`[${FILE_NAME}] --> Step 3: Serializing augmented AST back to HTML string...`);
    const finalHtml = ast.children.map(stringifyNode).join("");
    console.log(`[${FILE_NAME}] -> TRANSFORM: Transformation complete. Final HTML length: ${finalHtml.length}`);
    return finalHtml;
}

async function runLintOnVue(originalVueText, fileName) {
    console.log(`\n[${FILE_NAME}] >>>>>>>> Starting Vue Audit for ${fileName} <<<<<<<<<<`);

    console.log(`[${FILE_NAME}] Step 1: Verifying presence of axe-core script at ${AXE_PATH}...`);
    if (!fs.existsSync(AXE_PATH)) {
        console.warn(`[${FILE_NAME}] CRITICAL: axe.min.js not found. Skipping Vue audit.`);
        return { violations: [] };
    }
     console.log(`[${FILE_NAME}] -> axe.min.js found.`);

    try {
        console.log(`[${FILE_NAME}] Step 2: Parsing SFC with '@vue/compiler-sfc' to extract template...`);
        const { descriptor } = parseSFC(originalVueText);
        if (!descriptor.template) {
            console.log(`[${FILE_NAME}] -> No <template> block found in ${fileName}. Skipping audit.`);
            return { violations: [] };
        }
        console.log(`[${FILE_NAME}] -> <template> block found. Content length: ${descriptor.template.content.length}`);

        console.log(`[${FILE_NAME}] Step 3: Transforming Vue template to augmented HTML...`);
        const augmentedHtml = transformVueTemplateToAugmentedHtml(
            descriptor.template.content,
            descriptor.template.loc.start.line
        );
        if (!augmentedHtml.trim()) {
            console.log(`[${FILE_NAME}] -> Transformation produced empty HTML. Skipping Axe audit.`);
            return { violations: [] };
        }

        console.log(`[${FILE_NAME}] Step 4: Setting up JSDOM environment and injecting axe-core...`);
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
            rules: { 'region': { enabled: false }, 'color-contrast': { enabled: false } }
        };
        console.log(`[${FILE_NAME}] Step 5: Running axe.run() with options:`, JSON.stringify(axeOptions));
        const results = await window.axe.run(window.document.body, axeOptions);
        console.log(`[${FILE_NAME}] <<< Axe audit completed. Found ${results.violations.length} raw violation(s).`);

        console.log(`[${FILE_NAME}] Step 6: Processing and mapping violations back to source code...`);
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
        console.log(`[${FILE_NAME}] >>>>>>>> Finished Vue Audit for ${fileName} <<<<<<<<<<\n`);
        return { violations };
    } catch (err) {
        console.error(`[${FILE_NAME}] XXX Unrecoverable error during Vue a11y audit for ${fileName}: ${err.message}`);
        console.error(`[${FILE_NAME}] -> Error Stack: ${err.stack}`);
        return { violations: [] };
    }
}

module.exports = { runLintOnVue };