'use strict';

const path = require('path');
const vscode = require('vscode');

// --- Language Client Setup ---
const LanguageClientNode = require('vscode-languageclient/node');
const { 
    LanguageClient,
    ServerOptions,
    TransportKind
} = LanguageClientNode;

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
    // --- 1. Boot the LSP Server ---
    const serverModule = context.asAbsolutePath(path.join('server', 'src', 'server.js'));
    const runOptions = { execArgv: ['--no-warnings', '--no-deprecation'] };
    const debugOptions = { execArgv: ['--nolazy', '--inspect=6009', '--no-warnings', '--no-deprecation'] };

    const serverOptions = {
        run: { module: serverModule, transport: TransportKind.ipc, options: runOptions },
        debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
    };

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
            // Ensures model settings are sent to the server
            configurationSection: ['satyaA11y', 'satya-lsp-ai-v2'],
            fileEvents: vscode.workspace.createFileSystemWatcher('**/.clientrc')
        }
    };

    client = new LanguageClient(
        'satyaA11yLinter',
        'Satya A11y Linter',
        serverOptions,
        clientOptions
    );

    try {
        await client.start();
        vscode.window.showInformationMessage('Satya A11y Linter is now active.');

        // --- 2. 🚨 CRITICAL FIX: Handle Dashboard Data Without Auto-Showing ---
         let lastIssueCount = 0;

                client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
            const issuesCount = data.issues.length;
            if (issuesCount !== lastIssueCount) {
                lastIssueCount = issuesCount;
                vscode.window.showInformationMessage(
                    `Found ${issuesCount} accessibility issue(s). View details in the dashboard.`,
                    'Show Dashboard'
                ).then(selection => {
                    if (selection === 'Show Dashboard') {
                        const instance = DashboardPanel.createInstance(context.extensionUri);
                        instance.setData(data.results, data.issues, null);
                        instance.show();
                    }
                });
            }
        });
        // client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
        //     console.log("Client: Received dashboard update notification from server.");
            
        //     const issuesCount = data.issues.length;

        //     // 1. Get the instance (creating it if closed, but DO NOT reveal here)
        //     const wasPanelOpen = !!DashboardPanel.currentPanel;
        //     const dashboardInstance = DashboardPanel.currentPanel || DashboardPanel.createInstance(context.extensionUri); 
            
        //     // 2. Cache the data
        //     dashboardInstance.setData(data.results, data.issues, null);
            
        //     // 3. Show notification only if the panel was NOT already open AND there are issues
        //     if (!wasPanelOpen && issuesCount > 0) {
        //         vscode.window.showInformationMessage(
        //             `Found ${issuesCount} accessibility issue(s). View details in the dashboard.`,
        //             'Show Dashboard'
        //         ).then(selection => {
        //             if (selection === 'Show Dashboard') {
        //                 // User-initiated show
        //                 dashboardInstance.show(); 
        //             }
        //         });
        //     }
        // });

    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} Failed to start client: ${error.message}`, error);
        vscode.window.showErrorMessage('Satya A11y Linter failed to start. Please check logs.');
    }

    // --- 3. Register Inline Widget Command (Existing) ---
    context.subscriptions.push(
        vscode.commands.registerCommand(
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
        )
    );
    
    // --- 4. Register Dashboard Command (User-Initiated Show) ---
    const dashboardCommand = vscode.commands.registerCommand(
        OPEN_DASHBOARD_COMMAND,
        () => {
            // User explicitly requested the dashboard. Create the instance or get it, then show it.
            const instance = DashboardPanel.createInstance(context.extensionUri);
            instance.show(); // ⬅️ Triggers the panel to reveal itself
        }
    );
    context.subscriptions.push(dashboardCommand);
    
    console.log(`${CLIENT_LOG_PREFIX} Registered previewAndApplyFix and openDashboard commands.`);
    console.log(`${CLIENT_LOG_PREFIX} Client initialized successfully.`);
}

/**
 * Called when the extension is deactivated.
 */
async function deactivate() {
    if (!client) return;
    try {
        await client.stop();
        console.log(`${CLIENT_LOG_PREFIX} Client stopped.`);
    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} Error stopping client:`, error);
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
// const {
//     LanguageClient,
//     ServerOptions,
//     TransportKind
// } = LanguageClientNode;

// // --- Custom Imports ---
// const { showInlineWidget } = require('./widgetManager');
// const { DashboardPanel } = require('./DashboardPanel');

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
//     // --- 1. Boot the LSP Server ---
//     // const serverModule = context.asAbsolutePath(path.join('server', 'src', 'server.js'));
//     // CORRECT PATH: Pointing to the bundled output in the 'out' folder
//     let serverModule = context.asAbsolutePath(path.join('server', 'out', 'server.js'));
//     const runOptions = { execArgv: ['--no-warnings', '--no-deprecation'] };
//     const debugOptions = { execArgv: ['--nolazy', '--inspect=6009', '--no-warnings', '--no-deprecation'] };

