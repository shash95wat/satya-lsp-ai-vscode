'use strict';

const { Logger } = require('./logger');

class ConfigManager {
    constructor() {
        this.settings = {};
    }

    update(newSettings) {
        this.settings = newSettings['satyaA11y'] || newSettings['satya-lsp-ai-v2'] || {};
        Logger.info('CONFIG', 'Global settings updated.');
    }

    get() {
        return this.settings;
    }
}

const configManager = new ConfigManager();

module.exports = { configManager };
