// @ts-check
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');

/**
 * Manages the custom Webview Panel for the AI/A11y Dashboard.
 */
class DashboardPanel {

    // Properties are defined here
    /** @type {vscode.WebviewPanel} */
    _panel;
    /** @type {vscode.Uri} */
    _extensionUri;
    /** @type {vscode.Disposable[]} */
    _disposables = [];

    // 💡 NEW: Temporary cache for internal use (navigation/refresh) only
    /** @type {{issues: any[], decTypes: any, activeFileName: string} | null} */
    _temporaryDataCache = null;

    // 💡 NEW: Event emitter for refresh requests
    _onDidRequestRefresh = new vscode.EventEmitter();

    /**
     * @returns {vscode.Event<void>}
     */
    get onDidRequestRefresh() {
        return this._onDidRequestRefresh.event;
    }

    /**
     * Factory: Creates a new panel instance without automatically revealing it.
     * @param {vscode.Uri} extensionUri
     * @returns {DashboardPanel} The active panel instance.
     */
    static createInstance(extensionUri) {
        if (DashboardPanel.currentPanel) {
            return DashboardPanel.currentPanel;
        }

        const panel = vscode.window.createWebviewPanel(
            DashboardPanel.viewType,
            'Satya AI Dashboard',
            vscode.ViewColumn.Beside,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'client', 'out')]
            }
        );

        const instance = new DashboardPanel(panel, extensionUri);
        DashboardPanel.currentPanel = instance;
        return instance;
    }

    /**
     * Public method to show/reveal the panel AND push the current data.
     * Called EXCLUSIVELY by the OPEN_DASHBOARD_COMMAND in extension.js (and update logic).
     * @param {{results: any, issues: any[], decTypes: any, activeFileName: string} | null} dataBundle The data bundle from extension.js's global cache.
     */
    show(dataBundle) {
        const issues = dataBundle?.issues || [];
        const decTypes = dataBundle?.decTypes || null;
        const activeFileName = dataBundle?.activeFileName || 'No Active File';

        // 1. Ensure HTML template is loaded
        // Optimization: Only set HTML if it hasn't been set or if we need a full re-render (usually we don't)
        // However, if the panel was just created, it needs HTML.
        // We'll rely on the constructor to set initial HTML, but if we need to update resources...
        // For now, let's just make sure we reveal.
        if (!this._panel.webview.html) {
            this._panel.webview.html = this._getWebviewTemplate(this._panel.webview);
        }

        // 2. Reveal the panel (User-initiated action)
        // Only reveal if not already visible? Or always?
        // If this is called from an auto-update (switching tabs), we might NOT want to force focus if it's in background?
        // But 'show' usually implies "make sure it's up". 
        // If the user already has it open, reveal is fine, it just focuses it.
        // If we want to update without stealing focus, we should check visibility.
        // For now, let's assuming show() = "Bring to front" or "Update content".
        // To be safe for "switching tabs", we might want to avoid stealing focus if it's just an update.
        // But the task says "when i open dashboard panel... and switch file".
        // Let's assume we just want to push data.

        // Use 'reveal' only if we want to force it open. 
        // If it's already open, we just want to update data.
        if (!this._panel.visible) {
            this._panel.reveal(vscode.ViewColumn.Beside);
        }

        // 3. Push the data received via the command argument immediately.
        this._pushDataToWebview(issues, decTypes, activeFileName);
    }

    /**
     * Public method to set data (caching), triggered by the LSP Server notification.
     * This method is now only used for updating the temporary cache and live updates.
     * @param {any} results 
     * @param {any[]} issues 
     * @param {any} decTypes 
     */
    setData(results, issues, decTypes) {
        // We no longer rely on this for the core data. We use it to update the internal cache.
        // Legacy method support, but generally show() should be preferred with the bundle.
        this._temporaryDataCache = { issues, decTypes, activeFileName: 'Unknown' };

        // If the panel is currently visible, update it live.
        if (this._panel && this._panel.visible) {
            this._pushDataToWebview(issues, decTypes, 'Unknown');
        }
    }

    /**
     * @param {vscode.WebviewPanel} panel
     * @param {vscode.Uri} extensionUri
     */
    constructor(panel, extensionUri) {
        this._panel = panel;
        this._extensionUri = extensionUri;

        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
        this._panel.webview.onDidReceiveMessage(this._handleWebviewMessage.bind(this), null, this._disposables);

        // Listener for when the user moves/restores the tab.
        this._panel.onDidChangeViewState(e => {
            if (e.webviewPanel.visible) {
                console.log("Dashboard visible/restored: Re-pushing HTML and cached data.");

                // 1. Re-render HTML template
                // this._panel.webview.html = this._getWebviewTemplate(this._panel.webview); 
                // (Note: Resetting HTML might reset scroll state. If webview is kept alive, we don't need this unless it was disposed?)
                // retainContextWhenHidden: true is set, so we might not need to re-set HTML.
                // But let's keep logic if it was cleared.

                // 2. Push the cached data (which was set either by show() or setData())
                const data = this._temporaryDataCache;
                if (data) {
                    this._pushDataToWebview(data.issues || [], data.decTypes, data.activeFileName);
                }
            }
        }, null, this._disposables);

        // Initial HTML load ensures the webview has content immediately upon creation.
        this._panel.webview.html = this._getWebviewTemplate(this._panel.webview);
    }

    dispose() {
        DashboardPanel.currentPanel = undefined;
        this._panel.dispose();

        this._onDidRequestRefresh.dispose(); // Dispose emitter

        while (this._disposables.length) {
            const x = this._disposables.pop();
            if (x) {
                x.dispose();
            }
        }
    }

    /**
     * Loads the static dashboard.html file.
     * @param {vscode.Webview} webview
     * @returns {string}
     */
    _getWebviewTemplate(webview) {
        const dashboardPath = vscode.Uri.joinPath(this._extensionUri, 'client', 'out', 'templates', 'dashboard.html');


        if (!fs.existsSync(dashboardPath.fsPath)) {
            return `<h1>Dashboard HTML Not Found</h1><p>Please create the file: client/out/dashboard.html.</p>`;
        }

        let htmlContent = fs.readFileSync(dashboardPath.fsPath, 'utf8');

        // Inject resource paths for security/loading
        const resourceUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'client', 'out'));
        htmlContent = htmlContent.replace(/\{\{resourcePath\}\}/g, resourceUri.toString());

        return htmlContent;
    }

    /**
     * Pushes the processed issue data to the Webview's running JavaScript via postMessage.
     * @param {any[]} issues
     * @param {any} decTypes (added as an argument)
     * @param {string} activeFileName
     */
    _pushDataToWebview(issues, decTypes = null, activeFileName = 'No Active File') {
        // --- Data Processing (must occur in the extension host process) ---
        const issueData = (issues || []).map((iss, idx) => ({
            impact: (iss.violation && iss.violation.impact) ? iss.violation.impact : 'minor',
            help: (iss.violation && iss.violation.help) ? iss.violation.help : '',
            id: (iss.violation && iss.violation.id) ? iss.violation.id : '',
            description: (iss.violation && (iss.violation.description || iss.violation.help)) ? (iss.violation.description || iss.violation.help) : '',
            helpUrl: iss.violation && iss.violation.helpUrl ? iss.violation.helpUrl : '',
            htmlSnippet: iss.node && iss.node.html ? iss.node.html : 'Unknown element',
            index: (iss.issueIndex !== undefined) ? iss.issueIndex : idx,
            line: iss.position ? (iss.position.range.start.line + 1) : null,
            col: iss.position ? (iss.position.range.start.character + 1) : null,
            tags: iss.violation && iss.violation.tags ? iss.violation.tags.join(', ') : '',
            failureSummaries: (iss.node && iss.node.failureSummaries) ? iss.node.failureSummaries : [],
            relatedNodes: (iss.node && iss.node.relatedNodes) ? iss.node.relatedNodes.map((/** @type {{ html: any; }} */ r) => r.html || 'Unknown') : []
        }));

        // Send the message to the Webview JavaScript listener
        this._panel.webview.postMessage({
            command: 'updateData',
            issueData: issueData,
            activeFileName: activeFileName // <--- Sending the filename
        });

        // 💡 Update the temporary data cache with the data that was just pushed.
        this._temporaryDataCache = { issues, decTypes, activeFileName };
    }

    /**
     * Handles messages from the webview. (e.g., navigate, copy, openLink)
     * @param {any} message
     */
    async _handleWebviewMessage(message) {
        try {
            if (message.command === 'navigate') {
                const issue = this._temporaryDataCache?.issues?.[message.issueIndex];
                if (issue?.position && issue?.uri) {
                    const uri = vscode.Uri.parse(issue.uri);
                    const doc = await vscode.workspace.openTextDocument(uri);
                    const editor = await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.One });

                    if (editor) {
                        editor.revealRange(issue.position.range, vscode.TextEditorRevealType.InCenter);
                        const impact = issue.violation?.impact || 'minor';
                        // Use the temporary cache for decorations
                        if (this._temporaryDataCache?.decTypes && this._temporaryDataCache.decTypes[impact]) {
                            const helpText = issue.violation?.help || 'Accessibility issue';
                            editor.setDecorations(this._temporaryDataCache.decTypes[impact], [{
                                range: issue.position.range,
                                hoverMessage: new vscode.MarkdownString(`**${helpText}**`)
                            }]);
                        }
                    }
                } else {
                    vscode.window.showWarningMessage('No position or URI available for this issue.');
                }
            } else if (message.command === 'openLink' && message.url) {
                vscode.env.openExternal(vscode.Uri.parse(message.url));
            } else if (message.command === 'copyToClipboard' && message.text) {
                await vscode.env.clipboard.writeText(message.text);
                vscode.window.showInformationMessage('Copied to clipboard');
            } else if (message.command === 'requestRefresh') {
                // 💡 SIGNAL THE EXTENSION TO REFRESH DATA
                this._onDidRequestRefresh.fire(undefined);
            }
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to handle dashboard message: ${/** @type {Error} */(error).message}`);
        }
    }
}

// -----------------------------------------------------
// Declare static properties OUTSIDE the class 
// -----------------------------------------------------

/** @type {DashboardPanel | undefined} */
DashboardPanel.currentPanel = undefined;
/** @type {string} */
DashboardPanel.viewType = 'satyaAIdashboard';


module.exports = {
    DashboardPanel,
    createInstance: DashboardPanel.createInstance
};