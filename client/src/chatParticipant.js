// @ts-check
const vscode = require('vscode');

const CHAT_PARTICIPANT_ID = 'satyaA11y.chatAssistant';
const CHAT_PARTICIPANT_NAME = 'Satya';

/**
 * Handles the logic for the chat participant when a user queries it.
 * This function uses the LSP server's command to generate fixes.
 * @param {vscode.ChatRequest} request
 * @param {vscode.ChatContext} context
 * @param {vscode.ChatResponseStream} stream
 * @param {vscode.CancellationToken} token
 */
const chatRequestHandler = async (request, context, stream, token) => {
    // 1. Get Context from the editor (since this is for inline chat)
    const editor = vscode.window.activeTextEditor;
    let codeContext = '';

    if (editor && !editor.selection.isEmpty) {
        codeContext = editor.document.getText(editor.selection);
    } else if (editor) {
        // Fallback: Use the whole document content if nothing is selected
        codeContext = editor.document.getText();
    }

    if (!editor) {
        stream.markdown('No active editor found.');
        return;
    }

    const userPrompt = request.prompt;

    if (!userPrompt) {
        stream.markdown('Please provide a prompt.');
        return;
    }

    stream.markdown(`🤖 Processing request using ${CHAT_PARTICIPANT_NAME}...`);

    try {
        // 2. Call the server-side command (Ollama/Gemini)
        // We reuse the existing command 'satyaA11yLinter.runOllamaFix' which the server handles.
        /** @type {string} */
        const llmResponse = await vscode.commands.executeCommand('satyaA11yLinter.runOllamaFix', {
            codeContext: codeContext,
            diagnosticMessage: userPrompt
        });

        if (llmResponse && !llmResponse.startsWith('Error:')) {
            // Stream the response back to the chat UI
            // Since the server returns just the code or text, we wrap it in a code block if it looks like code
            // But for Inline Chat, returning a code block is good.

            stream.markdown('\n\nHere is the suggested fix:\n');
            stream.markdown('```' + editor.document.languageId + '\n' + llmResponse + '\n```');

            // In Inline Chat, we don't need to instruct user to use edit controls, 
            // the chat UI handles "Accept" (cmd+enter) to apply the code block if it's an inline chat session.
        } else {
            stream.markdown(`\n\nSorry, the AI returned an error or empty response: ${llmResponse}`);
        }

    } catch (error) {
        console.error('Chat Participant Error:', error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        stream.markdown(`\n\nAn error occurred while communicating with the AI service: ${errorMessage}`);
    }
};

/**
 * Registers the chat participant with VS Code.
 * @param {vscode.ExtensionContext} context
 */
function registerChatParticipant(context) {
    // This creates the chat entry point (@a11yBot in the chat view)
    const participant = vscode.chat.createChatParticipant(CHAT_PARTICIPANT_ID, chatRequestHandler);

    participant.iconPath = vscode.Uri.joinPath(context.extensionUri, 'images', 'icon.png'); // Optional: Add icon if available

    context.subscriptions.push(participant);
}

module.exports = {
    registerChatParticipant,
};
