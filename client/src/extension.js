/* --------------------------------------------------------------------------------------------
 * This is the VS Code extension's main entry point (client-side, JavaScript version).
 * It starts the language server and communicates with it.
 * ------------------------------------------------------------------------------------------ */
'use strict';

const path = require('path');
const { workspace, window } = require('vscode');

const {
    LanguageClient,
    LanguageClientOptions,
    ServerOptions,
    TransportKind
} = require('vscode-languageclient/node');

let client;
const CLIENT_LOG_PREFIX = '[LSP Client]';

/**
 * This function is called when the extension is activated.
 * @param {import('vscode').ExtensionContext} context
 */
async function activate(context) {
    console.log(`${CLIENT_LOG_PREFIX} ================================================`);
    console.log(`${CLIENT_LOG_PREFIX} Activating Satya A11y extension...`);

    // --- 1. Define Server Path ---
    const serverModule = context.asAbsolutePath(
        path.join('server', 'src', 'server.js')
    );
    console.log(`${CLIENT_LOG_PREFIX} Resolved server module path: ${serverModule}`);

    // --- 2. Define Server Options ---
    // NOTE: --no-warnings / --no-deprecation often helps older libraries used by JSDOM/Axe-Core run in modern Node.
    const runOptions = { execArgv: ['--no-warnings', '--no-deprecation'] };
    
    // --inspect=6009: runs the server in Node's Inspector mode so VS Code can attach to the server for debugging
    const debugOptions = { execArgv: ['--nolazy', '--inspect=6009', '--no-warnings', '--no-deprecation'] }; 

    // If the extension is launched in debug mode then the debug server options are used
    // Otherwise the run options are used
    const serverOptions = {
        // Apply run options to the production launch
        run: { module: serverModule, transport: TransportKind.ipc, options: runOptions }, 
        // Apply debug options to the debug launch
        debug: {
            module: serverModule,
            transport: TransportKind.ipc,
            options: debugOptions
        }
    };
    console.log(`${CLIENT_LOG_PREFIX} Created ServerOptions:`, JSON.stringify(serverOptions, null, 2));


    // --- 3. Define Client Options ---
    // Options to control the language client
    const clientOptions = {
        // Register the server for these document types
        documentSelector: [
            { scheme: 'file', language: 'html' },
            { scheme: 'file', language: 'javascript' },
            { scheme: 'file', language: 'javascriptreact' },
            { scheme: 'file', language: 'typescriptreact' },
            { scheme: 'file', language: 'vue' },
            { scheme: 'file', language: 'svelte' },
        ],
        // Synchronize the setting section 'satyaA11yLinter' with the server
        synchronize: {
            fileEvents: workspace.createFileSystemWatcher('**/.clientrc')
        }
    };
    console.log(`${CLIENT_LOG_PREFIX} Created ClientOptions:`, JSON.stringify(clientOptions, null, 2));


    // --- 4. Create and Start the Client ---
    console.log(`${CLIENT_LOG_PREFIX} Instantiating new LanguageClient...`);
    client = new LanguageClient(
        'satyaA11yLinter',      // ID of the client
        'Satya A11y Linter',   // Name of the client (for UI)
        serverOptions,
        clientOptions
    );
    console.log(`${CLIENT_LOG_PREFIX} LanguageClient instance created.`);

    console.log(`${CLIENT_LOG_PREFIX} Attempting to start the client and connect to the server...`);
    try {
        await client.start();
        console.log(`${CLIENT_LOG_PREFIX} SUCCESS: Client started and connection to server established.`);
        window.showInformationMessage('Satya A11y Linter is now active.');
    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} FAILED to start the language client:`, error);
        window.showErrorMessage('Satya A11y Linter failed to start. Please check the logs.');
    }
    console.log(`${CLIENT_LOG_PREFIX} ================================================`);
}

/**
 * This function is called when the extension is deactivated.
 */
async function deactivate() {
    console.log(`${CLIENT_LOG_PREFIX} Deactivating extension...`);
    if (!client) {
        console.log(`${CLIENT_LOG_PREFIX} No active client to stop.`);
        return undefined;
    }
    try {
        console.log(`${CLIENT_LOG_PREFIX} Attempting to stop the client...`);
        await client.stop();
        console.log(`${CLIENT_LOG_PREFIX} Client stopped successfully.`);
    } catch (error) {
        console.error(`${CLIENT_LOG_PREFIX} Error stopping the client:`, error);
    }
}

module.exports = {
    activate,
    deactivate
};
