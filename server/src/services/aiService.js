'use strict';

const { generateFix: generateOllamaFix } = require('../ollamaService/ollamaService');
const { generateFix: generateGeminiFix } = require('../geminiService/geminiService');
const { Logger } = require('../core/logger');

class AIService {
    constructor() {
        this.activeFixFunction = generateOllamaFix;
        this.providerName = 'Ollama';
    }

    /**
     * Updates the active AI provider based on settings.
     * @param {Object} settings - The global settings object.
     */
    updateProvider(settings) {
        const model = settings.modelProvider || (settings.useGemini ? 'gemini' : 'ollama');

        if (model === 'gemini') {
            this.activeFixFunction = generateGeminiFix;
            this.providerName = 'Gemini';
        } else {
            this.activeFixFunction = generateOllamaFix;
            this.providerName = 'Ollama';
        }

        Logger.info('AI', `Provider updated to: ${this.providerName}`);
    }

    /**
     * Generates a fix using the active provider.
     * @param {string} codeContext 
     * @param {Object} options 
     */
    async generateFix(codeContext, options) {
        if (typeof this.activeFixFunction !== 'function') {
            throw new Error('AI fix service is not initialized.');
        }

        return await this.activeFixFunction(codeContext, options);
    }

    getProviderName() {
        return this.providerName;
    }
}

// Singleton instance
const aiService = new AIService();

module.exports = { aiService };
