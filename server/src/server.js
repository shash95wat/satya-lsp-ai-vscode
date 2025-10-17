'use strict';

// The debugger will pause here if you have a debugger attached.
// To use, run your server with 'node --inspect server.js' and attach a debugger.

// --- BOOTSTRAP ---
console.log('--------------------------------------------------');
console.log('[LSP Server] BOOT: Starting server process...');
const FILE_NAME = 'server.js';

const {
    createConnection,
    TextDocuments,
    Diagnostic,
    DiagnosticSeverity,
    ProposedFeatures,
    TextDocumentSyncKind,
} = require('vscode-languageserver/node.js');

const { TextDocument } = require('vscode-languageserver-textdocument');

// Assuming these paths are correct relative to server.js
const { runFullA11yAudit } = require('./utils/auditUtils');
const { findElementPosition } = require('./utils/positionFinder');

// --- AI FIX IMPORTS ---
// IMPORTANT: We use the most common path fix. If this still fails,
// check your file structure and adjust the '../ollamaService/ollamaService' path.
const { generateFix } = require('./ollamaService/ollamaService'); 
const { provideCodeActions, resolveCodeAction } = require('./providers/codeActionProvider');

// --- COMMAND CONSTANT ---
const OLLAMA_REGENERATE_COMMAND = 'satyaA11yLinter.runOllamaFix';


console.log(`[${FILE_NAME}] BOOT: All required modules loaded successfully.`);

// --- INITIALIZATION ---

// Create a connection for the server, using Node's IPC as a transport.
const connection = createConnection(ProposedFeatures.all);

// Create a simple text document manager.
const documents = new TextDocuments(TextDocument);

connection.onInitialize((params) => {
    console.log(`[${FILE_NAME}] EVENT: onInitialize - Client has connected.`);

    return {
        capabilities: {
            textDocumentSync: TextDocumentSyncKind.Incremental,
            
            // ----------------------------------------------------
            // ENABLE CODE ACTION PROVIDER (Quick Fixes)
            // ----------------------------------------------------
            codeActionProvider: {
                resolveProvider: true, 
                codeActionKinds: ['quickfix']
            },
            // ----------------------------------------------------
            // NEW: Command Execution Provider for Ollama Regeneration
            // ----------------------------------------------------
            executeCommandProvider: {
                commands: [OLLAMA_REGENERATE_COMMAND]
            }
        }
    };
});

// --- CODE ACTION REGISTRATION ---

connection.onCodeAction(params => provideCodeActions(params, documents, connection));
connection.onCodeActionResolve(action => resolveCodeAction(action, documents, connection));

// --- OLLAMA REGENERATE COMMAND HANDLER ---

/**
 * Handles the client-side command request to regenerate a fix using Ollama.
 * This is triggered by the "Regenerate" button in the client's Webview.
 * @param {import('vscode-languageserver').ExecuteCommandParams} params
 * @returns {Promise<string | null>} The fixed code as a string, or null on failure.
 */
connection.onExecuteCommand(async (params) => {
    if (params.command === OLLAMA_REGENERATE_COMMAND) {
        console.log(`[${FILE_NAME}] COMMAND: Received Regeneration request for ${OLLAMA_REGENERATE_COMMAND}.`);
        
        // Arguments from the client are packed into the first element of the array
        const { codeContext, diagnosticMessage } = params.arguments[0];
        
        try {
            // Note: Since we don't have the TextDocument object here, we pass the raw code string.
            // Your generateFix function must be structured to accept the raw code string as its first argument
            // when it's called from this command handler.
            const fixResult = await generateFix(codeContext, {
                message: diagnosticMessage,
            }); 

            const fixedText = fixResult?.fixedText?.trim();

            if (fixedText) {
                console.log(`[${FILE_NAME}] COMMAND: Ollama fix generated successfully.`);
                return fixedText; // Return the fixed code string
            } else {
                throw new Error("Ollama returned an empty fix.");
            }
        } catch (error) {
            console.error(`[${FILE_NAME}] COMMAND ERROR: Failed to regenerate fix: ${error.message}`);
            // Return an error message as a string to the client
            return `Error: Failed to get fix from Ollama: ${error.message}`;
        }
    }
    return null;
});


// --- DOCUMENT VALIDATION LOGIC ---

// The content of a text document has changed. 
documents.onDidChangeContent(change => {
    console.log(`[${FILE_NAME}] EVENT: onDidChangeContent - Document changed: ${change.document.uri}`);
    // Delay validation slightly to prevent overloading on rapid typing
    setTimeout(() => validateTextDocument(change.document), 300); 
});

/**
 * The core validation function that gets triggered on document changes.
 * @param {TextDocument} textDocument The document to validate.
 */
