// @ts-check
'use strict';
import { TextDocument } from 'vscode-languageserver-textdocument';

const FILE_NAME = 'ollamaService.js';
// Ollama Endpoint details
const OLLAMA_API_URL = 'http://localhost:11434/api/generate';
const OLLAMA_MODEL = 'gemma3:1b'; // Corrected model name for consistency

/**
 * Constructs a prompt for Ollama and calls the API to generate a fix.
 * @param {TextDocument} document The full document object.
 * @param {import('vscode-languageserver').Diagnostic} diagnostic The violation diagnostic object.
 * @returns {Promise<{fixedText: string} | null>} A promise that resolves to the fixed code snippet.
 */

export async function generateFix(documentOrCodeString, diagnostic) {
    const FUNCTION_NAME = 'generateFix';
    
    // --- START OF FIX: Argument Handling ---
    let document, violatingCode, violatingRange, documentURI, codeContent;

    // Check if the first argument is a TextDocument (has a getText method) or a raw code string
    if (typeof documentOrCodeString === 'object' && documentOrCodeString.getText) {
        // Case 1: Called from Code Action Provider (receives TextDocument)
        document = documentOrCodeString;
        documentURI = document.uri;
        violatingRange = diagnostic.range;
        // Extract the violating code snippet using the diagnostic range from the document
        violatingCode = document.getText(violatingRange);
        codeContent = violatingCode; // The content we'll ask the model to fix
    } else if (typeof documentOrCodeString === 'string') {
        // Case 2: Called from Regenerate Command Handler (receives raw code string)
        documentURI = 'undefined (Regeneration Command)';
        codeContent = documentOrCodeString; // The codeContext string passed from server.js
        violatingCode = documentOrCodeString; // For the prompt
        
        // Since we don't have the TextDocument, we can't extract range/line numbers, 
        // so we use a placeholder for the prompt's range detail.
        violatingRange = {
            start: { line: 'N/A', character: 'N/A' },
            end: { line: 'N/A', character: 'N/A' }
        };
    } else {
        console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Invalid argument type for code content.`);
        return null;
    }
    // --- END OF FIX: Argument Handling ---

    console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Starting fix generation for document URI: ${documentURI}`);

    console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Extracted code snippet for fix:\n${violatingCode.substring(0, 100).replace(/\n/g, '\\n')}...`);

    const systemPrompt = `You are an expert code fixer for HTML and JavaScript, specializing in fixing accessibility (a11y) violations.
    Your task is to fix a code violation by generating the correct, modified code.
    You MUST adhere strictly to the violation message. You MUST only modify the provided code snippet.
    You MUST return ONLY the corrected code snippet, maintaining original line breaks and indentation if applicable.
    DO NOT include any extra text, explanations, or markdown fences (\`\`\`).`;

    // 2. Construct the User Prompt for the LLM
    const userPrompt = `Fix the following violation: "${diagnostic.message}"
    
    The violation indicates that alt text is missing. Fix the HTML element to be compliant.

    Original violating code to fix (range: ${violatingRange.start.line}:${violatingRange.start.character} to ${violatingRange.end.line}:${violatingRange.end.character}):
    ---
    ${violatingCode}
    ---
    
    Provide ONLY the corrected code to replace the 'Original violating code'. The corrected code should include the missing attribute (e.g., alt="").`;
    
    // Log prompt details (can be lengthy, so log a summary)
    console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Constructed prompt for model: ${OLLAMA_MODEL}. Violation message: ${diagnostic.message}`);


    const payload = {
        model: OLLAMA_MODEL,
        prompt: userPrompt,
        system: systemPrompt,
        stream: false, // Ensure non-streaming response for simpler processing
    };

    try {
        console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Sending Payload:`, payload);
        console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Attempting to call Ollama API URL: ${OLLAMA_API_URL}`);
        
        // Simple fetch implementation with exponential backoff for robustness
        const response = await fetchWithRetry(OLLAMA_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        
        console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Received raw response object:`, response);
        

        if (!response.ok) {
            console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Ollama API failed with status ${response.status}: ${response.statusText}`);
            return null;
        }

        const data = await response.json();
        console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Received and parsed JSON data:`, data);
        
        const fixedText = data.response ? data.response.trim() : null;
        
        if (fixedText) {
            console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Successfully generated fixed text (length: ${fixedText.length}).`);
            console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Extracted fixed text result: "${fixedText.substring(0, 100).replace(/\n/g, '\\n')}..."`);
            return { fixedText };
        }

        console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Ollama response received, but 'response' field was empty or null.`);
        return null;

    } catch (error) {
        console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Error calling Ollama API:`, error);
        return null;
    }
}

// export async function generateFix(document, diagnostic) {
//     const FUNCTION_NAME = 'generateFix';
//     console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Starting fix generation for document URI: ${document.uri}`);

