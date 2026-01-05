'use strict';

const vscode = require('vscode');
const { Logger } = require('../core/logger');
const { DashboardPanel } = require('./DashboardPanel');
const path = require('path');

// 💡 Global Cache for raw data
let globalRawDashboardData = { results: null, issues: [], decTypes: null };
let lastActiveFileUri = null;

class DashboardController {

    static handleUpdate(data) {
        if (!data || !data.issues) return;

        Logger.info('DASHBOARD', `Received update. Issues: ${data.issues.length}`);

        globalRawDashboardData = {
            results: data.results,
            issues: data.issues,
            decTypes: data.decTypes
        };

        DashboardController.updateForActiveEditor();
    }

    static updateForActiveEditor() {
        const panel = DashboardPanel.currentPanel;
        if (!panel) return;

        const targetFileUri = lastActiveFileUri;
        let filteredIssues = [];
        let targetFileName = 'No File Selected';

        if (targetFileUri && globalRawDashboardData.issues) {
            const normalizedTarget = vscode.Uri.parse(targetFileUri).toString();

            filteredIssues = globalRawDashboardData.issues.filter(issue =>
                issue.uri === normalizedTarget // Assuming simple string match, normalization done on input
            );

            try {
                targetFileName = path.basename(vscode.Uri.parse(targetFileUri).fsPath);
            } catch (e) {
                targetFileName = 'Unknown File';
            }
        }

        panel.show({
            results: globalRawDashboardData.results,
            issues: filteredIssues,
            decTypes: globalRawDashboardData.decTypes,
            activeFileName: targetFileName
        });
    }

    static onActiveEditorChanged(editor) {
        if (editor) {
            // 🛑 IGNORE Output Channels & Log Windows
            if (editor.document.uri.scheme === 'output' || editor.document.uri.scheme === 'debug') {
                return;
            }

            Logger.info('DASHBOARD', `Active editor changed: ${editor.document.fileName}`);
            lastActiveFileUri = editor.document.uri.toString();
            DashboardController.updateForActiveEditor();
        }
    }

    static initializeState(editor) {
        if (editor) {
            lastActiveFileUri = editor.document.uri.toString();
        }
    }
}

module.exports = { DashboardController };
