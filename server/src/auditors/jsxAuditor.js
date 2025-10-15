
'use strict';

const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const generator = require('@babel/generator').default;
const t = require('@babel/types');

const FILE_NAME = 'jsxAuditor.js';
const AXE_PATH = path.join(__dirname, 'axe.min.js');

/**
 * Transforms a JSX string into an HTML string with embedded source location attributes.
 * @param {string} code The raw JSX code.
 * @returns {string} An HTML-compatible string.
 */
function transformJsxToAugmentedHtml(code) {
    console.log(`[${FILE_NAME}] -> TRANSFORM: Starting JSX to HTML transformation.`);
    let ast;
    try {
        console.log(`[${FILE_NAME}] --> Step 1: Parsing JSX/TSX code with Babel...`);
        ast = parser.parse(code, {
            sourceType: 'module',
            plugins: ['jsx', 'typescript'], // Enable both JSX and TypeScript syntax
        });
        console.log(`[${FILE_NAME}] ---> Babel parsing successful.`);
    } catch (error) {
        console.error(`[${FILE_NAME}] XXX Babel parsing FAILED: ${error.message}`);
        return ''; // Fail gracefully
    }

    let elementsModified = 0;
    console.log(`[${FILE_NAME}] --> Step 2: Traversing AST to inject source location attributes...`);
    traverse(ast, {
        JSXOpeningElement(path) {
            if (!path.node.loc) return; // Guard against nodes without location info
            const { line, column } = path.node.loc.start;
            
            // Inject data attributes for source mapping
            path.node.attributes.push(t.jsxAttribute(t.jsxIdentifier('data-source-line'), t.stringLiteral(String(line))));
            path.node.attributes.push(t.jsxAttribute(t.jsxIdentifier('data-source-column'), t.stringLiteral(String(column + 1))));

            // Convert JSX-specific attributes to standard HTML
            path.node.attributes.forEach(attr => {
                if (t.isJSXAttribute(attr)) {
                    if (attr.name.name === 'className') attr.name.name = 'class';
                    else if (attr.name.name === 'htmlFor') attr.name.name = 'for';
                }
            });
            elementsModified++;
        }
    });
    console.log(`[${FILE_NAME}] ---> Injected attributes into ${elementsModified} element(s).`);

    console.log(`[${FILE_NAME}] --> Step 3: Finding renderable root JSX elements...`);
    const renderableRoots = [];
    traverse(ast, {
        // Strategy 1: Find JSX in return statements of functions
        ReturnStatement(path) {
            if (path.node.argument && (t.isJSXElement(path.node.argument) || t.isJSXFragment(path.node.argument))) {
                renderableRoots.push(path.node.argument);
            }
        },
        // Strategy 2: Find JSX returned directly from arrow functions
        ArrowFunctionExpression(path) {
             if (path.node.body && (t.isJSXElement(path.node.body) || t.isJSXFragment(path.node.body))) {
                renderableRoots.push(path.node.body);
            }
        },
        // Strategy 3: Find top-level JSX elements (e.g., in storybooks)
        ExpressionStatement(path) {
            if (path.parent.type === 'Program' && (t.isJSXElement(path.node.expression) || t.isJSXFragment(path.node.expression))) {
                renderableRoots.push(path.node.expression);
            }
        }
    });

    // Fallback strategy if no roots were found via return statements
    if (renderableRoots.length === 0) {
        console.log(`[${FILE_NAME}] ---> No roots found in return statements. Applying fallback strategy to find top-level elements.`);
        traverse(ast, {
            'JSXElement|JSXFragment'(path) {
                // Find the outermost JSX elements that are not children of other JSX elements
                if (!path.findParent((p) => p.isJSXElement() || p.isJSXFragment())) {
                    renderableRoots.push(path.node);
                }
            }
        });
    }
    
    console.log(`[${FILE_NAME}] ---> Found ${renderableRoots.length} potential root element(s).`);
    const uniqueRoots = [...new Set(renderableRoots)];
    console.log(`[${FILE_NAME}] --> Step 4: Generating HTML from ${uniqueRoots.length} unique root(s).`);

    const finalHtml = uniqueRoots.map(node => generator(node, { comments: false }).code.replace(/;$/, '')).join('\n');
    console.log(`[${FILE_NAME}] -> TRANSFORM: JSX transformation complete.`);
    return finalHtml;
}

/**
 * The main audit function. It runs the full analysis pipeline.
 * @param {string} text The original JSX code from the editor.
 * @param {string} fileName The name of the file being audited.
 * @returns {Promise<{violations: Array<object>}>} A list of violations.
 */
async function runEslintOnJsx(text, fileName) {
    console.log(`[${FILE_NAME}] >>> Starting Axe audit for JSX file: ${fileName}`);
    
    console.log(`[${FILE_NAME}] Step 1: Verifying presence of axe-core script at ${AXE_PATH}...`);
    if (!fs.existsSync(AXE_PATH)) {
        console.warn(`[${FILE_NAME}] CRITICAL: axe.min.js not found at ${AXE_PATH}. Skipping JSX audit.`);
        return { violations: [] };
    }
    console.log(`[${FILE_NAME}] -> axe.min.js found.`);

    console.log(`[${FILE_NAME}] Step 2: Transforming JSX to augmented HTML...`);
    const augmentedHtml = transformJsxToAugmentedHtml(text);

    if (!augmentedHtml.trim()) {
        console.log(`[${FILE_NAME}] -> No renderable JSX content found in ${fileName}. Skipping Axe audit.`);
        return { violations: [] };
    }
    console.log(`[${FILE_NAME}] -> JSX transformed successfully. Augmented HTML length: ${augmentedHtml.length}`);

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
            const timeout = setTimeout(() => reject(new Error('Timeout waiting for axe-core to load in JSDOM')), 5000);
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
        
        console.log(`[${FILE_NAME}] <<< Axe audit completed. Found ${results.violations.length} raw violation(s).`);

        console.log(`[${FILE_NAME}] Step 5: Processing and mapping violations back to source code...`);
        const violations = results.violations.flatMap(violation =>
            violation.nodes.map(node => {
                const selector = node.target[0];
                console.log(`[${FILE_NAME}] --> Processing violation '${violation.id}' on selector '${selector}'`);
                const violatingElement = window.document.querySelector(selector);
                let line = 1, column = 1;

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

module.exports = {
    runEslintOnJsx
};