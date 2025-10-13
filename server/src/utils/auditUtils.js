'use strict';

const { runAxeOnHtml } = require('../auditors/htmlAuditor');
const { runEslintOnJsx } = require('../auditors/jsxAuditor');
const { runLinterOnAngular } = require('../auditors/angularAuditor');
const { runLintOnVue } = require('../auditors/vueAuditor');
const { runLintOnSvelte } = require('../auditors/svelteAuditor');

const FILE_NAME = 'auditUtils.js';

/**
 * Checks for Angular-specific template syntax.
 * @param {string} text The text content of the file.
 * @returns {boolean}
 */
function isLikelyAngularTemplate(text) {
    console.log(`[${FILE_NAME}] ----> [isLikelyAngularTemplate] Checking for Angular-specific syntax...`);
    const angularSyntaxRegex = new RegExp(
        [
            '\\{\\{.*?\\}\\}',                // Interpolation: {{ value }}
            '\\[[a-zA-Z0-9.-]+\\]=".*?"',     // Property binding: [property]="..."
            '\\([a-zA-Z0-9.-]+\\)=".*?"',     // Event binding: (event)="..."
            '\\[\\([a-zA-Z0-9.-]+\\)\\]=".*?"', // Two-way binding: [(ngModel)]="..."
            '\\*ng[A-Z][\\w]*',               // Structural directives: *ngIf, *ngFor
            '@(?:if|for|switch)'              // New control flow: @if, @for
        ].join('|')
    );
    const result = angularSyntaxRegex.test(text);
    console.log(`[${FILE_NAME}] ----> [isLikelyAngularTemplate] Result: ${result}`);
    return result;
}

/**
 * Runs the full accessibility audit pipeline for the given document text.
 * @param {string} text The text content of the document.
 * @param {string} languageId The language identifier.
 * @param {string} fileName The name of the file being audited.
 * @returns {Promise<object>} A promise resolving with the raw audit results.
 */
async function runFullA11yAudit(text, languageId, fileName) {
    console.log(`\n[${FILE_NAME}] >>>>>>>>>> Starting Full Audit Pipeline <<<<<<<<<<`);
    console.log(`[${FILE_NAME}] -> File: ${fileName}`);
    console.log(`[${FILE_NAME}] -> LanguageId: '${languageId}'`);
    
    let results;

    try {
        // --- ROUTING LOGIC ---
        if (languageId === 'html') {
            console.log(`[${FILE_NAME}] ROUTE: Language is 'html'. Checking for Angular syntax...`);
            if (isLikelyAngularTemplate(text)) {
                console.log(`[${FILE_NAME}] DISPATCH: Angular syntax detected. Dispatching to 'runLinterOnAngular'...`);
                results = await runLinterOnAngular(text, fileName);
            } else {
                console.log(`[${FILE_NAME}] DISPATCH: Plain HTML detected. Dispatching to 'runAxeOnHtml'...`);
                results = await runAxeOnHtml(text, fileName);
            }
        } else if (['javascript', 'javascriptreact', 'typescriptreact'].includes(languageId)) {
            console.log(`[${FILE_NAME}] ROUTE: Language is JS/JSX/TSX family. Checking for JSX syntax...`);
            const isLikelyJsx = /<[a-zA-Z]/.test(text) || /import\s+React/.test(text);
            console.log(`[${FILE_NAME}] -> JSX syntax detected: ${isLikelyJsx}`);
            
            if (languageId === 'javascript' && !isLikelyJsx) {
                console.log(`[${FILE_NAME}] SKIP: Plain JavaScript file with no clear JSX hints. Skipping audit.`);
                return { violations: [] };
            }
            
            console.log(`[${FILE_NAME}] DISPATCH: JS/JSX/TSX detected. Dispatching to 'runEslintOnJsx'...`);
            results = await runEslintOnJsx(text, fileName);
        } else if (languageId === 'vue') {
            console.log(`[${FILE_NAME}] ROUTE: Language is 'vue'.`);
            console.log(`[${FILE_NAME}] DISPATCH: Dispatching to 'runLintOnVue'...`);
            results = await runLintOnVue(text, fileName);
        } else if (languageId === 'svelte') {
            console.log(`[${FILE_NAME}] ROUTE: Language is 'svelte'.`);
            console.log(`[${FILE_NAME}] DISPATCH: Dispatching to 'runLintOnSvelte'...`);
            results = await runLintOnSvelte(text, fileName);
        } else {
            console.log(`[${FILE_NAME}] SKIP: Unsupported file type for audit: '${languageId}'.`);
            return { violations: [] };
        }

        console.log(`[${FILE_NAME}] RETURN: Auditor has finished.`);
        
        // --- RESULTS VALIDATION ---
        if (!results || !results.violations) {
            console.warn(`[${FILE_NAME}] WARN: Auditor returned a null or malformed result (no 'violations' property). Normalizing to empty array.`);
            return { violations: [] };
        }
        
        const violationCount = results.violations.length;
        console.log(`[${FILE_NAME}] -> Auditor returned ${violationCount} violation(s).`);
        console.log(`[${FILE_NAME}] >>>>>>>>>> Audit Pipeline Finished Successfully <<<<<<<<<<\n`);
        return results;

    } catch (error) {
        console.error(`[${FILE_NAME}] XXX CRITICAL ERROR in audit pipeline for ${fileName}. The audit for this file will be aborted.`);
        console.error(`[${FILE_NAME}] -> Error Message: ${error.message}`);
        console.error(`[${FILE_NAME}] -> Error Stack: ${error.stack}`);
        return { violations: [] }; // Always return a valid empty object on failure
    }
}

module.exports = {
    runFullA11yAudit
};