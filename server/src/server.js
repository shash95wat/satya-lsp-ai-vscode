'use strict';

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
} = require('vscode-languageserver/node');

const { TextDocument } = require('vscode-languageserver-textdocument');

// --- UTILITY IMPORTS ---
const { runFullA11yAudit } = require('./utils/auditUtils');
const { findElementPosition } = require('./utils/positionFinder');

// --- AI FIX IMPORTS ---
const { generateFix: generateOllamaFix } = require('./ollamaService/ollamaService'); 
const { generateFix: generateGeminiFix } = require('./geminiService/geminiService'); 

// NOTE: This file is imported by codeActionProvider.js (circular dependency must be managed)
const { provideCodeActions, resolveCodeAction } = require('./providers/codeActionProvider');

// --- COMMAND CONSTANT ---
const OLLAMA_REGENERATE_COMMAND = 'satyaA11yLinter.runOllamaFix'; 
const DASHBOARD_UPDATE_NOTIFICATION = 'satyaA11yLinter/updateDashboard';

console.log(`[${FILE_NAME}] BOOT: All required modules loaded successfully.`);

// --- GLOBAL STATE ---
/** @type {any} */
let globalSettings = {};

/** * This function pointer will be switched between generateOllamaFix and generateGeminiFix.
 * @type {function} 
 */
let aiGenerateFixFunction = generateOllamaFix; // Default to Ollama


// 💡 CRITICAL FIX for Circular Dependency: Export necessary variables immediately 
// using getters so dependent modules (like codeActionProvider.js) can import a
// defined object before this file finishes execution.
module.exports = {
    get aiGenerateFixFunction() { return aiGenerateFixFunction; },
    get globalSettings() { return globalSettings; },
    // Export the core function needed by other server files
    validateTextDocument,
};


// --- INITIALIZATION ---

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

connection.onInitialize((params) => {
    console.log(`[${FILE_NAME}] EVENT: onInitialize - Client has connected.`);

    // Read initial settings
    globalSettings = params.initializationOptions?.settings || {};
    aiGenerateFixFunction = selectAIFixFunction(globalSettings);

    return {
        capabilities: {
            textDocumentSync: TextDocumentSyncKind.Incremental,
            
            codeActionProvider: {
                resolveProvider: true, 
                codeActionKinds: ['quickfix']
            },
            
            executeCommandProvider: {
                commands: [OLLAMA_REGENERATE_COMMAND]
            }
        }
    };
});

// --- CONFIGURATION HANDLER (Model Switching Logic) ---
connection.onDidChangeConfiguration(change => {
    // Update global settings
    globalSettings = change.settings['satyaA11y'] || change.settings['satya-lsp-ai-v2'] || {};
    
    // Switch the function pointer
    aiGenerateFixFunction = selectAIFixFunction(globalSettings);

    console.log(`[${FILE_NAME}] CONFIG: AI Model updated to: ${globalSettings.modelProvider || 'default'}`);
});

function selectAIFixFunction(settings) {
    const model = settings.modelProvider || (settings.useGemini ? 'gemini' : 'ollama');

    if (model === 'gemini') {
        return generateGeminiFix;
    } else {
        return generateOllamaFix;
    }
}


// --- CODE ACTION REGISTRATION ---
connection.onCodeAction(params => provideCodeActions(params, documents, connection));
connection.onCodeActionResolve(action => resolveCodeAction(action, documents, connection));


// --- REGENERATE COMMAND HANDLER ---

connection.onExecuteCommand(async (params) => {
    if (params.command === OLLAMA_REGENERATE_COMMAND) {
        const activeFn = aiGenerateFixFunction;
        
        // Safety check
        if (typeof activeFn !== 'function') {
             console.error(`[${FILE_NAME}] COMMAND ERROR: AI fix function is not initialized.`);
             return `Error: AI fix service is not ready.`;
        }

        const activeModelName = activeFn === generateGeminiFix ? 'Gemini' : 'Ollama';
        console.log(`[${FILE_NAME}] COMMAND: Received Regeneration request. Using ${activeModelName}.`);
        
        const { codeContext, diagnosticMessage } = params.arguments[0];
        
        try {
            // Use the active function and pass standardized arguments
            const fixResult = await activeFn(codeContext, {
                message: diagnosticMessage,
                settings: globalSettings 
            }); 

            const fixedText = fixResult?.fixedText?.trim() || fixResult?.content?.trim(); 

            if (fixedText) {
                console.log(`[${FILE_NAME}] COMMAND: ${activeModelName} fix generated successfully.`);
                return fixedText; 
            } else {
                throw new Error(`${activeModelName} returned an empty fix.`);
            }
        } catch (error) {
            console.error(`[${FILE_NAME}] COMMAND ERROR: Failed to regenerate fix (${activeModelName}): ${error.message}`);
            return `Error: Failed to get fix from ${activeModelName}: ${error.message}`;
        }
    }
    return null;
});


