// @ts-check
const { CodeActionKind } = require('vscode-languageserver/node.js');

// ❌ REMOVED: const { aiGenerateFixFunction, globalSettings } = require('../server'); 
// The variables will be loaded lazily inside the resolveCodeAction function.

const FILE_NAME = 'codeActionProvider.js';
const EXPECTED_DIAGNOSTIC_SOURCE = 'Satya a11y-checker';
const APPLY_AI_FIX_COMMAND = 'satyaA11yLinter.previewAndApplyFix'; 

// NOTE: provideCodeActions remains unchanged as it doesn't need the global variables yet.

/**
 * Handles the textDocument/codeAction request to provide AI-powered fixes.
 * ...
 */
function provideCodeActions(params, documents, connection) {
    // ... (Code remains the same) ...
    const actions = [];
    const documentUri = params.textDocument.uri;

    for (const diagnostic of params.context.diagnostics) {
        if (diagnostic.source === EXPECTED_DIAGNOSTIC_SOURCE) {
            const data = {
                uri: documentUri,
                range: diagnostic.range,
                diagnosticMessage: diagnostic.message,
                isAIQuickFix: true 
            };
            
            const fixAction = {
                title: `✨ AIFix: Interactive Widget`, 
                kind: CodeActionKind.QuickFix,
                isPreferred: true,
                diagnostics: [diagnostic],
                data: data,
            };
            actions.push(fixAction);
        }
    }
    return actions;
}

/**
 * Handles the codeAction/resolve request. 
 * This function calls the dynamically selected LLM (Ollama or Gemini).
 * @param{import('vscode-languageserver').CodeAction}action
 * @param{import('vscode-languageserver').TextDocuments}documents
 * @param{import('vscode-languageserver').Connection}connection
 * @returns{Promise<import('vscode-languageserver').CodeAction>}
 */
async function resolveCodeAction(action, documents, connection) {
    const FUNCTION_NAME = 'resolveCodeAction';
    if (action.kind !== CodeActionKind.QuickFix || !action.data) { return action; }

    // 🚀 CRITICAL FIX: LAZY IMPORT
    // Load the dynamic state inside the function execution flow. 
    // By this point, server.js has finished initializing the exports.
    let aiGenerateFixFunction, globalSettings;
    try {
        const serverExports = require('../server');
        aiGenerateFixFunction = serverExports.aiGenerateFixFunction;
        globalSettings = serverExports.globalSettings;
    } catch (e) {
        // Fallback or error if server exports fail completely
        console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Failed to load server state:`, e.message);
        connection.window.showErrorMessage('AI Fix failed: Server state unavailable.');
        return action;
    }

    // --- Safety Check ---
    if (typeof aiGenerateFixFunction !== 'function' || !globalSettings) {
        const errorMsg = `AI Fix failed: Service function not initialized.`;
        console.error(`[${FILE_NAME}/${FUNCTION_NAME}] ${errorMsg}`);
        connection.window.showErrorMessage(errorMsg);
        action.title = "AI Fix Failed (Initialization)";
        return action;
    }

    const data = action.data;
    const document = documents.get(data.uri);
    if (!document) { 
        console.error(`[${FILE_NAME}/${FUNCTION_NAME}] Document not found for URI: ${data.uri}`);
        return action; 
    }
    
    // --- 1. Preprocess: Extract the Original Code Snippet ---
    const originalCode = document.getText(data.range); 
    
    connection.window.showInformationMessage('✨ AI Fix: Generating suggestion...');

    // 2. Call the dynamically selected service (Gemini or Ollama)
    try {
        const fixResult = await aiGenerateFixFunction(originalCode, {
            message: data.diagnosticMessage,
            settings: globalSettings // Pass configuration settings (API key/host/model)
        });
        
        // Handle both Ollama (fixedText) and Gemini (content) return structures
        const fixedText = fixResult?.fixedText?.trim() || fixResult?.content?.trim();
        
        if (fixedText && fixedText.length > 0) {
            
            // --- 3. Package result into a Client Command ---
            action.command = {
                title: action.title,
                command: APPLY_AI_FIX_COMMAND,
                arguments: [
                    data.uri, 
                    data.range, 
                    fixedText,                 // 2: Initial Fixed Text (from LLM)
                    originalCode,              // 3: Original Code (for Regeneration context)
                    data.diagnosticMessage     // 4: Diagnostic Message (for Widget UI)
                ]
            };
            
            action.title = `✨ AI Fix: Interactive Widget`;
            action.edit = undefined; 
            
        } else {
            connection.window.showErrorMessage('AI Fix failed: Fix was empty. Try regenerating in the widget.');
            action.title = "AI Fix Failed (Empty Response)";
        }

    } catch (error) {
        console.error(`[${FILE_NAME}/${FUNCTION_NAME}] AI Service Error: ${error.message}`);
        connection.window.showErrorMessage(`AI Fix Failed: ${error.message}`);
        action.title = "AI Fix Failed (Service Error)";
    }

    return action;
}

module.exports = {
    provideCodeActions,
    resolveCodeAction,
    APPLY_AI_FIX_COMMAND
};