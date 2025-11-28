'use strict';

const path = require('path');
const vscode = require('vscode');

// --- Language Client Setup ---
const LanguageClientNode = require('vscode-languageclient/node');
const { LanguageClient, TransportKind } = LanguageClientNode;

// --- Custom Imports ---

// Note: DashboardPanel.js now requires data to be passed to its show() method.
const { DashboardPanel } = require('./DashboardPanel');
const { CommentChatManager } = require('./commentChat');

// --- Constants ---
const APPLY_AI_FIX_COMMAND = 'satyaA11yLinter.previewAndApplyFix';
const OPEN_DASHBOARD_COMMAND = 'satyaA11yLinter.openDashboard';
const TOGGLE_EXTENSION_COMMAND = 'satyaA11yLinter.toggleEnabled';
const DASHBOARD_UPDATE_NOTIFICATION = 'satyaA11yLinter/updateDashboard';
const CLIENT_LOG_PREFIX = '[LSPClient]';

// --- Global State ---
let client;
let isExtensionEnabled = true;
let statusBarItemToggle;     // Status bar item for the enable/disable toggle
let statusBarItemDashboard;  // Status bar item for the Dashboard button

// 🚀 CRITICAL FIX: Global cache for dashboard data
let globalDashboardData = { results: null, issues: [], decTypes: null };

// --- Helper Functions ---

/**
 * Checks the configuration setting 'satyaA11y.enabled' and updates the global state.
 */
function checkConfiguration() {
    const config = vscode.workspace.getConfiguration('satyaA11y');
    isExtensionEnabled = config.get('enabled', true);
    return isExtensionEnabled;
}

/**
 * Creates and updates the status bar items based on the current state.
 * @param {import('vscode').ExtensionContext} context
 */
function registerStatusBarItem(context) {
    // 1. Status Bar Item for TOGGLE (Priority 100, always visible)
    if (!statusBarItemToggle) {
        statusBarItemToggle = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
        statusBarItemToggle.command = TOGGLE_EXTENSION_COMMAND;
        context.subscriptions.push(statusBarItemToggle);
    }

    statusBarItemToggle.tooltip = isExtensionEnabled
        ? 'Click to Disable Satya A11y Linter'
        : 'Click to Enable Satya A11y Linter (Reload required)';
    statusBarItemToggle.text = isExtensionEnabled
        ? '$(check) A11y Linter'
        : '$(circle-slash) A11y Linter';
    statusBarItemToggle.show();

    // 2. Status Bar Item for DASHBOARD (Priority 99, visible only when enabled)
    if (!statusBarItemDashboard) {
        statusBarItemDashboard = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
        statusBarItemDashboard.command = OPEN_DASHBOARD_COMMAND;
        statusBarItemDashboard.text = '$(dashboard) Dashboard';
        statusBarItemDashboard.tooltip = 'Open Satya A11y Linter Dashboard';
        context.subscriptions.push(statusBarItemDashboard);
    }

    if (isExtensionEnabled) {
        statusBarItemDashboard.show();
    } else {
        statusBarItemDashboard.hide();
    }
}

/**
 * Toggles the extension's enabled state in configuration and prompts action.
 * @param {import('vscode').ExtensionContext} context
 */
async function toggleExtension(context) {
    const config = vscode.workspace.getConfiguration('satyaA11y');
    const currentState = config.get('enabled', true);
    const newState = !currentState;

    // 1. Update the configuration setting
    await config.update('enabled', newState, vscode.ConfigurationTarget.Global);

    // 2. Stop/Start client and notify user
    if (newState) {
        vscode.window.showInformationMessage('Satya A11y Linter **Enabled**. Please reload the window for full effect.', 'Reload Window')
            .then(selection => {
                if (selection === 'Reload Window') {
                    vscode.commands.executeCommand('workbench.action.reloadWindow');
                }
            });
    } else {
        vscode.window.showInformationMessage('Satya A11y Linter **Disabled**.');
        // Stop the client immediately if it's running
        if (client) {
            await deactivate();
        }
    }

    // 3. Update global state and status bar appearance immediately
    isExtensionEnabled = newState;
    registerStatusBarItem(context);
}