// --- DOCUMENT VALIDATION LOGIC (Dashboard Update) ---

documents.onDidChangeContent(change => {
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
    let rawA11yIssues = []; 

    try {
        const auditResults = await runFullA11yAudit(text, languageId, uri);

        if (auditResults && auditResults.violations) {
            
            // 1. Process violations into LSP diagnostics and gather raw data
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
                        
                        // Store the raw issue data for the dashboard
                        rawA11yIssues.push({
                            violation: violation,
                            node: node,
                            position: position,
                            uri: uri,
                        });
                    }
                }
            }
            
            // 2. Send the aggregated data to the client dashboard
            // 🚀 OPTIMIZATION: Do NOT send full 'auditResults' as it contains heavy circular references/DOM data
            // not needed by the dashboard (which uses 'issues' array).
            connection.sendNotification(DASHBOARD_UPDATE_NOTIFICATION, {
                results: null, 
                issues: rawA11yIssues, 
            });

        } else {
             // Send empty data if no issues are found
             connection.sendNotification(DASHBOARD_UPDATE_NOTIFICATION, {
                results: {},
                issues: [],
            });
        }
    } catch (error) {
        console.error(`[${FILE_NAME}] FATAL ERROR during validation for ${uri}: ${error.message}\n${error.stack}`);
        connection.window.showErrorMessage(`An unexpected error occurred in the Satya A11y extension: ${error.message}`);
    }

    // Send the LSP diagnostics to VSCode's problems panel
    connection.sendDiagnostics({ uri: uri, diagnostics });
}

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

documents.listen(connection);
connection.listen();

console.log('--------------------------------------------------');

// 'use strict';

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
// } = require('vscode-languageserver/node.js');

// const { TextDocument } = require('vscode-languageserver-textdocument');

// // --- UTILITY IMPORTS ---
// const { runFullA11yAudit } = require('./utils/auditUtils');
// const { findElementPosition } = require('./utils/positionFinder');

// // --- AI FIX IMPORTS ---
// const { generateFix: generateOllamaFix } = require('./ollamaService/ollamaService'); 
// const { generateFix: generateGeminiFix } = require('./geminiService/geminiService'); 

// // --- GLOBAL STATE ---
// /** @type {any} */
// let globalSettings = {};

// /** * This function pointer will be switched between generateOllamaFix and generateGeminiFix.
//  * @type {function} 
//  */
// let aiGenerateFixFunction = generateOllamaFix; // Default to Ollama


// // 💡 CRITICAL FIX: Export necessary variables immediately to prevent "is not a function" errors
// // This is required because codeActionProvider.js imports server.js before server.js finishes.
// module.exports = {
//     // Expose these as dynamic getters/setters via properties to ensure codeActionProvider.js
//     // gets a reference it can use immediately, preventing the circular dependency crash.
//     get aiGenerateFixFunction() { return aiGenerateFixFunction; },
//     get globalSettings() { return globalSettings; },
//     // Export the core function needed by codeActionProvider.js if required by its logic
//     validateTextDocument: validateTextDocument // Needs to be defined first or exported later, adding here for clarity
// };

// // NOTE: The implementation of validateTextDocument and selectAIFixFunction is placed below.

// // --- CODE ACTION REGISTRATION ---
// // NOTE: This MUST happen after defining the exports above to avoid the crash.
// const { provideCodeActions, resolveCodeAction } = require('./providers/codeActionProvider');


// // --- COMMAND CONSTANT ---
// const OLLAMA_REGENERATE_COMMAND = 'satyaA11yLinter.runOllamaFix'; 
// const DASHBOARD_UPDATE_NOTIFICATION = 'satyaA11yLinter/updateDashboard';

// console.log(`[${FILE_NAME}] BOOT: All required modules loaded successfully.`);


// // --- INITIALIZATION ---

// const connection = createConnection(ProposedFeatures.all);
// const documents = new TextDocuments(TextDocument);

// connection.onInitialize((params) => {
//     console.log(`[${FILE_NAME}] EVENT: onInitialize - Client has connected.`);

//     // Read initial settings
//     globalSettings = params.initializationOptions?.settings || {};
//     aiGenerateFixFunction = selectAIFixFunction(globalSettings);

//     return {
//         capabilities: {
//             textDocumentSync: TextDocumentSyncKind.Incremental,
            
//             codeActionProvider: {
//                 resolveProvider: true, 
//                 codeActionKinds: ['quickfix']
//             },
            
//             executeCommandProvider: {
//                 commands: [OLLAMA_REGENERATE_COMMAND]
//             }
//         }
//     };
// });

// // --- CONFIGURATION HANDLER (Model Switching Logic) ---
// connection.onDidChangeConfiguration(change => {
//     globalSettings = change.settings['satyaA11y'] || change.settings['satya-lsp-ai-v2'] || {};
    
//     aiGenerateFixFunction = selectAIFixFunction(globalSettings);

