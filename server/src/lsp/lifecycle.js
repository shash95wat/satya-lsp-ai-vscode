'use strict';

const { TextDocumentSyncKind } = require('vscode-languageserver/node');
const { configManager } = require('../core/config');
const { aiService } = require('../services/aiService');
const { Logger } = require('../core/logger');
const { OLLAMA_REGENERATE_COMMAND } = require('./commands');

function handleInitialize(params) {
    Logger.info('LIFECYCLE', 'Client initializing...');

    // Initialize Global Settings
    const initialSettings = params.initializationOptions?.settings || {};
    configManager.update(initialSettings);

    // Initialize AI Service
    aiService.updateProvider(configManager.get());

    return {
        capabilities: {
            textDocumentSync: TextDocumentSyncKind.Incremental,

            codeActionProvider: {
                resolveProvider: true,
                codeActionKinds: ['quickfix']
            },

            executeCommandProvider: {
                commands: [OLLAMA_REGENERATE_COMMAND]
            }
        }
    };
}

module.exports = { handleInitialize };
