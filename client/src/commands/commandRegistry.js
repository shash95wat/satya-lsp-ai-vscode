'use strict';

const vscode = require('vscode');
const {
    TOGGLE_EXTENSION_COMMAND,
    APPLY_AI_FIX_COMMAND,
    OPEN_DASHBOARD_COMMAND
} = require('./commandConstants');
const { handleToggle, handleApplyFix, handleOpenDashboard } = require('./handlers');

/**
 * Registers commands.
 * @param {vscode.ExtensionContext} context
 * @param {object} dependencies - { statusBar, lspClient }
 */
function registerCommands(context, dependencies) {
    const { statusBar, lspClient } = dependencies;

    // Toggle
    context.subscriptions.push(vscode.commands.registerCommand(
        TOGGLE_EXTENSION_COMMAND,
        () => handleToggle(context, statusBar, lspClient)
    ));

    // Apply Fix
    context.subscriptions.push(vscode.commands.registerCommand(
        APPLY_AI_FIX_COMMAND,
        (originalUri, range, initialFixedText, originalCode, diagnosticMessage) =>
            handleApplyFix(context, originalUri, range, initialFixedText, originalCode, diagnosticMessage)
    ));

    // Open Dashboard
    context.subscriptions.push(vscode.commands.registerCommand(
        OPEN_DASHBOARD_COMMAND,
        () => handleOpenDashboard(context)
    ));
}

module.exports = { registerCommands };
