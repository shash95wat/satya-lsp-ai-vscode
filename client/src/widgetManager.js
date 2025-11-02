// @ts-check
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
// const fetch = require('node-fetch'); // REMOVED: No longer needed on the client.

// Define the current file name for logging purposes
const FILENAME = path.basename(__filename);

/**
 * Utility function for consistent logging.
 * Logs to the VS Code output channel.
 * @param {string} functionName 
 * @param {string} message 
 * @param {any} [result] - Optional result or output to log
 */
function log(functionName, message, result) {
    const logMessage = `[${FILENAME}] [${functionName}] ${message}`;
    if (result !== undefined) {
        const resultString = typeof result === 'object' ? JSON.stringify(result) : String(result);
        console.log(`${logMessage} -> Result/Output: ${resultString}`);
    } else {
        console.log(logMessage);
    }
}

// --- WIDGET STATE AND DECORATION MANAGEMENT ---

/** @type {vscode.TextEditorDecorationType | undefined} */
let inlineWidgetDecorationType;
/** @type {vscode.WebviewPanel | undefined} */
let currentWebviewPanel;
/** @type {vscode.Uri} */
let currentOriginalUri;
/** @type {vscode.Range} */
let currentRange;
/** @type {string} */
let currentOriginalCode;
/** @type {string} */
let currentDiagnosticMessage;


// --- WIDGET HELPER FUNCTIONS ---

/**
 * Creates the decoration type used to embed the webview panel.
 * @param {vscode.ExtensionContext} context - MUST be the full context object
 * @returns {vscode.TextEditorDecorationType}
 */
function getInlineWidgetDecorationType(context) {
    const FUNCTION_NAME = 'getInlineWidgetDecorationType';
    if (!inlineWidgetDecorationType) {
        log(FUNCTION_NAME, 'Creating new inlineWidgetDecorationType.');
        // Theme color usage is good practice
        inlineWidgetDecorationType = vscode.window.createTextEditorDecorationType({
            is: true,
            light: { after: { backgroundColor: 'rgba(255, 255, 255, 0.1)', borderColor: '#ccc' } },
            dark: { after: { backgroundColor: 'rgba(0, 0, 0, 0.1)', borderColor: '#555' } }
        });
        context.subscriptions.push(inlineWidgetDecorationType);
    }
    return inlineWidgetDecorationType;
}

/**
 * Cleans up the widget decoration and panel.
 * @param {vscode.TextEditor} editor 
 */
function disposeInlineWidget(editor) {
    const FUNCTION_NAME = 'disposeInlineWidget';
    log(FUNCTION_NAME, 'Disposing of inline widget and clearing state.');
    if (inlineWidgetDecorationType) {
        editor.setDecorations(inlineWidgetDecorationType, []);
    }
    currentWebviewPanel?.dispose();
    currentWebviewPanel = undefined;
    currentOriginalUri = undefined;
    currentRange = undefined;
    currentOriginalCode = undefined;
    currentDiagnosticMessage = undefined;
    log(FUNCTION_NAME, 'Cleanup complete.');
}


/**
 * Generates the HTML for the Webview Panel.
 * @param {vscode.Webview} webview
 * @param {vscode.ExtensionUri} extensionUri
 * @returns {string}
 */
function getWebviewContent(webview, extensionUri) {
    const FUNCTION_NAME = 'getWebviewContent';
    
    // Path to your inline widget HTML file
        const widgetPath = vscode.Uri.joinPath(extensionUri, 'client', 'out', 'inlineWidget.html');

// const widgetPath = path.join(__dirname, "inlineWidget.html");
    
    if (!fs.existsSync(widgetPath.fsPath)) {
        log(FUNCTION_NAME, 'ERROR: Widget HTML file not found.', widgetPath.fsPath);
        return '<h1>Error: Inline Widget HTML (client/src/inlineWidget.html) not found.</h1>';
    }

    const htmlContent = fs.readFileSync(widgetPath.fsPath, 'utf8');
    const resourceUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'client', 'src'));
    
    // Replace the placeholder for resource loading
    const finalHtml = htmlContent.replace(/\{\{resourcePath\}\}/g, resourceUri.toString());
    
    return finalHtml;
}


