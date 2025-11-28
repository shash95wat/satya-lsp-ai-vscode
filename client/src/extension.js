'use strict';

const path = require('path');
const vscode = require('vscode');

// --- Language Client Setup ---
const LanguageClientNode = require('vscode-languageclient/node');
const { LanguageClient, TransportKind } = LanguageClientNode;

// --- Custom Imports ---
// const { showInlineWidget } = require('./widgetManager'); // REMOVED: Replaced by Inline Chat
// Note: DashboardPanel.js now requires data to be passed to its show() method.
const { DashboardPanel } = require('./DashboardPanel');
const { registerChatParticipant } = require('./chatParticipant');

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
        registerChatParticipant(context);
        registerCommands(context);


    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} ❌ Failed to activate client: ${error.message}`, error);
        vscode.window.showErrorMessage('Satya A11y Linter failed to start. Check logs for details.');
    }
}

/**
 * Registers all VS Code commands.
 * @param {import('vscode').ExtensionContext} context
 */
function registerCommands(context) {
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
            // 🚀 NEW: Trigger Inline Chat instead of custom widget

            // Select the range first
            const editor = vscode.window.activeTextEditor;
            if (editor) {
                const selection = new vscode.Selection(range.start.line, range.start.character, range.end.line, range.end.character);
                editor.selection = selection;

                // Trigger Inline Chat with a preset query
                vscode.commands.executeCommand('inlineChat.start', {
                    initialQuery: `@satya Fix this accessibility issue: ${diagnosticMessage}`
                });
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

// 'use strict';

// const path = require('path');
// const vscode = require('vscode');

// // --- Language Client Setup ---
// const LanguageClientNode = require('vscode-languageclient/node');
// const { LanguageClient, TransportKind } = LanguageClientNode;

// // --- Custom Imports ---
// const { showInlineWidget } = require('./widgetManager');
// const { DashboardPanel } = require('./DashboardPanel'); // Assumes createInstance and show() exist

// // --- Constants ---
// const APPLY_AI_FIX_COMMAND = 'satyaA11yLinter.previewAndApplyFix';
// const OPEN_DASHBOARD_COMMAND = 'satyaA11yLinter.openDashboard';
// const DASHBOARD_UPDATE_NOTIFICATION = 'satyaA11yLinter/updateDashboard';
// const CLIENT_LOG_PREFIX = '[LSPClient]';

// let client;

// /**
//  * Activates the VS Code extension client.
//  * @param {import('vscode').ExtensionContext} context
//  */
// async function activate(context) {
//     console.log(`${CLIENT_LOG_PREFIX} 🚀 Activating Satya A11y Linter client...`);
//     vscode.window.showInformationMessage('Satya A11y Linter client is initializing...');

//     try {
//         // --- 1. Prepare LSP Server Paths ---
//         const serverModule = context.asAbsolutePath(path.join('server', 'out', 'server.js'));
//         console.log(`${CLIENT_LOG_PREFIX} Server module path: ${serverModule}`);

//         const runOptions = { execArgv: ['--no-warnings', '--no-deprecation'] };
//         const debugOptions = { execArgv: ['--nolazy', '--inspect=6009', '--no-warnings', '--no-deprecation'] };

//         const serverOptions = {
//             run: { module: serverModule, transport: TransportKind.ipc, options: runOptions },
//             debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
//         };

//         // --- 2. Define Client Options ---
//         const clientOptions = {
//             documentSelector: [
//                 { scheme: 'file', language: 'html' },
//                 { scheme: 'file', language: 'javascript' },
//                 { scheme: 'file', language: 'javascriptreact' },
//                 { scheme: 'file', language: 'typescriptreact' },
//                 { scheme: 'file', language: 'vue' },
//                 { scheme: 'file', language: 'svelte' },
//             ],
//             synchronize: {
//                 configurationSection: ['satyaA11y', 'satya-lsp-ai-v2'],
//                 fileEvents: vscode.workspace.createFileSystemWatcher('**/.clientrc')
//             },
//             outputChannel: vscode.window.createOutputChannel('Satya A11y Linter')
//         };

//         console.log(`${CLIENT_LOG_PREFIX} Creating new LanguageClient instance...`);

//         client = new LanguageClient(
//             'satyaA11yLinter',
//             'Satya A11y Linter',
//             serverOptions,
//             clientOptions
//         );

//         console.log(`${CLIENT_LOG_PREFIX} Starting language client...`);
//         await client.start();

//         console.log(`${CLIENT_LOG_PREFIX} ✅ LSP client started successfully.`);
//         vscode.window.showInformationMessage('Satya A11y Linter is now active.');

//         // --- 3. Handle Dashboard Notifications ---
//         console.log(`${CLIENT_LOG_PREFIX} Setting up dashboard update listener...`);
//         let lastIssueCount = 0;

//         client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
//             try {
//                 console.log(`${CLIENT_LOG_PREFIX} 📬 Received dashboard update notification.`);
//                 console.log(`${CLIENT_LOG_PREFIX} Data received:`, JSON.stringify(data, null, 2));

//                 if (!data || !data.issues) {
//                     console.warn(`${CLIENT_LOG_PREFIX} ⚠️ Invalid dashboard data received.`);
//                     return;
//                 }

//                 const issuesCount = data.issues.length;
//                 console.log(`${CLIENT_LOG_PREFIX} Issue count: ${issuesCount} (previously ${lastIssueCount})`);

//                 if (issuesCount !== lastIssueCount) {
//                     lastIssueCount = issuesCount;
//                     vscode.window.showInformationMessage(
//                         `Found ${issuesCount} accessibility issue(s). View details in the dashboard.`,
//                         'Show Dashboard'
//                     ).then(selection => {
//                         if (selection === 'Show Dashboard') {
//                             console.log(`${CLIENT_LOG_PREFIX} User chose to open the dashboard.`);
//                             const instance = DashboardPanel.createInstance(context.extensionUri);
//                             instance.setData(data.results, data.issues, null);
//                             instance.show();
//                         } else {
//                             console.log(`${CLIENT_LOG_PREFIX} User dismissed dashboard notification.`);
//                         }
//                     });
//                 }
//             } catch (err) {
//                 console.error(`${CLIENT_LOG_PREFIX} ❌ Error processing dashboard update:`, err);
//             }
//         });

//         // --- 4. Register Inline Widget Command ---
//         console.log(`${CLIENT_LOG_PREFIX} Registering inline widget command...`);
//         const applyFixCommand = vscode.commands.registerCommand(
//             APPLY_AI_FIX_COMMAND,
//             (originalUri, range, initialFixedText, originalCode, diagnosticMessage) => {
//                 console.log(`${CLIENT_LOG_PREFIX} 🧩 previewAndApplyFix triggered`);
//                 console.log(`${CLIENT_LOG_PREFIX} Args:`, {
//                     originalUri,
//                     range,
//                     initialFixedText,
//                     originalCodeLength: originalCode?.length,
//                     diagnosticMessage
//                 });
//                 showInlineWidget(
//                     context,
//                     originalUri,
//                     range,
//                     initialFixedText,
//                     originalCode,
//                     diagnosticMessage
//                 );
//             }
//         );
//         context.subscriptions.push(applyFixCommand);

//         // --- 5. Register Dashboard Command ---
//         console.log(`${CLIENT_LOG_PREFIX} Registering dashboard command...`);
//         const dashboardCommand = vscode.commands.registerCommand(
//             OPEN_DASHBOARD_COMMAND,
//             () => {
//                 console.log(`${CLIENT_LOG_PREFIX} 🧭 openDashboard command executed.`);
//                 const instance = DashboardPanel.createInstance(context.extensionUri);
//                 instance.show();
//             }
//         );
//         context.subscriptions.push(dashboardCommand);

//         console.log(`${CLIENT_LOG_PREFIX} ✅ Commands registered successfully.`);
//         console.log(`${CLIENT_LOG_PREFIX} 🟢 Satya A11y Linter client initialization complete.`);

//     } catch (error) {
//         console.error(`${CLIENT_LOG_PREFIX} ❌ Failed to activate client: ${error.message}`, error);
//         vscode.window.showErrorMessage('Satya A11y Linter failed to start. Check logs for details.');
//     }
// }

// /**
//  * Called when the extension is deactivated.
//  */
// async function deactivate() {
//     console.log(`${CLIENT_LOG_PREFIX} 🔻 Deactivating Satya A11y Linter...`);
//     if (!client) {
//         console.warn(`${CLIENT_LOG_PREFIX} No client to stop.`);
//         return;
//     }

//     try {
//         await client.stop();
//         console.log(`${CLIENT_LOG_PREFIX} ✅ Client stopped cleanly.`);
//     } catch (error) {
//         console.error(`${CLIENT_LOG_PREFIX} ❌ Error while stopping client:`, error);
//     }
// }

// module.exports = {
//     activate,
//     deactivate,
//     APPLY_AI_FIX_COMMAND,
//     OPEN_DASHBOARD_COMMAND
// };
