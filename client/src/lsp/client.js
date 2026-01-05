'use strict';

const path = require('path');
const vscode = require('vscode');
const { LanguageClient, TransportKind } = require('vscode-languageclient/node');
const { Logger } = require('../core/logger');
const { DashboardController } = require('../ui/dashboardController');

const DASHBOARD_UPDATE_NOTIFICATION = 'satyaA11yLinter/updateDashboard';

class LSPClient {
    constructor(context) {
        this.context = context;
        this.client = null;
    }

    async start() {
        Logger.info('LSP', 'Initializing client...');

        vscode.window.showInformationMessage('Satya A11y Linter client is initializing...');

        // 1. Server Options
        const serverModule = this.context.asAbsolutePath(path.join('server', 'out', 'server.js'));
        const runOptions = { execArgv: ['--no-warnings', '--no-deprecation'] };
        const debugOptions = { execArgv: ['--nolazy', '--inspect=6009', '--no-warnings', '--no-deprecation'] };

        const serverOptions = {
            run: { module: serverModule, transport: TransportKind.ipc, options: runOptions },
            debug: { module: serverModule, transport: TransportKind.ipc, options: debugOptions }
        };

        // 2. Client Options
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

        // 3. Create Instance
        this.client = new LanguageClient(
            'satyaA11yLinter',
            'Satya A11y Linter',
            serverOptions,
            clientOptions
        );

        // 4. Start
        try {
            await this.client.start();
            Logger.info('LSP', 'Client started successfully.');
            vscode.window.showInformationMessage('Satya A11y Linter is now active.');

            this._registerNotifications();
        } catch (error) {
            Logger.error('LSP', 'Failed to start client', error);
            vscode.window.showErrorMessage('Satya A11y Linter failed to start. Check logs.');
            throw error;
        }
    }

    async stop() {
        if (!this.client) return;

        try {
            await this.client.stop();
            this.client = null;
            Logger.info('LSP', 'Client stopped.');
        } catch (error) {
            Logger.error('LSP', 'Failed to stop client', error);
        }
    }

    _registerNotifications() {
        this.client.onNotification(DASHBOARD_UPDATE_NOTIFICATION, (data) => {
            DashboardController.handleUpdate(data);
        });
    }
}

module.exports = { LSPClient };
