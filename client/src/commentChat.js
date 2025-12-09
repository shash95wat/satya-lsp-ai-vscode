// @ts-check
const vscode = require('vscode');

/**
 * Manages the "Inline Chat" experience using VS Code's Comment API.
 */
class CommentChatManager {
    /**
     * @param {vscode.ExtensionContext} context
     */
    constructor(context) {
        this.context = context;
        // Create a comment controller
        this.controller = vscode.comments.createCommentController('satyaA11yChat', 'Satya AI Chat');

        // Register it in subscriptions
        context.subscriptions.push(this.controller);

        // Map to store data associated with threads (like original code, diagnostic, etc.)
        /** @type {Map<vscode.CommentThread, { originalCode: string, diagnosticMessage: string }>} */
        this.threadData = new Map();

        // Map to store data for internal commands (requestId -> { thread, code })
        /** @type {Map<string, { thread: vscode.CommentThread, code: string }>} */
        this.requestMap = new Map();
    }

    /**
     * Starts the inline chat by creating a comment thread at the given range.
     * @param {vscode.TextEditor} editor
     * @param {vscode.Range} range
     * @param {string} diagnosticMessage
     * @param {string} [initialCodeContext]
     */
    async startInlineChat(editor, range, diagnosticMessage, initialCodeContext) {
        const uri = editor.document.uri;

        // Create the thread
        const thread = this.controller.createCommentThread(uri, range, []);
        thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
        thread.canReply = false; // We use a custom Reply command instead
        thread.label = "Satya AI Fix";

        // Store context data for this thread
        const codeContext = initialCodeContext || editor.document.getText(range);
        this.threadData.set(thread, { originalCode: codeContext, diagnosticMessage });

        // Generate initial AI response
        await this.generateAIResponse(thread, codeContext, diagnosticMessage, true);
    }

    /**
     * Generates a response from the AI (via server command) and adds it to the thread.
     * @param {vscode.CommentThread} thread
     * @param {string} codeContext
     * @param {string} prompt
     * @param {boolean} isInitial
     */
    async generateAIResponse(thread, codeContext, prompt, isInitial = false) {
        // Show progress indicator (we can't easily show a spinner in comments, so we use a placeholder comment)
        const placeholderComment = new SatyaComment(
            "🤖 Satya is thinking...",
            vscode.CommentMode.Preview,
            { name: 'Satya', iconPath: vscode.Uri.joinPath(this.context.extensionUri, 'images', 'icon.png') },
            thread
        );
        thread.comments = [...thread.comments, placeholderComment];

        try {
            // Call the server-side command
            /** @type {string} */
            const llmResponse = await vscode.commands.executeCommand('satyaA11yLinter.runOllamaFix', {
                codeContext: codeContext,
                diagnosticMessage: prompt
            });

            // Remove placeholder
            const currentComments = thread.comments.slice(0, -1);

            if (llmResponse && !llmResponse.startsWith('Error:')) {
                const markdown = new vscode.MarkdownString();
                if (isInitial) {
                    markdown.appendMarkdown(`**Suggestion for:** _${prompt}_\n\n`);
                }
                markdown.appendCodeblock(llmResponse, 'javascript'); // Defaulting to JS, ideally detect language

                // --- Generate Request ID and Links ---
                const requestId = Math.random().toString(36).substring(7);
                this.requestMap.set(requestId, { thread, code: llmResponse });

                const applyCommandUri = vscode.Uri.parse(`command:satya.applyFixInternal?${encodeURIComponent(JSON.stringify(requestId))}`);
                const discardCommandUri = vscode.Uri.parse(`command:satya.discardFixInternal?${encodeURIComponent(JSON.stringify(requestId))}`);

                markdown.appendMarkdown(`\n\n[$(check) Apply](${applyCommandUri}) &nbsp;&nbsp; [$(close) Discard](${discardCommandUri})`);
                markdown.isTrusted = true; // Enable command links
                // -------------------------------------

                const newComment = new SatyaComment(
                    markdown,
                    vscode.CommentMode.Preview,
                    { name: 'Satya', iconPath: vscode.Uri.joinPath(this.context.extensionUri, 'images', 'icon.png') },
                    thread
                );

                // Add context value to enable buttons (Apply, Discard)
                newComment.contextValue = 'satyaAiComment';

                thread.comments = [...currentComments, newComment];
            } else {
                const errorComment = new SatyaComment(
                    `⚠️ **Error:** ${llmResponse || 'No response from AI.'}`,
                    vscode.CommentMode.Preview,
                    { name: 'Satya', iconPath: vscode.Uri.joinPath(this.context.extensionUri, 'images', 'icon.png') },
                    thread
                );
                thread.comments = [...currentComments, errorComment];
            }

        } catch (error) {
            // Remove placeholder
            const currentComments = thread.comments.slice(0, -1);
            const errorMessage = error instanceof Error ? error.message : String(error);
            const errorComment = new SatyaComment(
                `⚠️ **Error:** ${errorMessage}`,
                vscode.CommentMode.Preview,
                { name: 'Satya', iconPath: vscode.Uri.joinPath(this.context.extensionUri, 'images', 'icon.png') },
                thread
            );
            thread.comments = [...currentComments, errorComment];
        }
    }