//     // 1. Extract the violating code snippet using the diagnostic range
//     const violatingRange = diagnostic.range;
//     const violatingCode = document.getText(violatingRange);

//     console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Extracted code snippet for fix (lines ${violatingRange.start.line}-${violatingRange.end.line}):\n${violatingCode.substring(0, 100).replace(/\n/g, '\\n')}...`);

//     const systemPrompt = `You are an expert code fixer for HTML and JavaScript, specializing in fixing accessibility (a11y) violations.
//     Your task is to fix a code violation by generating the correct, modified code.
//     You MUST adhere strictly to the violation message. You MUST only modify the provided code snippet.
//     You MUST return ONLY the corrected code snippet, maintaining original line breaks and indentation if applicable.
//     DO NOT include any extra text, explanations, or markdown fences (\`\`\`).`;

//     // ADDED a strong instruction about the fix format.
//     const userPrompt = `Fix the following violation: "${diagnostic.message}"
    
//     The violation indicates that alt text is missing. Fix the HTML element to be compliant.

//     Original violating code to fix (range: ${violatingRange.start.line}:${violatingRange.start.character} to ${violatingRange.end.line}:${violatingRange.end.character}):
//     ---
//     ${violatingCode}
//     ---
    
//     Provide ONLY the corrected code to replace the 'Original violating code'. The corrected code should include the missing attribute (e.g., alt="").`;

// // ... (rest of the file content) ...


//     // // 2. Construct the System and User Prompt for the LLM
//     // const systemPrompt = `You are a strict code quality fixer for a language called 'satya'. 
//     // Your task is to fix a code violation without changing any logic outside the specified range.
//     // The fix must adhere to the original code style and formatting.
//     // The user will provide the code snippet and the violation details.
//     // You MUST ONLY return the corrected code snippet that replaces the original violating code. 
//     // DO NOT include any extra text, explanations, or markdown fences (like \`\`\`).`;

//     // const userPrompt = `Fix the following violation: "${diagnostic.message}"
//     // Original violating code to fix (range: ${violatingRange.start.line}:${violatingRange.start.character} to ${violatingRange.end.line}:${violatingRange.end.character}):
//     // ---
//     // ${violatingCode}
//     // ---
//     // Provide ONLY the corrected code to replace the 'Original violating code'.`;
    
//     // Log prompt details (can be lengthy, so log a summary)
//     console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Constructed prompt for model: ${OLLAMA_MODEL}. Violation message: ${diagnostic.message}`);


//     const payload = {
//         model: OLLAMA_MODEL,
//         prompt: userPrompt,
//         system: systemPrompt,
//         stream: false, // Ensure non-streaming response for simpler processing
//     };

//     try {
//         console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Sending Payload:`, payload);
//         console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Attempting to call Ollama API URL: ${OLLAMA_API_URL}`);
        
//         // Simple fetch implementation with exponential backoff for robustness
//         const response = await fetchWithRetry(OLLAMA_API_URL, {
//             method: 'POST',
//             headers: { 'Content-Type': 'application/json' },
//             body: JSON.stringify(payload),
//         });
        
//         console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Received raw response object:`, response);
        

//         if (!response.ok) {
//             console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Ollama API failed with status ${response.status}: ${response.statusText}`);
//             return null;
//         }

//         const data = await response.json();
//         console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Received and parsed JSON data:`, data);
        
//         const fixedText = data.response ? data.response.trim() : null;
        
//         if (fixedText) {
//             console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Successfully generated fixed text (length: ${fixedText.length}).`);
//             console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Extracted fixed text result: "${fixedText.substring(0, 100).replace(/\n/g, '\\n')}..."`);
//             return { fixedText };
//         }

//         console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Ollama response received, but 'response' field was empty or null.`);
//         return null;

//     } catch (error) {
//         console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Error calling Ollama API:`, error);
//         return null;
//     }
// }

/**
 * Utility function to handle API calls with retries.
 * @param {string} url 
 * @param {RequestInit} options 
 * @param {number} [retries=3] 
 * @returns {Promise<Response>}
 */
async function fetchWithRetry(url, options, retries = 3) {
    const FUNCTION_NAME = 'fetchWithRetry';
    for (let i = 0; i < retries; i++) {
        try {
            console.log(`[${FILE_NAME}/${FUNCTION_NAME}] Attempt ${i + 1}/${retries} to fetch URL: ${url}`);
            return await fetch(url, options);
        } catch (error) {
            if (i === retries - 1) {
                console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Final attempt failed. Throwing error.`, error);
                throw error;
            } 
            const delay = Math.pow(2, i) * 1000;
            console.warn(`[${FILE_NAME}/${FUNCTION_NAME}] Ollama call failed (Attempt ${i + 1}). Retrying in ${delay / 1000}s...`);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
    // This line should technically be unreachable if 'throw error' is hit on the last retry
    throw new Error(`[${FILE_NAME}/${FUNCTION_NAME}] Fetch failed after all retries.`);
}
