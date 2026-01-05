'use strict';

const path = require('path');
const vscode = require('vscode');

// --- Language Client Setup ---
const LanguageClientNode = require('vscode-languageclient/node');
const { LanguageClient, TransportKind } = LanguageClientNode;

// --- Custom Imports ---
const { showInlineWidget } = require('./widgetManager');
// Note: DashboardPanel.js now requires data to be passed to its show() method.
const { DashboardPanel } = require('./DashboardPanel');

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
// We now store the FULL raw data from the server, not just the filtered subset.
let globalRawDashboardData = { results: null, issues: [], decTypes: null };
// 💡 NEW: Track the last active file to prevent clearing dashboard when it gains focus
let lastActiveFileUri = null;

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
 * Normalizes a URI string for consistent comparison.
 * Handles potential differences in encoding or drive letter casing.
 * @param {string} uriString 
 * @returns {string}
 */
function normalizeUri(uriString) {
    try {
        return vscode.Uri.parse(uriString).toString();
    } catch (e) {
        return uriString;
    }
}

/**
 * FILTERING LOGIC: Updates the dashboard based on the CURRENTLY active editor.
 * This is called when:
 * 1. New data arrives from the server.
 * 2. The user switches tabs (onDidChangeActiveTextEditor).
 * 3. The user requests a manual refresh.
 */
function updateDashboardForActiveEditor() {
    // 1. Get the current panel instance (if any)
    const panel = DashboardPanel.currentPanel;

    // Efficiency check: If no dashboard is open, we don't need to process data for the view
    if (!panel) {
        return;
    }

    // 2. Determine the active file (use stored last active if current is undefined/dashboard)
    // We already keep lastActiveFileUri up to date via the listener.
    const targetFileUri = lastActiveFileUri;

    let filteredIssues = [];
    let targetFileName = 'No File Selected';

    // 3. Filter the RAW global data for the active file
    if (targetFileUri && globalRawDashboardData.issues) {
        const normalizedTarget = normalizeUri(targetFileUri);

        filteredIssues = globalRawDashboardData.issues.filter(issue =>
            normalizeUri(issue.uri) === normalizedTarget
        );

        // Get generic filename for display
        try {
            targetFileName = path.basename(vscode.Uri.parse(targetFileUri).fsPath);
        } catch (e) {
            targetFileName = 'Unknown File';
        }
    } else {
        filteredIssues = [];
    }

    // 4. Construct the data bundle to push
    const dataBundle = {
        results: globalRawDashboardData.results, // Pass through generic results if needed
        issues: filteredIssues,
        decTypes: globalRawDashboardData.decTypes,
        // NEW: Pass the active filename for display
        activeFileName: targetFileName
    };

    // 5. Push!
    // We use 'show' if we want to ensure it's visible, but if it's just an update, 
    // we can add a dedicated 'update' method or just reuse 'show' (which updates if visible).
    // DashboardPanel.show() handles internal logic to update if already visible.
    panel.show(dataBundle);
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

    // Initialize last active file
    if (vscode.window.activeTextEditor) {
        lastActiveFileUri = vscode.window.activeTextEditor.document.uri.toString();
    }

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

        // --- 3. Handle Dashboard Data & Updates ---
        console.log(`${CLIENT_LOG_PREFIX} Setting up dashboard update listeners...`);
        let lastIssueCount = 0;

        // A. Listen for data from server
        client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
            try {
                if (!data || !data.issues) {
                    return;
                }

                // 🚀 CACHE RAW DATA GLOBALLY
                globalRawDashboardData = {
                    results: data.results,
                    issues: data.issues,
                    decTypes: data.decTypes
                };

                // Trigger update for whatever is currently active
                updateDashboardForActiveEditor();

                // Notification logic (optional: keep it, but maybe based on active file?)
                // For now, let's keep the notification simple or maybe remove it to avoid spam 
                // when switching files if we were triggering scans. 
                // But the server sends this only on scan complete.
                if (lastActiveFileUri) {
                    const normalizedActive = normalizeUri(lastActiveFileUri);
                    const issuesCount = globalRawDashboardData.issues.filter(i => normalizeUri(i.uri) === normalizedActive).length;

                    console.log(`${CLIENT_LOG_PREFIX} Data updated. Issues found for active file: ${issuesCount}`);
                }

            } catch (err) {
                console.error(`${CLIENT_LOG_PREFIX} ❌ Error processing dashboard update:`, err);
            }
        });

        // B. Listen for Active Editor Changes (Side-by-side support)
        context.subscriptions.push(
            vscode.window.onDidChangeActiveTextEditor(editor => {
                if (editor) {
                    // Only update if it's a valid editor (not undefined/output panel)
                    console.log(`${CLIENT_LOG_PREFIX} Active editor changed to ${editor.document.fileName}`);
                    lastActiveFileUri = editor.document.uri.toString();
                    updateDashboardForActiveEditor();
                }
            })
        );

        // --- 4. Register Commands ---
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

    // Register Inline Widget Command
    const applyFixCommand = vscode.commands.registerCommand(
        APPLY_AI_FIX_COMMAND,
        (originalUri, range, initialFixedText, originalCode, diagnosticMessage) => {
            showInlineWidget(
                context,
                originalUri,
                range,
                initialFixedText,
                originalCode,
                diagnosticMessage
            );
        }
    );
    context.subscriptions.push(applyFixCommand);

    // Register Dashboard Command
    const dashboardCommand = vscode.commands.registerCommand(
        OPEN_DASHBOARD_COMMAND,
        () => {
            // Create/Show the dashboard
            const instance = DashboardPanel.createInstance(context.extensionUri);

            // Register the REFRESH listener (from the specific instance)
            // Note: We need to do this carefully not to register duplicates if createInstance returns existing.
            // DashboardPanel.createInstance handles singleton logic, so `instance` is always the same obj if open.

            // We can attach a listener. Best way is to check if we already attached?
            // Or just make sure the event handler is robust. 
            // Better approach: DashboardPanel exposes an event.

            // We'll assume DashboardPanel has (or will have) onDidRequestRefresh
            if (instance.onDidRequestRefresh) {
                const refreshDisposable = instance.onDidRequestRefresh(() => {
                    console.log('User requested refresh from Dashboard.');
                    updateDashboardForActiveEditor();
                });
                // Ensure this disposable is cleaned up when panel closes? 
                // Actually, DashboardPanel manages its own disposables, but this subscription is on the client side.
                // We should add it to context.subscriptions or manage it. 
                // For simplicity, we can let it be alive, or handle it within DashboardPanel class to callback?
                // A better pattern: Pass a callback to instance? 
                // Let's try the event pattern, but to avoid leaks, we'll make sure we don't double-subscribe.
                // *Actually*, simpler: Just call updateDashboardForActiveEditor() directly right now to show it.
            }

            // Trigger initial update
            updateDashboardForActiveEditor();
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