    /**
     * Handles a user reply to the thread (triggered via Input Box).
     * @param {vscode.CommentThread} thread
     * @param {string} text
     */
    async handleUserReply(thread, text) {
        const data = this.threadData.get(thread);

        if (!data) return;

        // Add user's comment to the thread immediately
        const userComment = new SatyaComment(
            text,
            vscode.CommentMode.Preview,
            { name: 'You' },
            thread
        );
        thread.comments = [...thread.comments, userComment];

        // Generate AI response based on the new prompt
        // We pass the original code context again, but the prompt is the user's new instruction
        await this.generateAIResponse(thread, data.originalCode, text, false);
    }

    /**
     * Applies the code from a comment to the editor.
     * @param {SatyaComment} comment
     */
    async applyFix(comment) {
        const thread = comment.parent;
        if (!thread) return;

        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.uri.toString() !== thread.uri.toString()) {
            vscode.window.showErrorMessage('Please open the file to apply the fix.');
            return;
        }

        const rangeToReplace = thread.range;
        if (!rangeToReplace) {
            vscode.window.showErrorMessage('Cannot apply fix: Thread range is missing.');
            return;
        }

        // Extract code block from markdown
        const markdown = comment.body instanceof vscode.MarkdownString ? comment.body.value : String(comment.body);
        const codeBlockMatch = markdown.match(/```[\w]*\n([\s\S]*?)\n```/);

        if (codeBlockMatch && codeBlockMatch[1]) {
            const codeToApply = codeBlockMatch[1];

            await editor.edit(editBuilder => {
                editBuilder.replace(rangeToReplace, codeToApply);
            });

            vscode.window.showInformationMessage('Satya Fix Applied.');
            thread.dispose(); // Close the thread
            this.threadData.delete(thread);
        } else {
            vscode.window.showWarningMessage('Could not find a valid code block in this comment to apply.');
        }
    }

    /**
     * Internal handler for Apply link.
     * @param {string} requestId
     */
    async handleApplyInternal(requestId) {
        const data = this.requestMap.get(requestId);
        if (!data) {
            vscode.window.showErrorMessage('Request expired or not found.');
            return;
        }

        const { thread, code } = data;
        const editor = vscode.window.activeTextEditor;

        if (!editor || editor.document.uri.toString() !== thread.uri.toString()) {
            vscode.window.showErrorMessage('Please open the file to apply the fix.');
            return;
        }

        const range = thread.range;
        if (!range) {
            vscode.window.showErrorMessage('Cannot apply fix: Thread range is missing.');
            return;
        }

        await editor.edit(editBuilder => {
            editBuilder.replace(range, code);
        });

        vscode.window.showInformationMessage('Satya Fix Applied.');
        thread.dispose();
        this.threadData.delete(thread);
        this.requestMap.delete(requestId);
    }

    /**
     * Internal handler for Discard link.
     * @param {string} requestId
     */
    handleDiscardInternal(requestId) {
        const data = this.requestMap.get(requestId);
        if (data && data.thread) {
            data.thread.dispose();
            this.threadData.delete(data.thread);
        }
        this.requestMap.delete(requestId);
    }

    /**
     * Discards the thread.
     * @param {vscode.CommentThread} thread
     */
    discardThread(thread) {
        thread.dispose();
        this.threadData.delete(thread);
    }
}

/**
 * Simple implementation of vscode.Comment
 */
class SatyaComment {
    /**
     * @param {string | vscode.MarkdownString} body
     * @param {vscode.CommentMode} mode
     * @param {vscode.CommentAuthorInformation} author
     * @param {vscode.CommentThread} [parent]
     */
    constructor(body, mode, author, parent) {
        this.body = body;
        this.mode = mode;
        this.author = author;
        this.parent = parent;
        this.timestamp = new Date();
        /** @type {string | undefined} */
        this.contextValue = undefined; // Initialize contextValue
    }
}

module.exports = {
    CommentChatManager
};
