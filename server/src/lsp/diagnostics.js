'use strict';

const { DiagnosticSeverity } = require('vscode-languageserver/node');
const { runFullA11yAudit } = require('../utils/auditUtils');
const { findElementPosition } = require('../utils/positionFinder');
const { Logger } = require('../core/logger');

const DASHBOARD_UPDATE_NOTIFICATION = 'satyaA11yLinter/updateDashboard';

async function validateTextDocument(textDocument, connection) {
    const uri = textDocument.uri;
    const languageId = textDocument.languageId;
    const text = textDocument.getText();
    const diagnostics = [];
    let rawA11yIssues = [];

    try {
        const auditResults = await runFullA11yAudit(text, languageId, uri);

        if (auditResults && auditResults.violations) {

            // 1. Process violations into LSP diagnostics
            for (const violation of auditResults.violations) {
                if (!violation.nodes || violation.nodes.length === 0) continue;

                for (const node of violation.nodes) {
                    const position = findElementPosition(textDocument, text, node, violation, languageId);

                    if (position) {
                        const diagnostic = {
                            severity: mapSeverityToLSP(violation.impact),
                            range: position.range,
                            message: `${violation.help} (rule: ${violation.id})`,
                            source: 'Satya a11y-checker',
                            code: violation.id
                        };
                        diagnostics.push(diagnostic);

                        rawA11yIssues.push({
                            violation: violation,
                            node: node,
                            position: position,
                            uri: uri,
                        });
                    }
                }
            }

            // 2. Send the aggregated data to the client dashboard
            // Optimization: Send null for full results to save bandwidth
            connection.sendNotification(DASHBOARD_UPDATE_NOTIFICATION, {
                results: null,
                issues: rawA11yIssues,
            });

        } else {
            connection.sendNotification(DASHBOARD_UPDATE_NOTIFICATION, {
                results: null,
                issues: [],
            });
        }
    } catch (error) {
        Logger.error('VALIDATION', `Fatal error for ${uri}`, error);
        connection.window.showErrorMessage(`Satya Server Error: ${error.message}`);
    }

    // Send the LSP diagnostics to VSCode's problems panel
    connection.sendDiagnostics({ uri: uri, diagnostics });
}

function mapSeverityToLSP(impact) {
    switch (impact) {
        case 'critical':
        case 'serious':
            return DiagnosticSeverity.Error;
        case 'moderate':
            return DiagnosticSeverity.Warning;
        case 'minor':
            return DiagnosticSeverity.Information;
        default:
            return DiagnosticSeverity.Information;
    }
}

module.exports = { validateTextDocument };