/**
 * Main function to display the inline interactive widget. This is the command handler.
 * * @param {vscode.ExtensionContext} context - The extension context 
 * @param {vscode.Uri} originalUri 
 * @param {object} rangeLSP - LSP range object {start: {line, char}, end: {line, char}}
 * @param {string} initialFixedText 
 * @param {string} originalCode 
 * @param {string} diagnosticMessage 
 */
async function showInlineWidget(context, originalUri, rangeLSP, initialFixedText, originalCode, diagnosticMessage) {
    const FUNCTION_NAME = 'showInlineWidget';
    
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.toString() !== originalUri.toString()) {
        const error = 'Cannot display AI widget: Original editor not active.';
        vscode.window.showErrorMessage(error);
        return;
    }
    
    // Convert LSP range to VS Code Range object
    const range = new vscode.Range(
        new vscode.Position(rangeLSP.start.line, rangeLSP.start.character),
        new vscode.Position(rangeLSP.end.line, rangeLSP.end.character)
    );
    
    // 1. Setup State and Cleanup
    disposeInlineWidget(editor);
    currentOriginalUri = originalUri;
    currentRange = range;
    currentOriginalCode = originalCode;
    currentDiagnosticMessage = diagnosticMessage;

    // 2. Create Webview Panel
    const panel = vscode.window.createWebviewPanel(
        'inlineFixWidget', 
        'AI Fix Widget Control', 
        vscode.ViewColumn.Beside, // Open control panel beside the editor
        {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'client', 'src')] 
        }
    );
    currentWebviewPanel = panel;

    // 3. Set HTML Content
    panel.webview.html = getWebviewContent(panel.webview, context.extensionUri);

    // 4. Handle messages from the Webview (Accept, Reject, Regenerate)
    panel.webview.onDidReceiveMessage(async message => {
        const currentFixedText = message.content; 
        
        // Define the full range for applying the edit
        const fullRange = new vscode.Range(
            currentRange.start.line, 
            0, 
            currentRange.end.line, 
            editor.document.lineAt(currentRange.end.line).text.length
        );

        log(FUNCTION_NAME, `Received message command: ${message.command}`);

        switch (message.command) {
            case 'requestInitialContent':
                // Send the initial fix suggestion back to the webview HTML/JS
                panel.webview.postMessage({
                    command: 'initialContent',
                    content: initialFixedText,
                    diagnostic: currentDiagnosticMessage,
                });
                break;

            case 'accept':
                // Apply the replacement edit
                await editor.edit(editBuilder => {
                    editBuilder.replace(fullRange, currentFixedText);
                });
                vscode.window.showInformationMessage('AI Fix Applied.');
                disposeInlineWidget(editor);
                break;
                
            case 'reject':
                // Close the widget without applying changes
                disposeInlineWidget(editor);
                break;
                
            case 'regenerate':
                log(FUNCTION_NAME, 'Regenerate requested. Sending command to LSP server.');
                await vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: "AI Fix: Regenerating suggestion...",
                    cancellable: false
                }, async () => {
                    try {
                        // 🚀 CRITICAL: Execute the server-side command (Ollama or Gemini, server decides)
                        const newFixedText = await vscode.commands.executeCommand('satyaA11yLinter.runOllamaFix', {
                            codeContext: currentOriginalCode, 
                            diagnosticMessage: currentDiagnosticMessage
                        });

                        if (typeof newFixedText === 'string' && !newFixedText.startsWith('Error:')) {
                            currentWebviewPanel?.webview.postMessage({
                                command: 'updateContent',
                                content: newFixedText.trim()
                            });
                        } else {
                            const errorMessage = (typeof newFixedText === 'string') ? newFixedText : 'Server returned an invalid fix.';
                            throw new Error(errorMessage);
                        }
                    } catch (error) {
                        log(FUNCTION_NAME, 'Regeneration failed.', error.message);
                        vscode.window.showErrorMessage(`Regeneration failed: ${error.message}`);
                        currentWebviewPanel?.webview.postMessage({
                            command: 'updateContent',
                            content: `--- Error: Regeneration failed: ${error.message} ---`
                        });
                    }
                });
                break;
        }
    });

    // 5. Position the Webview via Decoration
    const decorationType = getInlineWidgetDecorationType(context); 
    const decoration = { 
        range: new vscode.Range(range.start.line, 0, range.start.line, 0), 
        renderOptions: {
            after: {
                // Inform the user that the controls are in the webview panel
                contentText: '... AI Fix Widget Active (Controls in Webview Panel) ...',
                color: new vscode.ThemeColor('editorWarning.foreground')
            }
        }
    };
    editor.setDecorations(decorationType, [decoration]);

    // 6. Cleanup when the Webview Panel is closed by the user
    panel.onDidDispose(() => {
        disposeInlineWidget(editor);
    });
}

