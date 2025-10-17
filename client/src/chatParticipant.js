// @ts-check
const vscode = require('vscode');
const { runLlmQuery } = require('../llm_service/geminiService');

const CHAT_PARTICIPANT_ID = 'satyaA11y.chatAssistant'; 
const CHAT_PARTICIPANT_NAME = 'a11yBot'; 

/**
 * Handles the logic for the chat participant when a user queries it.
 * This function uses your existing isolated LLM service.
 * * @type {vscode.ChatRequestHandler}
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

    const userPrompt = request.prompt;
    
    if (!userPrompt) {
        stream.markdown('Please provide a prompt.');
        return;
    }

    stream.markdown(`🤖 Processing request using ${CHAT_PARTICIPANT_NAME}...`);

    try {
        // 2. Call the isolated Gemini service
        const llmResponse = await runLlmQuery(codeContext, userPrompt);
        
        if (llmResponse.content) {
            // Stream the response back to the chat UI
            if (llmResponse.mode === 'CODE_REPLACE') {
                // If it's a code replacement, format it nicely
                stream.markdown('```\n' + llmResponse.content + '\n```');
                stream.markdown('\n\n*(Use the built-in edit controls to apply the change)*');
            } else {
                // Otherwise, stream the text explanation
                stream.markdown(llmResponse.content);
            }
        } else {
            stream.markdown('Sorry, the AI returned an empty response.');
        }

    } catch (error) {
        console.error('Chat Participant Error:', error);
        stream.markdown('An error occurred while communicating with the LLM.');
    }
};

/**
 * Registers the chat participant with VS Code.
 * @param {vscode.ExtensionContext} context
 */
function registerChatParticipant(context) {
    // This creates the chat entry point (@a11yBot in the chat view)
    const participant = vscode.chat.createChatParticipant(CHAT_PARTICIPANT_ID, chatRequestHandler);
    
    participant.description = 'An isolated AI assistant for accessibility and code fixes.';
    participant.fullName = 'Satya A11y Chat Assistant';

    context.subscriptions.push(participant);
    
    // You must also contribute the chat participant in your package.json!
}

module.exports = {
    registerChatParticipant,
};