//     const serverOptions = {
//         run: { module: serverModule, transport: TransportKind.ipc, options: runOptions },
//         debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
//     };

//     const clientOptions = {
//         documentSelector: [
//             { scheme: 'file', language: 'html' },
//             { scheme: 'file', language: 'javascript' },
//             { scheme: 'file', language: 'javascriptreact' },
//             { scheme: 'file', language: 'typescriptreact' },
//             { scheme: 'file', language: 'vue' },
//             { scheme: 'file', language: 'svelte' },
//         ],
//         synchronize: {
//             configurationSection: ['satyaA11y', 'satya-lsp-ai-v2'],
//             fileEvents: vscode.workspace.createFileSystemWatcher('**/.clientrc')
//         }
//     };

//     client = new LanguageClient(
//         'satyaA11yLinter',
//         'Satya A11y Linter',
//         serverOptions,
//         clientOptions
//     );

//     try {
//         await client.start();
//         vscode.window.showInformationMessage('Satya A11y Linter is now active.');

//         // --- 2. 🚨 CRITICAL CHANGE: Handle Dashboard Data Without Auto-Showing ---
//         let lastIssueCount = 0;

//         client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
//             const issuesCount = data.issues.length;
//             if (issuesCount !== lastIssueCount) {
//                 lastIssueCount = issuesCount;
//                 vscode.window.showInformationMessage(
//                     `Found ${issuesCount} accessibility issue(s). View details in the dashboard.`,
//                     'Show Dashboard'
//                 ).then(selection => {
//                     if (selection === 'Show Dashboard') {
//                         const instance = DashboardPanel.createInstance(context.extensionUri);
//                         instance.setData(data.results, data.issues, null);
//                         instance.show();
//                     }
//                 });
//             }
//         });


//         // client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
//         //     console.log("Client: Received dashboard update notification from server.");

//         //     const issuesCount = data.issues.length;

//         //     // Determine if the panel is currently open
//         //     const wasPanelOpen = !!DashboardPanel.currentPanel;

//         //     // Get the instance (creating it if necessary, but it will NOT reveal here)
//         //     const dashboardInstance = DashboardPanel.currentPanel || DashboardPanel.createInstance(context.extensionUri); 

//         //     // Cache the data
//         //     dashboardInstance.setData(data.results, data.issues, null);

//         //     // Show notification only if the panel was NOT already open/visible AND there are issues
//         //     if (!wasPanelOpen && issuesCount > 0) {
//         //         vscode.window.showInformationMessage(
//         //             `Found ${issuesCount} accessibility issue(s). View details in the dashboard.`,
//         //             'Show Dashboard'
//         //         ).then(selection => {
//         //             if (selection === 'Show Dashboard') {
//         //                 // The instance already exists and has the data. Just show it.
//         //                 dashboardInstance.show(); 
//         //             }
//         //         });
//         //     }
//         // });

//     } catch (error) {
//         console.error(`${CLIENT_LOG_PREFIX} Failed to start client: ${error.message}`, error);
//         vscode.window.showErrorMessage('Satya A11y Linter failed to start. Please check logs.');
//     }

//     // --- 3. Register Inline Widget Command (Existing) ---
//     context.subscriptions.push(
//         vscode.commands.registerCommand(
//             APPLY_AI_FIX_COMMAND,
//             (originalUri, range, initialFixedText, originalCode, diagnosticMessage) => {
//                 showInlineWidget(
//                     context,
//                     originalUri,
//                     range,
//                     initialFixedText,
//                     originalCode,
//                     diagnosticMessage
//                 );
//             }
//         )
//     );

//     // --- 4. Register Dashboard Command (User-Initiated Show) ---
//     const dashboardCommand = vscode.commands.registerCommand(
//         OPEN_DASHBOARD_COMMAND,
//         () => {
//             // User explicitly requested the dashboard. Create it or get the existing instance, then show it.
//             const instance = DashboardPanel.createInstance(context.extensionUri);
//             instance.show();
//         }
//     );
//     context.subscriptions.push(dashboardCommand);

//     console.log(`${CLIENT_LOG_PREFIX} Registered previewAndApplyFix and openDashboard commands.`);
//     console.log(`${CLIENT_LOG_PREFIX} Client initialized successfully.`);
// }

// /**
//  * Called when the extension is deactivated.
//  */
// async function deactivate() {
//     if (!client) return;
//     try {
//         await client.stop();
//         console.log(`${CLIENT_LOG_PREFIX} Client stopped.`);
//     } catch (error) {
//         console.error(`${CLIENT_LOG_PREFIX} Error stopping client:`, error);
//     }
// }

// module.exports = {
//     activate,
//     deactivate,
//     APPLY_AI_FIX_COMMAND,
//     OPEN_DASHBOARD_COMMAND
// };