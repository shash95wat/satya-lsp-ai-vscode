const vscode = require('vscode');
const { runFullA11yAudit } = require('./auditUtils');

async function applyAIFix(document, range, fixedCode, diagnosticCollection, decorationTypes, outputChannel) {
  try {
    if (!document || !range || range.start.line >= document.lineCount || range.end.line >= document.lineCount) {
      throw new Error('Invalid document or range for applying fix');
    }
    
    const confirm = await vscode.window.showQuickPick(
      ['Yes', 'No'], 
      { placeHolder: 'Apply this AI-suggested fix?' }
    );
    
    if (confirm !== 'Yes') return;

    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, range, fixedCode);
    const applied = await vscode.workspace.applyEdit(edit);
    
    if (applied) {
      vscode.window.showInformationMessage('Gemma AI fix applied successfully!');
      setTimeout(() => {
        runFullA11yAudit(
          document, 
          diagnosticCollection, 
          decorationTypes, 
          outputChannel
        );
      }, 1000);
    } else {
      throw new Error('Failed to apply edit');
    }
  } catch (error) {
    vscode.window.showErrorMessage(`Failed to apply AI fix: ${error.message}`);
    if (outputChannel) {
      outputChannel.appendLine(`Apply fix error: ${error.message}`);
    }
  }
}

module.exports = { applyAIFix };