module.exports = {
    showInlineWidget,
};

// // @ts-check
// const vscode = require('vscode');
// const path = require('path');
// const fs = require('fs');
// const fetch = require('node-fetch');

// // Define the current file name for logging purposes
// const FILENAME = path.basename(__filename);

// /**
//  * Utility function for consistent logging.
//  * Logs to the VS Code output channel (assuming one exists or is created elsewhere, 
//  * but for this file, we'll use console.log as a fallback/simple implementation).
//  * @param {string} functionName 
//  * @param {string} message 
//  * @param {any} [result] - Optional result or output to log
//  */
// function log(functionName, message, result) {
//     const logMessage = `[${FILENAME}] [${functionName}] ${message}`;
//     if (result !== undefined) {
//         // Only log results if they are important (like success, error, or data)
//         const resultString = typeof result === 'object' ? JSON.stringify(result) : String(result);
//         console.log(`${logMessage} -> Result/Output: ${resultString}`);
//     } else {
//         console.log(logMessage);
//     }
// }

// // --- WIDGET STATE AND DECORATION MANAGEMENT ---
// // NOTE: Global state must be managed outside of functions that rely on arguments.
// /** @type {vscode.TextEditorDecorationType | undefined} */
// let inlineWidgetDecorationType;
// /** @type {vscode.WebviewPanel | undefined} */
// let currentWebviewPanel;
// /** @type {vscode.Uri} */
// let currentOriginalUri;
// /** @type {vscode.Range} */
// let currentRange;
// /** @type {string} */
// let currentOriginalCode;
// /** @type {string} */
// let currentDiagnosticMessage;

// // --- LLM API UTILITIES ---

// // Utility function to make the Gemini API call (reads config from settings)
// /**
//  * @param {string} codeContext 
//  * @param {string} userPrompt 
//  * @returns {Promise<{content: string}>}
//  */
// async function callGeminiApi(codeContext, userPrompt) {
//     const FUNCTION_NAME = 'callGeminiApi';
//     log(FUNCTION_NAME, 'Starting API call for Gemini.', { codeContextLength: codeContext.length, userPromptLength: userPrompt.length });
    
//     const config = vscode.workspace.getConfiguration('satyaA11y');
//     const apiKey = config.get('geminiApiKey');
//     const apiEndpoint = config.get('geminiApiEndpoint');

//     if (!apiKey || !apiEndpoint) {
//         const error = 'Gemini API key or endpoint is not configured in extension settings.';
//         log(FUNCTION_NAME, 'Configuration error.', error);
//         throw new Error(error);
//     }

//     const apiUrl = `${apiEndpoint}${apiKey}`;
//     const systemInstruction = `You are an expert programmer. Provide ONLY the corrected code block to fix the user's issue. Do not include markdown language fences.`;
//     const userContent = `Code to fix:\n---\n${codeContext}\n---Issue: ${userPrompt}`;

//     try {
//         const response = await fetch(apiUrl, {
//             method: 'POST',
//             headers: { 'Content-Type': 'application/json' },
//             body: JSON.stringify({
//                 contents: [{ parts: [{ text: userContent }] }],
//                 systemInstruction: { parts: [{ text: systemInstruction }] },
//             })
//         });

