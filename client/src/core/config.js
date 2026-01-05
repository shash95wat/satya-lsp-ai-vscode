'use strict';

const vscode = require('vscode');

class ConfigManager {
    static getEnabled() {
        const config = vscode.workspace.getConfiguration('satyaA11y');
        return config.get('enabled', true);
    }

    static async setEnabled(value) {
        const config = vscode.workspace.getConfiguration('satyaA11y');
        await config.update('enabled', value, vscode.ConfigurationTarget.Global);
    }
}

module.exports = { ConfigManager };
