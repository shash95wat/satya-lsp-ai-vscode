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

// --- Constants ---
const APPLY_AI_FIX_COMMAND = 'satyaA11yLinter.previewAndApplyFix';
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
    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} Failed to start client: ${error.message}`, error);
        vscode.window.showErrorMessage('Satya A11y Linter failed to start. Please check logs.');
    }

    // --- 2. Register Inline Widget Command ---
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

    console.log(`${CLIENT_LOG_PREFIX} Registered previewAndApplyFix command.`);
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
    APPLY_AI_FIX_COMMAND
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
// // We import the manager responsible for showing and handling the Webview UI
// const { showInlineWidget } = require('./widgetManager');

// // We rely on the codeActionProvider.js (server-side) for the command constant
// // NOTE: Ensure your codeActionProvider exports APPLY_AI_FIX_COMMAND
// const APPLY_AI_FIX_COMMAND = 'satyaA11yLinter.previewAndApplyFix'; 

// let client;
// const CLIENT_LOG_PREFIX = '[LSPClient]';

// /**
//  * The main activation function for the VS Code extension client.
//  * @param {import('vscode').ExtensionContext} context
//  */
// async function activate(context) {
//     // --- 1. LSP BOOTSTRAP ---
//     const serverModule = context.asAbsolutePath(path.join('server', 'src', 'server.js'));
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
//             fileEvents: vscode.workspace.createFileSystemWatcher('**/.clientrc')
//         }
//     };
//     client = new LanguageClient('satyaA11yLinter','Satya A11y Linter',serverOptions,clientOptions);

//     try {
//         await client.start();
//         vscode.window.showInformationMessage('Satya A11y Linter is now active.');
//     } catch (error) {
//         console.error(`${CLIENT_LOG_PREFIX} FAILED to start the language client: ${error.message}`, error);
//         vscode.window.showErrorMessage('Satya A11y Linter failed to start. Please check the logs.');
//     }
    
//     // --- 2. REGISTER INTERACTIVE WIDGET COMMAND (LSP FIX) ---
//     // This command is executed by the LSP server when the user selects the Quick Fix lightbulb.
//     context.subscriptions.push(vscode.commands.registerCommand(APPLY_AI_FIX_COMMAND, 
//         // Note: We use an arrow function wrapper here to correctly pass the context object 
//         // along with the arguments received from the LSP server.
//         (originalUri, range, initialFixedText, originalCode, diagnosticMessage) => 
//             showInlineWidget(
//                 context, // Pass the context object
//                 originalUri, 
//                 range, 
//                 initialFixedText, 
//                 originalCode, 
//                 diagnosticMessage
//             )
//     ));
    
//     // --- Removed: All isolated chat and chat participant logic ---
    
//     console.log(`${CLIENT_LOG_PREFIX} Interactive Webview Widget feature registered.`);
// }

// /**
//  * This function is called when the extension is deactivated.
//  */
// async function deactivate() {
//     if (!client) { return undefined; }
//     try {
//         await client.stop();
//     } catch (error) {
//         console.error(`${CLIENT_LOG_PREFIX} Error stopping the client:`, error);
//     }
// }

// module.exports = {
//     activate,
//     deactivate,
//     APPLY_AI_FIX_COMMAND 
// };