//         if (!response.ok) {
//             const error = `Gemini API failed with status ${response.status}.`;
//             log(FUNCTION_NAME, 'API call failed (HTTP status not OK).', error);
//             throw new Error(error);
//         }

//         const data = await response.json();
//         const content = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || 'Error: Empty response.';
        
//         log(FUNCTION_NAME, 'API call successful. Returning content.', { contentPreview: content.substring(0, 50) + '...' });
//         return { content };
//     } catch (error) {
//         log(FUNCTION_NAME, 'Exception during API call.', error.message);
//         throw error;
//     }
// }

// // --- LLM ROUTER ---
// /**
//  * Calls the appropriate LLM based on user settings.
//  * @param {vscode.ExtensionContext} context 
//  * @param {string} codeContext 
//  * @param {string} diagnosticMessage 
//  * @returns {Promise<{content: string}>}
//  */
// async function regenerateFix(context, codeContext, diagnosticMessage) {
//     const FUNCTION_NAME = 'regenerateFix';
//     log(FUNCTION_NAME, 'Starting regeneration based on settings.', { diagnosticMessage });

//     const config = vscode.workspace.getConfiguration('satyaA11y');
//     const useGemini = config.get('useGemini');
    
//     // The prompt guides the AI to only return code for replacement
//     const prompt = `Fix the accessibility violation: "${diagnosticMessage}". Only return the corrected code block.`;

//     if (useGemini) {
//         log(FUNCTION_NAME, 'Path: Using Gemini API.');
//         // --- GEMINI PATH (External) ---
//         return callGeminiApi(codeContext, prompt);
//     } else {
//         log(FUNCTION_NAME, 'Path: Using Ollama via LSP command.');
//         // --- OLLAMA PATH (Internal LSP, requires command execution) ---
//         try {
//             // CRITICAL: Execute a command handled by the LSP server to run Ollama locally.
//             const result = await vscode.commands.executeCommand('satyaA11yLinter.runOllamaFix', {
//                 codeContext: codeContext, 
//                 diagnosticMessage: diagnosticMessage
//             });
            
//             if (typeof result === 'string') {
//                 if (result.startsWith('Error:')) {
//                     log(FUNCTION_NAME, 'Ollama command returned an error string.', result);
//                     throw new Error(result);
//                 }
//                 // The server returns the fixed code string directly
//                 log(FUNCTION_NAME, 'Ollama fix successful. Returning content.', { contentPreview: result.substring(0, 50) + '...' });
//                 return { content: result };
//             } else {
//                 const error = 'Ollama service did not return a valid fixed text string.';
//                 log(FUNCTION_NAME, 'Ollama command returned invalid type.', result);
//                 throw new Error(error);
//             }
//         } catch (error) {
//             log(FUNCTION_NAME, 'Exception during Ollama command execution.', error.message);
//             throw error;
//         }
//     }
// }

// // --- WIDGET HELPER FUNCTIONS ---

// /**
//  * Creates the decoration type used to embed the webview panel.
//  * @param {vscode.ExtensionContext} context - MUST be the full context object
//  * @returns {vscode.TextEditorDecorationType}
//  */
// function getInlineWidgetDecorationType(context) {
//     const FUNCTION_NAME = 'getInlineWidgetDecorationType';
//     if (!inlineWidgetDecorationType) {
//         log(FUNCTION_NAME, 'Creating new inlineWidgetDecorationType.');
//         inlineWidgetDecorationType = vscode.window.createTextEditorDecorationType({
//             is: true,
//             light: { after: { backgroundColor: 'rgba(255, 255, 255, 0.1)', borderColor: '#ccc' } },
//             dark: { after: { backgroundColor: 'rgba(0, 0, 0, 0.1)', borderColor: '#555' } }
//         });
//         // We push to subscriptions to ensure cleanup when the extension shuts down
//         context.subscriptions.push(inlineWidgetDecorationType);
//     }
//     log(FUNCTION_NAME, 'Returning inlineWidgetDecorationType.');
//     return inlineWidgetDecorationType;
// }