async function validateTextDocument(textDocument) {
    const uri = textDocument.uri;
    const languageId = textDocument.languageId;
    
    const text = textDocument.getText();
    const diagnostics = [];

    try {
        const auditResults = await runFullA11yAudit(text, languageId, uri);

        if (auditResults && auditResults.violations) {
            for (const violation of auditResults.violations) {
                if (!violation.nodes || violation.nodes.length === 0) continue;

                for (const node of violation.nodes) {
                    const position = findElementPosition(textDocument, text, node, violation, languageId);

                    if (position) {
                        const diagnostic = {
                            severity: mapSeverityToLSP(violation.impact),
                            range: position.range,
                            message: `${violation.help} (rule: ${violation.id})`,
                            source: 'Satya a11y-checker',
                            code: violation.id
                        };
                        diagnostics.push(diagnostic);
                    }
                }
            }
        }
    } catch (error) {
        console.error(`[${FILE_NAME}] FATAL ERROR during validation for ${uri}: ${error.message}\n${error.stack}`);
        connection.window.showErrorMessage(`An unexpected error occurred in the Satya A11y extension: ${error.message}`);
    }

    // Send the computed diagnostics to VSCode.
    connection.sendDiagnostics({ uri: uri, diagnostics });
}

/**
 * Maps the impact level from the audit tool (e.g., axe-core) to the
 * diagnostic severity level used by the Language Server Protocol.
 * @param {string} impact The impact level ('critical', 'serious', 'moderate', 'minor').
 * @returns {DiagnosticSeverity} The corresponding LSP severity.
 */
function mapSeverityToLSP(impact) {
    switch (impact) {
        case 'critical':
        case 'serious':
            return DiagnosticSeverity.Error;
        case 'moderate':
            return DiagnosticSeverity.Warning;
        case 'minor':
            return DiagnosticSeverity.Information;
        default:
            return DiagnosticSeverity.Information;
    }
}

// --- SERVER LISTEN ---

// Make the text document manager listen on the connection
documents.listen(connection);

// Listen on the connection
connection.listen();

console.log(`[${FILE_NAME}] BOOT: Server is fully initialized and now listening for connections.`);
console.log('--------------------------------------------------');


// // 'use strict';

// // The debugger will pause here if you have a debugger attached.
// // To use, run your server with 'node --inspect server.js' and attach a debugger.
// // debugger; // REMOVED/COMMENTED OUT: This was causing the startup crash.

// // --- BOOTSTRAP ---
// console.log('--------------------------------------------------');
// console.log('[LSP Server] BOOT: Starting server process...');
// const FILE_NAME = 'server.js';

// const {
//     createConnection,
//     TextDocuments,
//     Diagnostic,
//     DiagnosticSeverity,
//     ProposedFeatures,
//     TextDocumentSyncKind,
//     // Add CodeActionKind here if needed by other files, 
//     // but we use require('vscode-languageserver/node') elsewhere
// } = require('vscode-languageserver/node.js');

// const { TextDocument } = require('vscode-languageserver-textdocument');
// const { runFullA11yAudit } = require('./utils/auditUtils');
// const { findElementPosition } = require('./utils/positionFinder');

// // --- AI FIX IMPORTS ---
// // IMPORTANT: Uncomment these lines to enable the AI Code Actions!
// const { provideCodeActions, resolveCodeAction } = require('./providers/codeActionProvider');


// console.log(`[${FILE_NAME}] BOOT: All required modules loaded successfully.`);

// // --- INITIALIZATION ---

// // Create a connection for the server, using Node's IPC as a transport.
// const connection = createConnection(ProposedFeatures.all);

// // Create a simple text document manager.
// const documents = new TextDocuments(TextDocument);

// connection.onInitialize((params) => {
//     console.log(`[${FILE_NAME}] EVENT: onInitialize - Client has connected.`);
//     console.log(`[${FILE_NAME}] -> Client capabilities:`, JSON.stringify(params.capabilities, null, 2));

//     return {
//         capabilities: {
//             textDocumentSync: TextDocumentSyncKind.Incremental,
            
//             // ----------------------------------------------------
//             // ENABLE CODE ACTION PROVIDER (Quick Fixes)
//             // ----------------------------------------------------
//             codeActionProvider: {
//                 resolveProvider: true, // We use the resolve pattern for expensive AI calls
//                 codeActionKinds: ['quickfix']
//             }
//             // ----------------------------------------------------
//         }
//     };
// });

// // --- CODE ACTION REGISTRATION ---

// // 1. Handler to request quick fixes (returns the action title, but no edit yet)
// connection.onCodeAction(params => provideCodeActions(params, documents, connection));

