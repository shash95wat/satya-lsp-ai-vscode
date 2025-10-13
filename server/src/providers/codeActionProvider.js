const vscode = require('vscode');
const path = require('path');

// Define a consistent file name for logging
const FILE_NAME = 'codeActionProvider.js';

class A11yCodeActionProvider {
    /**
     * Constructor for the A11yCodeActionProvider.
     * @param {vscode.DiagnosticCollection} diagnosticCollection 
     * @param {vscode.OutputChannel} outputChannel 
     * @param {LLMProvider} llmProvider 
     */
    constructor(diagnosticCollection, outputChannel, llmProvider) {
        console.log(`[${FILE_NAME}] -> constructor(): Initializing A11yCodeActionProvider.`);
        this.diagnosticCollection = diagnosticCollection;
        this.outputChannel = outputChannel;
        this.llmProvider = llmProvider;
    }

    /**
     * Provides code actions for the given document and range.
     * @param {vscode.TextDocument} document 
     * @param {vscode.Range} range 
     * @param {vscode.CodeActionContext} context 
     * @returns {vscode.CodeAction[]} An array of code actions.
     */
    provideCodeActions(document, range, context) {
        const docPath = path.basename(document.fileName);
        console.log(`[${FILE_NAME}] -> provideCodeActions(): Triggered for document: ${docPath}`);

        const codeActions = [];
        // Filter diagnostics to only include those from our extension and within the current range
        const a11yDiagnostics = context.diagnostics.filter(diagnostic => 
            diagnostic.source === 'Satya a11y-checker' && 
            range.intersection(diagnostic.range) // Ensure the diagnostic intersects with the selection/cursor
        );

        console.log(`[${FILE_NAME}] -> provideCodeActions(): Found ${a11yDiagnostics.length} relevant a11y diagnostics.`);

        a11yDiagnostics.forEach(diagnostic => {
            console.log(`[${FILE_NAME}] -> provideCodeActions(): Creating actions for diagnostic: "${diagnostic.message}"`);

            // 1. Create the "AI Fix" action
            const fixAction = new vscode.CodeAction(
                `AI Fix: ${diagnostic.message.substring(0, 50)}...`, 
                vscode.CodeActionKind.QuickFix
            );
            fixAction.command = { 
                command: 'satya.a11y.getAIFix', 
                title: 'Get AI Fix', 
                // CRITICAL CHANGE: Pass the diagnostic.range, not the cursor/selection range
                arguments: [document, diagnostic, diagnostic.range] 
            };
            // Set `isPreferred` to true if this is the only QuickFix offered by the extension
            // fixAction.isPreferred = true; 
            codeActions.push(fixAction);
            console.log(`[${FILE_NAME}] -> provideCodeActions(): Added "AI Fix" action.`);

            // 2. Create the "Explain Issue" action
            const explainAction = new vscode.CodeAction(
                `Explain: ${diagnostic.code}`, 
                vscode.CodeActionKind.QuickFix
            );
            explainAction.command = { 
                command: 'satya.a11y.explainIssue', 
                title: 'Explain Issue', 
                arguments: [document, diagnostic] 
            };
            codeActions.push(explainAction);
            console.log(`[${FILE_NAME}] -> provideCodeActions(): Added "Explain Issue" action.`);
        });

        console.log(`[${FILE_NAME}] -> provideCodeActions(): Returning a total of ${codeActions.length} code actions.`);
        return codeActions;
    }
}

module.exports = A11yCodeActionProvider;
