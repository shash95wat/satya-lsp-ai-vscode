'use strict';

const vscode = require('vscode');
const { ConfigManager } = require('../core/config');
const { showInlineWidget } = require('../ui/widgetManager');
const { DashboardPanel } = require('../ui/DashboardPanel');
const { DashboardController } = require('../ui/dashboardController');

async function handleToggle(context, statusBar, lspClient) {
    const currentState = ConfigManager.getEnabled();
    const newState = !currentState;

    await ConfigManager.setEnabled(newState);

    if (newState) {
        vscode.window.showInformationMessage(
            'Satya A11y Linter **Enabled**. Please reload the window for full effect.',
            'Reload Window'
        ).then(selection => {
            if (selection === 'Reload Window') {
                vscode.commands.executeCommand('workbench.action.reloadWindow');
            }
        });
    } else {
        vscode.window.showInformationMessage('Satya A11y Linter **Disabled**.');
        if (lspClient) {
            await lspClient.stop();
        }
    }

    statusBar.update();
}

function handleApplyFix(context, originalUri, range, initialFixedText, originalCode, diagnosticMessage) {
    showInlineWidget(
        context,
        originalUri,
        range,
        initialFixedText,
        originalCode,
        diagnosticMessage
    );
}

function handleOpenDashboard(context) {
    // Create/Show the dashboard
    // Note: createInstance is static and handles singleton logic
    const instance = DashboardPanel.createInstance(context.extensionUri);

    // Initial update
    DashboardController.updateForActiveEditor();

    // Hook up refresh listener if not already done?
    // In the refactored design, DashboardController manages the data push.
    // DashboardPanel emits events.
    if (instance.onDidRequestRefresh) {
        // We'll trust the DashboardController or separate logic to handle this?
        // Actually, let's just re-trigger update here to be safe.
        // The event listener from panel -> controller wiring should happen in initialization.
        // We'll do that wiring in extension.js or here.
        // Let's wire it once.
        // Ideally, we shouldn't re-wire every time command runs.
        // But createInstance returns the SAME instance.
        // We can just rely on DashboardController.updateForActiveEditor() to push data.
    }
}

module.exports = {
    handleToggle,
    handleApplyFix,
    handleOpenDashboard
};