// // 2. Handler to resolve the Code Action (performs the Ollama call and returns the WorkspaceEdit)
// connection.onCodeActionResolve(action => resolveCodeAction(action, documents, connection));


// // --- DOCUMENT VALIDATION LOGIC ---

// // The content of a text document has changed. 
// documents.onDidChangeContent(change => {
//     console.log(`[${FILE_NAME}] EVENT: onDidChangeContent - Document changed: ${change.document.uri}`);
//     validateTextDocument(change.document);
// });

// /**
//  * The core validation function that gets triggered on document changes.
//  * @param {TextDocument} textDocument The document to validate.
//  */
// async function validateTextDocument(textDocument) {
//     const uri = textDocument.uri;
//     const languageId = textDocument.languageId;
//     console.log(`[${FILE_NAME}] VALIDATE: Starting validation for ${uri} (Language: ${languageId})`);

//     const text = textDocument.getText();
//     const diagnostics = [];

//     try {
//         console.log(`[${FILE_NAME}] -> AUDIT: Running full accessibility audit...`);
//         const auditResults = await runFullA11yAudit(text, languageId, uri);

//         if (auditResults && auditResults.violations) {
//             const violationCount = auditResults.violations.length;
//             console.log(`[${FILE_NAME}] -> AUDIT: Audit complete. Found ${violationCount} violation(s).`);

//             for (const violation of auditResults.violations) {
//                 console.log(`[${FILE_NAME}] --> PROCESSING VIOLATION: '${violation.id}' (Impact: ${violation.impact})`);
                
//                 if (!violation.nodes || violation.nodes.length === 0) {
//                     console.warn(`[${FILE_NAME}] ---> WARN: Violation '${violation.id}' has no nodes. Skipping.`);
//                     continue;
//                 }

//                 for (const node of violation.nodes) {
//                     console.log(`[${FILE_NAME}] ----> PROCESSING NODE: Searching for position of element: ${node.html.substring(0, 70)}...`);
                    
//                     const position = findElementPosition(textDocument, text, node, violation, languageId);

//                     if (position) {
//                         console.log(`[${FILE_NAME}] ------> Position FOUND at Line ${position.range.start.line + 1}, Col ${position.range.start.character + 1}.`);
//                         const diagnostic = {
//                             severity: mapSeverityToLSP(violation.impact),
//                             range: position.range,
//                             message: `${violation.help} (rule: ${violation.id})`,
//                             source: 'Satya a11y-checker',
//                             code: violation.id
//                         };
//                         diagnostics.push(diagnostic);
//                         console.log(`[${FILE_NAME}] ------> Diagnostic created and queued.`);
//                     } else {
//                         console.warn(`[${FILE_NAME}] ------> Position NOT FOUND for node. This violation will not be reported.`);
//                     }
//                 }
//             }
//         } else {
//             console.log(`[${FILE_NAME}] -> AUDIT: Audit complete. No violations found or results were empty.`);
//         }
//     } catch (error) {
//         // Log a more detailed error to the server's console
//         console.error(`[${FILE_NAME}] FATAL ERROR during validation for ${uri}: ${error.message}\n${error.stack}`);
//         // Optionally, send a notification to the client that an error occurred
//         connection.window.showErrorMessage(`An unexpected error occurred in the Satya A11y extension: ${error.message}`);
//     }

//     // Send the computed diagnostics to VSCode.
//     console.log(`[${FILE_NAME}] SEND_DIAGNOSTICS: Sending ${diagnostics.length} diagnostic(s) for ${uri}.`);
//     connection.sendDiagnostics({ uri: uri, diagnostics });
// }

// /**
//  * Maps the impact level from the audit tool (e.g., axe-core) to the
//  * diagnostic severity level used by the Language Server Protocol.
//  * @param {string} impact The impact level ('critical', 'serious', 'moderate', 'minor').
//  * @returns {DiagnosticSeverity} The corresponding LSP severity.
//  */
// function mapSeverityToLSP(impact) {
//     switch (impact) {
//         case 'critical':
//         case 'serious':
//             return DiagnosticSeverity.Error;
//         case 'moderate':
//             return DiagnosticSeverity.Warning;
//         case 'minor':
//             return DiagnosticSeverity.Information;
//         default:
//             return DiagnosticSeverity.Information;
//     }
// }

// // --- SERVER LISTEN ---

// // Make the text document manager listen on the connection
// // for open, change and close text document events
// documents.listen(connection);

// // Listen on the connection
// connection.listen();

// console.log(`[${FILE_NAME}] BOOT: Server is fully initialized and now listening for connections.`);
// console.log('--------------------------------------------------');