/**
 * Activates the VS Code extension client.
 * @param {import('vscode').ExtensionContext} context
 */
async function activate(context) {
    console.log(`${CLIENT_LOG_PREFIX} 🚀 Activating Satya A11y Linter client...`);

    // --- 0. Initial Setup & State Check ---
    checkConfiguration();
    registerStatusBarItem(context);

    if (!isExtensionEnabled) {
        vscode.window.showInformationMessage('Satya A11y Linter is currently disabled. Click the status bar item to enable it.');
        console.log(`${CLIENT_LOG_PREFIX} Extension is disabled. Aborting LSP client start.`);
        registerCommands(context);
        return;
    }

    vscode.window.showInformationMessage('Satya A11y Linter client is initializing...');

    try {
        // --- 1. Prepare LSP Server Paths ---
        const serverModule = context.asAbsolutePath(path.join('server', 'out', 'server.js'));
        const runOptions = { execArgv: ['--no-warnings', '--no-deprecation'] };
        const debugOptions = { execArgv: ['--nolazy', '--inspect=6009', '--no-warnings', '--no-deprecation'] };

        const serverOptions = {
            run: { module: serverModule, transport: TransportKind.ipc, options: runOptions },
            debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
        };

        // --- 2. Define Client Options ---
        const clientOptions = {
            documentSelector: [
                { scheme: 'file', language: 'html' },
                { scheme: 'file', language: 'javascript' },
                { scheme: 'file', language: 'javascriptreact' },
                { scheme: 'file', language: 'typescriptreact' },
                { scheme: 'file', language: 'vue' },
                { scheme: 'file', language: 'svelte' },
            ],
            synchronize: {
                configurationSection: ['satyaA11y', 'satya-lsp-ai-v2'],
                fileEvents: vscode.workspace.createFileSystemWatcher('**/.clientrc')
            },
            outputChannel: vscode.window.createOutputChannel('Satya A11y Linter')
        };

        client = new LanguageClient(
            'satyaA11yLinter',
            'Satya A11y Linter',
            serverOptions,
            clientOptions
        );

        await client.start();

        console.log(`${CLIENT_LOG_PREFIX} ✅ LSP client started successfully.`);
        vscode.window.showInformationMessage('Satya A11y Linter is now active.');

        // --- 3. Handle Dashboard Notifications and FILTER data for current file ---
        console.log(`${CLIENT_LOG_PREFIX} Setting up dashboard update listener...`);
        let lastIssueCount = 0;

        client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
            try {
                if (!data || !data.issues) {
                    return;
                }

                // Get the URI of the current active text editor
                const activeEditor = vscode.window.activeTextEditor;
                const activeFileUri = activeEditor ? activeEditor.document.uri.toString() : null;

                let issuesForActiveFile = [];

                if (activeFileUri) {
                    // Filter issues to include only those for the active file URI
                    issuesForActiveFile = data.issues.filter(issue =>
                        issue.uri === activeFileUri
                    );
                } else {
                    // If no file is active, cache empty issues
                    issuesForActiveFile = [];
                }

                // 🚀 CRITICAL FIX: CACHE the filtered data globally. 
                // DO NOT interact with DashboardPanel.createInstance() or setData() here.
                globalDashboardData = {
                    results: data.results,
                    issues: issuesForActiveFile,
                    decTypes: data.decTypes
                };

                const issuesCount = issuesForActiveFile.length;

                // Update issue count and show notification
                if (issuesCount !== lastIssueCount) {
                    lastIssueCount = issuesCount;
                    vscode.window.showInformationMessage(
                        `Found ${issuesCount} accessibility issue(s) in the current file. View details in the dashboard.`
                    );
                }
            } catch (err) {
                console.error(`${CLIENT_LOG_PREFIX} ❌ Error processing dashboard update:`, err);
            }
        });

        // --- 4. Register Commands (Including Toggle Command) ---

        // Initialize Comment Chat Manager
        const commentChatManager = new CommentChatManager(context);

        // Register Reply Command (since CommentController doesn't have onDidReply)
        context.subscriptions.push(vscode.commands.registerCommand('satya.replyToThread', async (thread) => {
            const replyText = await vscode.window.showInputBox({
                placeHolder: 'Ask Satya to refine the fix...',
                prompt: 'Enter your reply'
            });

            if (replyText) {
                commentChatManager.handleUserReply(thread, replyText);
            }
        }));

        // Register Commands for Comment Actions
        context.subscriptions.push(vscode.commands.registerCommand('satya.applyFix', (comment) => {
            commentChatManager.applyFix(comment);
        }));

        context.subscriptions.push(vscode.commands.registerCommand('satya.regenerateFix', (comment) => {
            // Regenerate uses the thread's original context but triggers a new AI call
            const thread = comment.parent;
            const data = commentChatManager.threadData.get(thread);
            if (data) {
                // We treat regeneration as a re-run of the last prompt or original diagnostic
                commentChatManager.generateAIResponse(thread, data.originalCode, data.diagnosticMessage, false);
            }
        }));

        context.subscriptions.push(vscode.commands.registerCommand('satya.discardFix', (comment) => {
            const thread = comment.parent || comment.thread; // Handle both if passed differently
            if (thread) {
                commentChatManager.discardThread(thread);
            }
        }));

        // Register Internal Commands (for Markdown Links)
        context.subscriptions.push(vscode.commands.registerCommand('satya.applyFixInternal', (requestId) => {
            commentChatManager.handleApplyInternal(requestId);
        }));

        context.subscriptions.push(vscode.commands.registerCommand('satya.discardFixInternal', (requestId) => {
            commentChatManager.handleDiscardInternal(requestId);
        }));

        registerCommands(context, commentChatManager);


    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} ❌ Failed to activate client: ${error.message}`, error);
        vscode.window.showErrorMessage('Satya A11y Linter failed to start. Check logs for details.');
    }
}

/**
 * Registers all VS Code commands.
 * @param {import('vscode').ExtensionContext} context
 * @param {CommentChatManager} commentChatManager
 */
function registerCommands(context, commentChatManager) {
    // Register Toggle Command
    const toggleCommand = vscode.commands.registerCommand(
        TOGGLE_EXTENSION_COMMAND,
        () => toggleExtension(context)
    );
    context.subscriptions.push(toggleCommand);

    // Register Inline Widget Command (Existing)
    const applyFixCommand = vscode.commands.registerCommand(
        APPLY_AI_FIX_COMMAND,
        (originalUri, range, initialFixedText, originalCode, diagnosticMessage) => {
            // 🚀 NEW: Trigger Comment-based Inline Chat

            const editor = vscode.window.activeTextEditor;
            if (editor) {
                // Ensure the editor is focused on the range
                const selection = new vscode.Selection(range.start.line, range.start.character, range.end.line, range.end.character);
                editor.selection = selection;
                editor.revealRange(selection);

                // Start the comment thread
                commentChatManager.startInlineChat(editor, selection, diagnosticMessage, originalCode);
            }
        }
    );
    context.subscriptions.push(applyFixCommand);

    // Register Dashboard Command (Existing)
    const dashboardCommand = vscode.commands.registerCommand(
        OPEN_DASHBOARD_COMMAND,
        () => {
            // This is executed when the user clicks the Status Bar button
            const instance = DashboardPanel.createInstance(context.extensionUri);
            // CRITICAL FIX: Pass the cached data to the instance's show method.
            instance.show(globalDashboardData);
        }
    );
    context.subscriptions.push(dashboardCommand);
}


/**
 * Called when the extension is deactivated.
 */
async function deactivate() {
    console.log(`${CLIENT_LOG_PREFIX} 🔻 Deactivating Satya A11y Linter...`);

    // Hide dashboard item on deactivation
    if (statusBarItemDashboard) {
        statusBarItemDashboard.hide();
    }

    if (!client) {
        console.warn(`${CLIENT_LOG_PREFIX} No client to stop.`);
        return;
    }

    try {
        await client.stop();
        client = null;
        console.log(`${CLIENT_LOG_PREFIX} ✅ Client stopped cleanly.`);
    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} ❌ Error while stopping client:`, error);
    }
}

module.exports = {
    activate,
    deactivate,
    APPLY_AI_FIX_COMMAND,
    OPEN_DASHBOARD_COMMAND
};

