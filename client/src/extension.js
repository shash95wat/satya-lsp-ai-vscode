

'use strict';

const path = require('path');
const vscode = require('vscode');

// --- Language Client Setup ---
const LanguageClientNode = require('vscode-languageclient/node');
const { LanguageClient, TransportKind } = LanguageClientNode;

// --- Custom Imports ---
const { showInlineWidget } = require('./widgetManager');
const { DashboardPanel } = require('./DashboardPanel'); // Assumes createInstance and show() exist

// --- Constants ---
const APPLY_AI_FIX_COMMAND = 'satyaA11yLinter.previewAndApplyFix';
const OPEN_DASHBOARD_COMMAND = 'satyaA11yLinter.openDashboard'; 
const DASHBOARD_UPDATE_NOTIFICATION = 'satyaA11yLinter/updateDashboard';
const CLIENT_LOG_PREFIX = '[LSPClient]';

let client;

/**
 * Activates the VS Code extension client.
 * @param {import('vscode').ExtensionContext} context
 */
async function activate(context) {
    console.log(`${CLIENT_LOG_PREFIX} 🚀 Activating Satya A11y Linter client...`);
    vscode.window.showInformationMessage('Satya A11y Linter client is initializing...');

    try {
        // --- 1. Prepare LSP Server Paths ---
        const serverModule = context.asAbsolutePath(path.join('server', 'out', 'server.js'));
        console.log(`${CLIENT_LOG_PREFIX} Server module path: ${serverModule}`);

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

        console.log(`${CLIENT_LOG_PREFIX} Creating new LanguageClient instance...`);

        client = new LanguageClient(
            'satyaA11yLinter',
            'Satya A11y Linter',
            serverOptions,
            clientOptions
        );

        console.log(`${CLIENT_LOG_PREFIX} Starting language client...`);
        await client.start();

        console.log(`${CLIENT_LOG_PREFIX} ✅ LSP client started successfully.`);
        vscode.window.showInformationMessage('Satya A11y Linter is now active.');

        // --- 3. Handle Dashboard Notifications ---
        console.log(`${CLIENT_LOG_PREFIX} Setting up dashboard update listener...`);
        let lastIssueCount = 0;

        client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
            try {
                console.log(`${CLIENT_LOG_PREFIX} 📬 Received dashboard update notification.`);
                console.log(`${CLIENT_LOG_PREFIX} Data received:`, JSON.stringify(data, null, 2));

                if (!data || !data.issues) {
                    console.warn(`${CLIENT_LOG_PREFIX} ⚠️ Invalid dashboard data received.`);
                    return;
                }

                const issuesCount = data.issues.length;
                console.log(`${CLIENT_LOG_PREFIX} Issue count: ${issuesCount} (previously ${lastIssueCount})`);

                if (issuesCount !== lastIssueCount) {
                    lastIssueCount = issuesCount;
                    vscode.window.showInformationMessage(
                        `Found ${issuesCount} accessibility issue(s). View details in the dashboard.`,
                        'Show Dashboard'
                    ).then(selection => {
                        if (selection === 'Show Dashboard') {
                            console.log(`${CLIENT_LOG_PREFIX} User chose to open the dashboard.`);
                            const instance = DashboardPanel.createInstance(context.extensionUri);
                            instance.setData(data.results, data.issues, null);
                            instance.show();
                        } else {
                            console.log(`${CLIENT_LOG_PREFIX} User dismissed dashboard notification.`);
                        }
                    });
                }
            } catch (err) {
                console.error(`${CLIENT_LOG_PREFIX} ❌ Error processing dashboard update:`, err);
            }
        });

        // --- 4. Register Inline Widget Command ---
        console.log(`${CLIENT_LOG_PREFIX} Registering inline widget command...`);
        const applyFixCommand = vscode.commands.registerCommand(
            APPLY_AI_FIX_COMMAND,
            (originalUri, range, initialFixedText, originalCode, diagnosticMessage) => {
                console.log(`${CLIENT_LOG_PREFIX} 🧩 previewAndApplyFix triggered`);
                console.log(`${CLIENT_LOG_PREFIX} Args:`, {
                    originalUri,
                    range,
                    initialFixedText,
                    originalCodeLength: originalCode?.length,
                    diagnosticMessage
                });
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

        // --- 5. Register Dashboard Command ---
        console.log(`${CLIENT_LOG_PREFIX} Registering dashboard command...`);
        const dashboardCommand = vscode.commands.registerCommand(
            OPEN_DASHBOARD_COMMAND,
            () => {
                console.log(`${CLIENT_LOG_PREFIX} 🧭 openDashboard command executed.`);
                const instance = DashboardPanel.createInstance(context.extensionUri);
                instance.show();
            }
        );
        context.subscriptions.push(dashboardCommand);

        console.log(`${CLIENT_LOG_PREFIX} ✅ Commands registered successfully.`);
        console.log(`${CLIENT_LOG_PREFIX} 🟢 Satya A11y Linter client initialization complete.`);

    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} ❌ Failed to activate client: ${error.message}`, error);
        vscode.window.showErrorMessage('Satya A11y Linter failed to start. Check logs for details.');
    }
}

/**
 * Called when the extension is deactivated.
 */
async function deactivate() {
    console.log(`${CLIENT_LOG_PREFIX} 🔻 Deactivating Satya A11y Linter...`);
    if (!client) {
        console.warn(`${CLIENT_LOG_PREFIX} No client to stop.`);
        return;
    }

    try {
        await client.stop();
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
