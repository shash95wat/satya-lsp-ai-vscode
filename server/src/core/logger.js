'use strict';

const LOG_PREFIX = '[LSP Server]';

class Logger {
    static info(category, message) {
        console.log(`${LOG_PREFIX} [${category}] ${message}`);
    }

    static split(category) {
        console.log('--------------------------------------------------');
    }

    static warn(category, message) {
        console.warn(`${LOG_PREFIX} [${category}] WARN: ${message}`);
    }

    static error(category, message, error = null) {
        const errMsg = error ? `: ${error.message}` : '';
        const stack = error && error.stack ? `\n${error.stack}` : '';
        console.error(`${LOG_PREFIX} [${category}] ERROR: ${message}${errMsg}${stack}`);
    }
}

module.exports = { Logger };
