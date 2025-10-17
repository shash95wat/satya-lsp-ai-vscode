// @ts-check
const vscode = require('vscode');
const { runLlmQuery } = require('../llm_service/geminiService');

const ISOLATED_CHAT_COMMAND = 'isolatedCodeAssist.startInlineChat';

/**
 * Registers the standalone command for inline chat (not tied to LSP diagnostics).
 * @param {vscode.ExtensionContext} context
 */
function registerIsolatedChatCommand(context) {
    const inlineChatDisposable = vscode.commands.registerTextEditorCommand(
        ISOLATED_CHAT_COMMAND,
        async (editor) => {
            const document = editor.document;
            const selection = editor.selection;
            const codeContext = document.getText(selection);

            if (!codeContext) {
                vscode.window.showWarningMessage('Please select a block of code to use the Isolated AI Chat.');
                return;
            }

            const userPrompt = await vscode.window.showInputBox({
                prompt: `Isolated AI Chat: Ask about the selected code:`,
                placeHolder: "E.g., 'Refactor this for performance' or 'Explain this logic.'"
            });

            if (!userPrompt) { return; }

            vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: "Isolated AI: Generating response...",
                cancellable: false
            }, async () => {
                try {
                    const llmResponse = await runLlmQuery(codeContext, userPrompt);
                    
                    if (llmResponse.content && llmResponse.mode === 'CODE_REPLACE') {
                        await editor.edit(editBuilder => {
                            editBuilder.replace(selection, llmResponse.content);
                        });
                        vscode.window.showInformationMessage('Isolated AI: Code replaced successfully. (Ctrl+Z to undo)');
                    } else if (llmResponse.content && llmResponse.mode === 'TEXT_INSERT') {
                        const insertPosition = selection.end;
                        const insertText = `\n\n// Isolated AI Explanation: ${llmResponse.content}\n`; 
                        await editor.edit(editBuilder => {
                            editBuilder.insert(insertPosition, insertText);
                        });
                        vscode.window.showInformationMessage('Isolated AI: Explanation inserted.');
                    } else {
                        vscode.window.showWarningMessage('Isolated AI: Received an empty response from the LLM.');
                    }
                } catch (error) {
                    console.error('Inline chat execution error:', error);
                }
            });
        }
    );
    context.subscriptions.push(inlineChatDisposable);
}

module.exports = {
    registerIsolatedChatCommand,
};