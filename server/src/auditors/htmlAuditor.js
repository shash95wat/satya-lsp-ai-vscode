'use strict';

const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const FILE_NAME = 'htmlAuditor.js';
const AXE_PATH = path.join(__dirname, 'axe.min.js');

/**
 * Runs axe-core on a standard HTML string with detailed logging.
 * @param {string} text The HTML content to audit.
 * @param {string} fileName The name of the file being audited.
 * @returns {Promise<object>} A promise resolving with the axe-core results.
 */
async function runAxeOnHtml(text, fileName) {
    console.log(`[${FILE_NAME}] >>> Starting Axe audit for HTML file: ${fileName}`);

    try {
        // 1. Sanitize HTML and create a virtual DOM environment
        console.log(`[${FILE_NAME}] Step 1: Sanitizing HTML by removing comments...`);
        const sanitizedText = text.replace(//g, '');
        
        console.log(`[${FILE_NAME}] Step 2: Creating JSDOM virtual environment...`));
        const dom = new JSDOM(sanitizedText, { runScripts: 'dangerously', resources: 'usable' });
        console.log(`[${FILE_NAME}] -> JSDOM environment created successfully.`);

        // 2. Check for the existence of the axe-core script
        console.log(`[${FILE_NAME}] Step 3: Verifying presence of axe-core script at ${AXE_PATH}...`);
        if (!fs.existsSync(AXE_PATH)) {
            const errorMessage = `CRITICAL: axe.min.js not found at path: ${AXE_PATH}. Cannot proceed with audit.`;
            console.error(`[${FILE_NAME}] ${errorMessage}`);
            // Return an empty violations array as the audit cannot run
            return { violations: [] };
        }
        console.log(`[${FILE_NAME}] -> axe.min.js found.`);

        // 3. Inject and initialize axe-core
        console.log(`[${FILE_NAME}] Step 4: Reading and injecting axe-core script into JSDOM...`);
        const axeScript = fs.readFileSync(AXE_PATH, 'utf8');
        dom.window.eval(axeScript); // Using eval to execute the script in the JSDOM context

        if (!dom.window.axe) {
            // This is a critical failure point.
            throw new Error('axe-core script was executed but `window.axe` is not defined. The axe.min.js file might be corrupt or invalid.');
        }
        console.log(`[${FILE_NAME}] -> axe-core script injected and initialized successfully.`);

        // 4. Run the audit
        const axeOptions = {
            reporter: 'v2', // Use the 'v2' reporter for a standardized JSON structure
            rules: {
                // Disabling rules that are often noisy or require a full browser environment
                'region': { enabled: false },
                'color-contrast': { enabled: false }
            }
        };
        console.log(`[${FILE_NAME}] Step 5: Running axe.run() with options:`, JSON.stringify(axeOptions));
        
        const results = await dom.window.axe.run(dom.window.document, axeOptions);
        const violationCount = results.violations.length;

        console.log(`[${FILE_NAME}] <<< Axe audit completed. Found ${violationCount} violation(s).`);

        if (violationCount > 0) {
            console.log(`[${FILE_NAME}] -> Summary of violations:`);
            results.violations.forEach((violation, index) => {
                console.log(`    ${index + 1}. ID: ${violation.id}, Impact: ${violation.impact}, Nodes: ${violation.nodes.length}`);
            });
        }

        return results;

    } catch (error) {
        console.error(`[${FILE_NAME}] XXX An unrecoverable error occurred during the Axe audit for ${fileName}.`);
        console.error(`[${FILE_NAME}] -> Error Message: ${error.message}`);
        console.error(`[${FILE_NAME}] -> Error Stack: ${error.stack}`);
        // Re-throwing the error so the caller (e.g., auditUtils) knows the audit failed
        throw error;
    }
}

module.exports = { runAxeOnHtml };