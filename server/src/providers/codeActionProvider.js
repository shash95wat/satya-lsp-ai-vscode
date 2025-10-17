//@ts-check
const { CodeActionKind } = require('vscode-languageserver/node.js');
const { generateFix } = require('../ollamaService/ollamaService.js');
const FILE_NAME = 'codeActionProvider.js';
const EXPECTED_DIAGNOSTIC_SOURCE = 'Satya a11y-checker';

// --- NEW COMMAND CONSTANT ---
// This command will be executed by the VS Code client to launch the Webview UI.
const APPLY_AI_FIX_COMMAND = 'satyaA11yLinter.previewAndApplyFix'; 

/**
 * Handles the textDocument/codeAction request to provide AI-powered fixes.
 * * @param{import('vscode-languageserver').CodeActionParams}params
 * @param{import('vscode-languageserver').TextDocuments}documents
 * @param{import('vscode-languageserver').Connection}connection
 * @returns{import('vscode-languageserver').CodeAction[]}
 */
function provideCodeActions(params, documents, connection) {
    const actions = [];
    const documentUri = params.textDocument.uri;

    for (const diagnostic of params.context.diagnostics) {
        if (diagnostic.source === EXPECTED_DIAGNOSTIC_SOURCE) {
            const data = {
                uri: documentUri,
                range: diagnostic.range,
                diagnosticMessage: diagnostic.message,
            };
            
            /**@type{import('vscode-languageserver').CodeAction}*/
            const fixAction = {
                // KEY CHANGE: Inform the user this is an interactive step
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
 * This function calls the LLM (Ollama) and then packages the result into a command.
 * * @param{import('vscode-languageserver').CodeAction}action
 * @param{import('vscode-languageserver').TextDocuments}documents
 * @param{import('vscode-languageserver').Connection}connection
 * @returns{Promise<import('vscode-languageserver').CodeAction>}
 */
async function resolveCodeAction(action, documents, connection) {
    const FUNCTION_NAME = 'resolveCodeAction';
    if (action.kind !== CodeActionKind.QuickFix || !action.data) { return action; }

    const data = action.data;
    const document = documents.get(data.uri);
    if (!document) { return action; }
    
    // --- 1. Extract the Original Code Snippet (needed for regeneration logic) ---
    const originalCode = document.getText(data.range); 
    
    connection.window.showInformationMessage('✨ AI Fix: Generating suggestion...');

    // Call the Ollama service to get the fix
    const fixResult = await generateFix(document, {
        range: data.range,
        message: data.diagnosticMessage,
        severity: 1,
    });
    
    if (fixResult && fixResult.fixedText && fixResult.fixedText.length > 0) {
        
        // --- KEY CHANGE: Return a Command, NOT an Edit ---
        // The command arguments carry all the data the client needs to open the widget
        action.command = {
            title: action.title,
            command: APPLY_AI_FIX_COMMAND,
            arguments: [
                data.uri,                       // 0: Original Document URI
                data.range,                     // 1: Range to replace
                fixResult.fixedText.trim(),     // 2: Initial Fixed Text (from Ollama)
                originalCode,                   // 3: Original Code (for Regeneration context)
                data.diagnosticMessage          // 4: Diagnostic Message (for Widget UI)
            ]
        };
        // ------------------------------------------------------------------------
        
        action.title = `✨ AI Fix: Interactive Widget`;
        // Ensure no WorkspaceEdit is attached, otherwise the fix will be applied instantly
        action.edit = undefined; 
    } else {
        connection.window.showErrorMessage('AI Fix failed: Could not get a response from Ollama or fix was empty.');
        action.title = "AI Fix Failed (Try again)";
    }

    return action;
}

module.exports = {
    provideCodeActions,
    resolveCodeAction,
    APPLY_AI_FIX_COMMAND
};
