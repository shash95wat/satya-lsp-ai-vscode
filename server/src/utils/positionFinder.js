/**
 * This file is a "headless" utility for finding the exact location of an error in a document.
 * It is completely decoupled from the 'vscode' API. Instead of returning `vscode.Range` objects,
 * it returns plain JavaScript objects with line and character numbers.
 */
'use strict';

const { JSDOM } = require('jsdom');
const FILE_NAME = 'positionFinder.js';

/**
 * Main function to locate an accessibility violation in the document text.
 * It uses a prioritized approach for maximum accuracy.
 * @param {import('vscode-languageserver-textdocument').TextDocument} document The document object from the language server.
 * @param {string} text The full text content of the document.
 * @param {object} node The violation node from the auditor's report.
 * @param {object} violation The top-level violation object.
 * @returns {object|null} A plain object with `range` and `elementText`, or null if not found.
 */
function findElementPosition(document, text, node, violation) {
    const violationId = violation.id || 'unknown';
    console.log(`\n[${FILE_NAME}] FIND: Attempting to find position for violation '${violationId}'`);
    console.log(`[${FILE_NAME}] -> Node HTML snippet: ${String(node.html).substring(0, 80)}...`);

    try {
        // --- PRIORITY 1: Use exact line/column if available (from linters or augmented ASTs) ---
        console.log(`[${FILE_NAME}] -> Strategy 1: Checking for exact line/column from auditor...`);
        if (node.line && node.column) {
            console.log(`[${FILE_NAME}] --> SUCCESS: Found exact location data: Line ${node.line}, Column ${node.column}.`);
            const start = { line: node.line - 1, character: node.column - 1 };
            // Use end positions if available, otherwise estimate from html length
            const endLine = (node.endLine || node.line) - 1;
            const endColumn = (node.endColumn || node.column + (node.html?.length || 1)) - 1;
            const end = { line: endLine, character: endColumn };

            const position = {
                range: { start, end },
                elementText: node.html || violation.help,
            };
            console.log(`[${FILE_NAME}] ---> Created position object. Returning successfully.`);
            return position;
        }
        console.log(`[${FILE_NAME}] --> SKIPPED: No exact line/column data was provided in the node.`);


        // --- PRIORITY 2: Use the unique CSS selector with jsdom (for HTML) ---
        console.log(`[${FILE_NAME}] -> Strategy 2: Checking for CSS selector...`);
        if (node.target && node.target[0]) {
            const selector = node.target[0];
            console.log(`[${FILE_NAME}] --> Found selector: "${selector}". Attempting to find with JSDOM.`);
            const position = findBySelectorWithJSDOM(document, text, selector);
            if (position) {
                console.log(`[${FILE_NAME}] --> SUCCESS: JSDOM found element via selector. Returning position.`);
                return position;
            }
            console.log(`[${FILE_NAME}] --> FAILED: JSDOM could not locate element with selector.`);
        }
        console.log(`[${FILE_NAME}] --> SKIPPED: No CSS selector was provided in the node.`);


        // --- PRIORITY 3: Fallback to searching for the raw HTML string ---
        console.log(`[${FILE_NAME}] -> Strategy 3 (Fallback): Checking for raw HTML string to search...`);
        if (node.html) {
            const htmlToFind = node.html;
            console.log(`[${FILE_NAME}] --> Searching for substring: "${htmlToFind.substring(0, 80)}..."`);
            const index = text.indexOf(htmlToFind);
            if (index !== -1) {
                console.log(`[${FILE_NAME}] --> SUCCESS: Found HTML string at character index ${index}.`);
                return createPositionObjectFromIndex(document, index, htmlToFind.length, htmlToFind);
            }
            console.log(`[${FILE_NAME}] --> FAILED: Raw HTML string was not found in the document.`);
        }
        console.log(`[${FILE_NAME}] --> SKIPPED: No raw HTML was provided in the node.`);

        console.warn(`[${FILE_NAME}] XXX FIND FAILED: Unable to locate the violation '${violationId}' using any strategy.`);
        return null; // Unable to locate the violation.
    } catch (error) {
        console.error(`[${FILE_NAME}] XXX CRITICAL ERROR in findElementPosition for violation '${violationId}': ${error.message}\n${error.stack}`);
        return null;
    }
}

/**
 * Uses `jsdom` to parse HTML and find an element's location by its CSS selector.
 * @param {import('vscode-languageserver-textdocument').TextDocument} document The document object.
 * @param {string} text The full text content.
 * @param {string} selector The CSS selector to find.
 * @returns {object|null}
 */
function findBySelectorWithJSDOM(document, text, selector) {
    console.log(`[${FILE_NAME}] ----> [JSDOM] Parsing document to find selector: "${selector}"`);
    try {
        const dom = new JSDOM(text, { includeNodeLocations: true });
        const element = dom.window.document.querySelector(selector);

        if (element) {
            console.log(`[${FILE_NAME}] ----> [JSDOM] Element found. Retrieving node location...`);
            const location = dom.nodeLocation(element);
            if (location && location.startTag) {
                const startOffset = location.startTag.startOffset;
                const endOffset = location.startTag.endOffset;
                const length = endOffset - startOffset;
                const elementText = text.substring(startOffset, endOffset);
                console.log(`[${FILE_NAME}] ----> [JSDOM] Location found. Start offset: ${startOffset}, End offset: ${endOffset}.`);
                return createPositionObjectFromIndex(document, startOffset, length, elementText);
            }
            console.warn(`[${FILE_NAME}] ----> [JSDOM] Element was found, but location info was missing from JSDOM.`);
        } else {
             console.log(`[${FILE_NAME}] ----> [JSDOM] querySelector did not find any matching element.`);
        }
    } catch (e) {
        console.error(`[${FILE_NAME}] XXX [JSDOM] Error parsing document or finding selector "${selector}": ${e.message}`);
    }
    return null;
}

/**
 * Utility function that creates a position object from a character offset and length.
 * @param {import('vscode-languageserver-textdocument').TextDocument} document The document object.
 * @param {number} index The starting character offset.
 * @param {number} length The length of the text range.
 * @param {string} elementText The raw text of the element.
 * @returns {object}
 */
function createPositionObjectFromIndex(document, index, length, elementText) {
    console.log(`[${FILE_NAME}] ------> [UTIL] Creating position from index ${index} with length ${length}.`);
    const start = document.positionAt(index);
    const end = document.positionAt(index + length);
    console.log(`[${FILE_NAME}] ------> [UTIL] Calculated Start: (L: ${start.line}, C: ${start.character}), End: (L: ${end.line}, C: ${end.character}).`);
    
    return {
        range: {
            start: { line: start.line, character: start.character },
            end: { line: end.line, character: end.character }
        },
        elementText: elementText.substring(0, 150).replace(/\s+/g, ' ').trim(),
    };
}

module.exports = { findElementPosition };