// server/src/globalState.js
// This module manages the central state that needs to be shared across server files.

/** @type {any} */
let globalSettings = {};

/** @type {function} */
let aiGenerateFixFunction = null; 

/**
 * Sets the active AI function pointer.
 * @param {function} func 
 */
function setAIFixFunction(func) {
    aiGenerateFixFunction = func;
}

/**
 * Sets the current global settings object.
 * @param {any} settings 
 */
function setGlobalSettings(settings) {
    globalSettings = settings;
}

module.exports = {
    // Export the state for read access
    get globalSettings() { return globalSettings; },
    get aiGenerateFixFunction() { return aiGenerateFixFunction; },
    
    // Export the setters for write access (used only by server.js)
    setAIFixFunction,
    setGlobalSettings
};