//     console.log(`[${FILE_NAME}] CONFIG: AI Model updated to: ${globalSettings.modelProvider || 'default'}`);
// });

// function selectAIFixFunction(settings) {
//     const model = settings.modelProvider || (settings.useGemini ? 'gemini' : 'ollama');

//     if (model === 'gemini') {
//         return generateGeminiFix;
//     } else {
//         return generateOllamaFix;
//     }
// }


// // --- CODE ACTION REGISTRATION ---
// connection.onCodeAction(params => provideCodeActions(params, documents, connection));
// connection.onCodeActionResolve(action => resolveCodeAction(action, documents, connection));


// // --- REGENERATE COMMAND HANDLER ---

// connection.onExecuteCommand(async (params) => {
//     if (params.command === OLLAMA_REGENERATE_COMMAND) {
//         // Use the function reference directly from the current scope
//         const activeFn = aiGenerateFixFunction;
        
//         // Safety check
//         if (typeof activeFn !== 'function') {
//              console.error(`[${FILE_NAME}] COMMAND ERROR: AI fix function is not initialized.`);
//              return `Error: AI fix service is not ready.`;
//         }

//         const activeModelName = activeFn === generateGeminiFix ? 'Gemini' : 'Ollama';
//         console.log(`[${FILE_NAME}] COMMAND: Received Regeneration request. Using ${activeModelName}.`);
        
//         const { codeContext, diagnosticMessage } = params.arguments[0];
        
//         try {
//             const fixResult = await activeFn(codeContext, {
//                 message: diagnosticMessage,
//                 settings: globalSettings 
//             }); 

//             const fixedText = fixResult?.fixedText?.trim() || fixResult?.content?.trim(); 

//             if (fixedText) {
//                 console.log(`[${FILE_NAME}] COMMAND: ${activeModelName} fix generated successfully.`);
//                 return fixedText; 
//             } else {
//                 throw new Error(`${activeModelName} returned an empty fix.`);
//             }
//         } catch (error) {
//             console.error(`[${FILE_NAME}] COMMAND ERROR: Failed to regenerate fix (${activeModelName}): ${error.message}`);
//             return `Error: Failed to get fix from ${activeModelName}: ${error.message}`;
//         }
//     }
//     return null;
// });


// // --- DOCUMENT VALIDATION LOGIC (Dashboard Update) ---

// documents.onDidChangeContent(change => {
//     setTimeout(() => validateTextDocument(change.document), 300); 
// });

// /**
//  * The core validation function that gets triggered on document changes.
//  * ⚠️ IMPORTANT: This function definition MUST be available when other modules try to import it.
//  * @param {TextDocument} textDocument The document to validate.
//  */
// async function validateTextDocument(textDocument) {
//     const uri = textDocument.uri;
//     const languageId = textDocument.languageId;
//     const text = textDocument.getText();
//     const diagnostics = [];
//     let rawA11yIssues = []; 

//     try {
//         const auditResults = await runFullA11yAudit(text, languageId, uri);

//         if (auditResults && auditResults.violations) {
            
//             // 1. Process violations into LSP diagnostics
//             for (const violation of auditResults.violations) {
//                 if (!violation.nodes || violation.nodes.length === 0) continue;

//                 for (const node of violation.nodes) {
//                     const position = findElementPosition(textDocument, text, node, violation, languageId);

//                     if (position) {
//                         const diagnostic = {
//                             severity: mapSeverityToLSP(violation.impact),
//                             range: position.range,
//                             message: `${violation.help} (rule: ${violation.id})`,
//                             source: 'Satya a11y-checker',
//                             code: violation.id
//                         };
//                         diagnostics.push(diagnostic);
                        
//                         rawA11yIssues.push({
//                             violation: violation,
//                             node: node,
//                             position: position,
//                             uri: uri,
//                         });
//                     }
//                 }
//             }
            
//             // 2. Send the aggregated data to the client dashboard
//             connection.sendNotification(DASHBOARD_UPDATE_NOTIFICATION, {
//                 results: auditResults, 
//                 issues: rawA11yIssues, 
//             });

//         } else {
//              // Send empty data if no issues are found
//              connection.sendNotification(DASHBOARD_UPDATE_NOTIFICATION, {
//                 results: {},
//                 issues: [],
//             });
//         }
//     } catch (error) {
//         console.error(`[${FILE_NAME}] FATAL ERROR during validation for ${uri}: ${error.message}\n${error.stack}`);
//         connection.window.showErrorMessage(`An unexpected error occurred in the Satya A11y extension: ${error.message}`);
//     }

//     // Send the LSP diagnostics to VSCode's problems panel
//     connection.sendDiagnostics({ uri: uri, diagnostics });
// }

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

// documents.listen(connection);
// connection.listen();

// console.log('--------------------------------------------------');

// // ❌ REMOVED: Redundant module.exports at the end. The dynamic getters at the top handle the import resolution.