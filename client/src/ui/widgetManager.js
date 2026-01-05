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
/** @type {vscode.Uri | undefined} */
let currentOriginalUri;
/** @type {vscode.Range | undefined} */
let currentRange;
/** @type {string | undefined} */
let currentOriginalCode;
/** @type {string | undefined} */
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
 * @param {vscode.Uri} extensionUri
 * @returns {string}
 */
function getWebviewContent(webview, extensionUri) {
    const FUNCTION_NAME = 'getWebviewContent';

    // Path to your inline widget HTML file
    const widgetPath = vscode.Uri.joinPath(extensionUri, 'client', 'out', 'templates', 'inlineWidget.html');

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
 * @param {{start: {line: number, character: number}, end: {line: number, character: number}}} rangeLSP - LSP range object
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
        if (!currentRange) {
            log(FUNCTION_NAME, 'Warning: currentRange is undefined during message handling.');
            return;
        }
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
                        const err = /** @type {Error} */ (error);
                        log(FUNCTION_NAME, 'Regeneration failed.', err.message);
                        vscode.window.showErrorMessage(`Regeneration failed: ${err.message}`);
                        currentWebviewPanel?.webview.postMessage({
                            command: 'updateContent',
                            content: `--- Error: Regeneration failed: ${err.message} ---`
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