// /**
//  * Cleans up the widget decoration and panel.
//  * @param {vscode.TextEditor} editor 
//  */
// function disposeInlineWidget(editor) {
//     const FUNCTION_NAME = 'disposeInlineWidget';
//     log(FUNCTION_NAME, 'Disposing of inline widget and clearing state.');
//     if (inlineWidgetDecorationType) {
//         editor.setDecorations(inlineWidgetDecorationType, []);
//     }
//     currentWebviewPanel?.dispose();
//     currentWebviewPanel = undefined;
//     currentOriginalUri = undefined;
//     currentRange = undefined;
//     currentOriginalCode = undefined;
//     currentDiagnosticMessage = undefined;
//     log(FUNCTION_NAME, 'Cleanup complete.');
// }


// /**
//  * Generates the HTML for the Webview Panel.
//  * @param {vscode.Webview} webview
//  * @param {vscode.ExtensionUri} extensionUri
//  * @returns {string}
//  */
// function getWebviewContent(webview, extensionUri) {
//     const FUNCTION_NAME = 'getWebviewContent';
//     log(FUNCTION_NAME, 'Generating webview HTML content.', { extensionPath: extensionUri.fsPath });
    
//     // FIX: Using extensionUri (a valid URI object) as the base for joinPath
//     const widgetPath = vscode.Uri.joinPath(extensionUri, 'client', 'src', 'inlineWidget.html');
    
//     if (!fs.existsSync(widgetPath.fsPath)) {
//         log(FUNCTION_NAME, 'ERROR: Widget HTML file not found.', widgetPath.fsPath);
//         return '<h1>Error: Inline Widget HTML not found.</h1>';
//     }

//     const htmlContent = fs.readFileSync(widgetPath.fsPath, 'utf8');
//     const resourceUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'client', 'src'));
    
//     const finalHtml = htmlContent.replace(/\{\{resourcePath\}\}/g, resourceUri.toString());
    
//     log(FUNCTION_NAME, 'HTML content successfully generated.', { contentSize: finalHtml.length });
//     return finalHtml;
// }


// /**
//  * Main function to display the inline interactive widget. This is the command handler.
//  * * @param {vscode.ExtensionContext} context - The extension context (needed for Uri creation, subscriptions, and LLM router)
//  * @param {vscode.Uri} originalUri 
//  * @param {object} rangeLSP - LSP range object {start: {line, char}, end: {line, char}}
//  * @param {string} initialFixedText 
//  * @param {string} originalCode 
//  * @param {string} diagnosticMessage 
//  */
// async function showInlineWidget(context, originalUri, rangeLSP, initialFixedText, originalCode, diagnosticMessage) {
//     const FUNCTION_NAME = 'showInlineWidget';
//     log(FUNCTION_NAME, 'Starting widget display process.', { 
//         uri: originalUri.toString(), 
//         range: rangeLSP, 
//         diagnostic: diagnosticMessage 
//     });

//     const editor = vscode.window.activeTextEditor;
//     if (!editor || editor.document.uri.toString() !== originalUri.toString()) {
//         const error = 'Cannot display AI widget: Original editor not active.';
//         log(FUNCTION_NAME, 'Precondition check failed.', error);
//         vscode.window.showErrorMessage(error);
//         return;
//     }
    
//     // Convert LSP range to VS Code Range object
//     const range = new vscode.Range(
//         new vscode.Position(rangeLSP.start.line, rangeLSP.start.character),
//         new vscode.Position(rangeLSP.end.line, rangeLSP.end.character)
//     );
    
//     // 1. Setup State and Cleanup
//     log(FUNCTION_NAME, 'Disposing of any existing widget and setting up state.');
//     disposeInlineWidget(editor);
//     currentOriginalUri = originalUri;
//     currentRange = range;
//     currentOriginalCode = originalCode;
//     currentDiagnosticMessage = diagnosticMessage;

