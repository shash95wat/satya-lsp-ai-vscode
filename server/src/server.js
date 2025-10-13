'use strict';

// The debugger will pause here if you have a debugger attached.
// To use, run your server with 'node --inspect server.js' and attach a debugger.
debugger;

// --- BOOTSTRAP ---
console.log('--------------------------------------------------');
console.log('[LSP Server] BOOT: Starting server process...');
const FILE_NAME = 'server.js';

const {
    createConnection,
    TextDocuments,
    Diagnostic,
    DiagnosticSeverity,
    ProposedFeatures,
    TextDocumentSyncKind,
} = require('vscode-languageserver/node');

const { TextDocument } = require('vscode-languageserver-textdocument');
const { runFullA11yAudit } = require('./utils/auditUtils');
const { findElementPosition } = require('./utils/positionFinder');

console.log(`[${FILE_NAME}] BOOT: All required modules loaded successfully.`);

// --- INITIALIZATION ---

// Create a connection for the server, using Node's IPC as a transport.
// Also include all preview / proposed LSP features.
const connection = createConnection(ProposedFeatures.all);

// Create a simple text document manager.
const documents = new TextDocuments(TextDocument);

connection.onInitialize((params) => {
    console.log(`[${FILE_NAME}] EVENT: onInitialize - Client has connected.`);
    console.log(`[${FILE_NAME}] -> Client capabilities:`, JSON.stringify(params.capabilities, null, 2));

    return {
        capabilities: {
            textDocumentSync: TextDocumentSyncKind.Incremental,
            // Let the client know what capabilities our server has
            // For now, we only sync documents.
        }
    };
});

// --- DOCUMENT VALIDATION LOGIC ---

// The content of a text document has changed. This event is emitted
// when the text document is first opened or when its content has changed.
documents.onDidChangeContent(change => {
    console.log(`[${FILE_NAME}] EVENT: onDidChangeContent - Document changed: ${change.document.uri}`);
    validateTextDocument(change.document);
});

/**
 * The core validation function that gets triggered on document changes.
 * @param {TextDocument} textDocument The document to validate.
 */
async function validateTextDocument(textDocument) {
    const uri = textDocument.uri;
    const languageId = textDocument.languageId;
    console.log(`[${FILE_NAME}] VALIDATE: Starting validation for ${uri} (Language: ${languageId})`);

    const text = textDocument.getText();
    const diagnostics = [];

    try {
        console.log(`[${FILE_NAME}] -> AUDIT: Running full accessibility audit...`);
        const auditResults = await runFullA11yAudit(text, languageId, uri);

        if (auditResults && auditResults.violations) {
            const violationCount = auditResults.violations.length;
            console.log(`[${FILE_NAME}] -> AUDIT: Audit complete. Found ${violationCount} violation(s).`);

            for (const violation of auditResults.violations) {
                console.log(`[${FILE_NAME}] --> PROCESSING VIOLATION: '${violation.id}' (Impact: ${violation.impact})`);
                
                if (!violation.nodes || violation.nodes.length === 0) {
                    console.warn(`[${FILE_NAME}] ---> WARN: Violation '${violation.id}' has no nodes. Skipping.`);
                    continue;
                }

                for (const node of violation.nodes) {
                    console.log(`[${FILE_NAME}] ----> PROCESSING NODE: Searching for position of element: ${node.html.substring(0, 70)}...`);
                    
                    const position = findElementPosition(textDocument, text, node, violation, languageId);

                    if (position) {
                        console.log(`[${FILE_NAME}] ------> Position FOUND at Line ${position.range.start.line + 1}, Col ${position.range.start.character + 1}.`);
                        const diagnostic = {
                            severity: mapSeverityToLSP(violation.impact),
                            range: position.range,
                            message: `${violation.help} (rule: ${violation.id})`,
                            source: 'Satya a11y-checker',
                            code: violation.id
                        };
                        diagnostics.push(diagnostic);
                        console.log(`[${FILE_NAME}] ------> Diagnostic created and queued.`);
                    } else {
                        console.warn(`[${FILE_NAME}] ------> Position NOT FOUND for node. This violation will not be reported.`);
                    }
                }
            }
        } else {
            console.log(`[${FILE_NAME}] -> AUDIT: Audit complete. No violations found or results were empty.`);
        }
    } catch (error) {
        // Log a more detailed error to the server's console
        console.error(`[${FILE_NAME}] FATAL ERROR during validation for ${uri}: ${error.message}\n${error.stack}`);
        // Optionally, send a notification to the client that an error occurred
        connection.window.showErrorMessage(`An unexpected error occurred in the Satya A11y extension: ${error.message}`);
    }

    // Send the computed diagnostics to VSCode.
    console.log(`[${FILE_NAME}] SEND_DIAGNOSTICS: Sending ${diagnostics.length} diagnostic(s) for ${uri}.`);
    connection.sendDiagnostics({ uri: uri, diagnostics });
}

/**
 * Maps the impact level from the audit tool (e.g., axe-core) to the
 * diagnostic severity level used by the Language Server Protocol.
 * @param {string} impact The impact level ('critical', 'serious', 'moderate', 'minor').
 * @returns {DiagnosticSeverity} The corresponding LSP severity.
 */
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

// --- SERVER LISTEN ---

// Make the text document manager listen on the connection
// for open, change and close text document events
documents.listen(connection);

// Listen on the connection
connection.listen();

console.log(`[${FILE_NAME}] BOOT: Server is fully initialized and now listening for connections.`);
console.log('--------------------------------------------------');