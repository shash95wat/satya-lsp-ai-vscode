'use strict';

const { aiService } = require('../services/aiService');
const { configManager } = require('../core/config');
const { Logger } = require('../core/logger');

const OLLAMA_REGENERATE_COMMAND = 'satyaA11yLinter.runOllamaFix';

async function handleExecuteCommand(params) {
    if (params.command === OLLAMA_REGENERATE_COMMAND) {
        Logger.info('COMMAND', 'Received regeneration request.');

        try {
            const { codeContext, diagnosticMessage } = params.arguments[0];

            const activeModelName = aiService.getProviderName();
            Logger.info('COMMAND', `Using provider: ${activeModelName}`);

            const fixResult = await aiService.generateFix(codeContext, {
                message: diagnosticMessage,
                settings: configManager.get()
            });

            const fixedText = fixResult?.fixedText?.trim() || fixResult?.content?.trim();

            if (fixedText) {
                Logger.info('COMMAND', 'Fix generated successfully.');
                return fixedText;
            } else {
                throw new Error(`${activeModelName} returned an empty fix.`);
            }
        } catch (error) {
            Logger.error('COMMAND', 'Failed to regenerate fix', error);
            return `Error: Failed to get fix: ${error.message}`;
        }
    }
    return null;
}

module.exports = { handleExecuteCommand, OLLAMA_REGENERATE_COMMAND };
