'use strict';

const vscode = require('vscode');
const { ConfigManager } = require('../core/config');
const { TOGGLE_EXTENSION_COMMAND, OPEN_DASHBOARD_COMMAND } = require('../commands/commandConstants');

class StatusBarManager {
    constructor(context) {
        this.context = context;
        this.toggleItem = null;
        this.dashboardItem = null;
    }

    update() {
        const isEnabled = ConfigManager.getEnabled();

        // 1. Toggle Item
        if (!this.toggleItem) {
            this.toggleItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
            this.toggleItem.command = TOGGLE_EXTENSION_COMMAND;
            this.context.subscriptions.push(this.toggleItem);
        }

        this.toggleItem.text = isEnabled ? '$(check) A11y Linter' : '$(circle-slash) A11y Linter';
        this.toggleItem.tooltip = isEnabled
            ? 'Click to Disable Satya A11y Linter'
            : 'Click to Enable Satya A11y Linter (Reload required)';
        this.toggleItem.show();

        // 2. Dashboard Item
        if (!this.dashboardItem) {
            this.dashboardItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
            this.dashboardItem.command = OPEN_DASHBOARD_COMMAND;
            this.dashboardItem.text = '$(dashboard) Dashboard';
            this.dashboardItem.tooltip = 'Open Satya A11y Linter Dashboard';
            this.context.subscriptions.push(this.dashboardItem);
        }

        if (isEnabled) {
            this.dashboardItem.show();
        } else {
            this.dashboardItem.hide();
        }
    }

    hideAll() {
        if (this.toggleItem) this.toggleItem.hide();
        if (this.dashboardItem) this.dashboardItem.hide();
    }
}

module.exports = { StatusBarManager };