//     // 2. Create Webview Panel
//     const panel = vscode.window.createWebviewPanel(
//         'inlineFixWidget', 
//         'AI Fix Widget Control', 
//         vscode.ViewColumn.Beside,
//         {
//             enableScripts: true,
//             retainContextWhenHidden: true,
//             // FIX: Use context.extensionUri for localResourceRoots
//             localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'client', 'src')] 
//         }
//     );
//     currentWebviewPanel = panel;
//     log(FUNCTION_NAME, 'Webview panel created.', { viewColumn: vscode.ViewColumn.Beside });

//     // 3. Set HTML Content
//     panel.webview.html = getWebviewContent(panel.webview, context.extensionUri);

//     // 4. Handle messages from the Webview (Accept, Reject, Regenerate)
//     log(FUNCTION_NAME, 'Setting up webview message handler.');
//     panel.webview.onDidReceiveMessage(async message => {
//         const fullRange = new vscode.Range(
//             currentRange.start.line, 
//             0, 
//             currentRange.end.line, 
//             editor.document.lineAt(currentRange.end.line).text.length
//         );
//         const currentFixedText = message.content; 

//         log(FUNCTION_NAME, `Received message command: ${message.command}`, { 
//             contentPreview: message.content?.substring(0, 30) + '...' 
//         });

//         switch (message.command) {
//             case 'requestInitialContent':
//                 panel.webview.postMessage({
//                     command: 'initialContent',
//                     content: initialFixedText,
//                     diagnostic: currentDiagnosticMessage,
//                 });
//                 log(FUNCTION_NAME, 'Sent initial content to webview.');
//                 break;

//             case 'accept':
//                 await editor.edit(editBuilder => {
//                     editBuilder.replace(fullRange, currentFixedText);
//                 });
//                 log(FUNCTION_NAME, 'Fix applied to document. Disposing widget.');
//                 vscode.window.showInformationMessage('AI Fix Applied.');
//                 disposeInlineWidget(editor);
//                 break;
                
//             case 'reject':
//                 log(FUNCTION_NAME, 'Fix rejected by user. Disposing widget.');
//                 disposeInlineWidget(editor);
//                 break;
                
//             case 'regenerate':
//                 log(FUNCTION_NAME, 'Regenerate requested. Starting progress.');
//                 await vscode.window.withProgress({
//                     location: vscode.ProgressLocation.Notification,
//                     title: "AI Fix: Regenerating suggestion...",
//                     cancellable: false
//                 }, async () => {
//                     try {
//                         const newResponse = await regenerateFix(context, currentOriginalCode, currentDiagnosticMessage);
                        
//                         currentWebviewPanel?.webview.postMessage({
//                             command: 'updateContent',
//                             content: newResponse.content 
//                         });
//                         log(FUNCTION_NAME, 'Regeneration successful. Sent updateContent.', { contentPreview: newResponse.content.substring(0, 50) + '...' });
//                     } catch (error) {
//                         log(FUNCTION_NAME, 'Regeneration failed.', error.message);
//                         vscode.window.showErrorMessage(`Regeneration failed: ${error.message}`);
//                         currentWebviewPanel?.webview.postMessage({
//                             command: 'updateContent',
//                             content: `--- Error: Regeneration failed: ${error.message} ---`
//                         });
//                     }
//                 });
//                 break;
//         }
//     });

//     // 5. Position the Webview via Decoration
//     const decorationType = getInlineWidgetDecorationType(context); 
//     const decoration = { 
//         range: new vscode.Range(range.start.line, 0, range.start.line, 0), 
//         renderOptions: {
//             after: {
//                 contentText: '... AI Fix Widget Active (Controls in Webview Panel) ...',
//                 color: new vscode.ThemeColor('editorWarning.foreground')
//             }
//         }
//     };
//     editor.setDecorations(decorationType, [decoration]);
//     log(FUNCTION_NAME, `Applied decoration at line ${range.start.line}.`);

//     // 6. Cleanup when the Webview Panel is closed by the user
//     panel.onDidDispose(() => {
//         log(FUNCTION_NAME, 'Webview panel disposed event received.');
//         disposeInlineWidget(editor);
//     });
//     log(FUNCTION_NAME, 'Widget display process finished successfully.');
// }

// module.exports = {
//     showInlineWidget,
// };