// esbuild.js (Finalized build call with CORRECT external modules)

const esbuild = require('esbuild');
const path = require('path');

const SERVER_ENTRY = path.join(__dirname, 'server', 'src', 'server.js');
const SERVER_OUT = path.join(__dirname, 'server', 'out', 'server.js');

// CRITICAL FIX: Only list modules that are part of the VS Code/LSP runtime 
// or Node.js core. ALL third-party dependencies will be treated as external automatically.
const CORRECT_EXTERNAL_DEPENDENCIES = [
    // VSCode/LSP Core (MUST be external)
    'vscode',
    'vscode-languageclient',
    'vscode-languageserver/node',

    // Node.js Core Modules (MUST be external)
    'os', 'path', 'fs', 'events', 'crypto', 'buffer', 'url',
    'stream', 'net', 'http', 'https', 'tls', 'util', 'tty', 'worker_threads'
];

(async () => {
    try {
        await esbuild.build({
            entryPoints: [SERVER_ENTRY],
            bundle: true,
            platform: 'node',
            target: 'node18',
            outfile: SERVER_OUT,
            external: CORRECT_EXTERNAL_DEPENDENCIES,
            format: 'cjs',
            sourcemap: true,
            logLevel: 'info',

            // ✅ THE CRITICAL FIX:
            // This prevents esbuild from trying to resolve & bundle every dependency in node_modules
            // (especially Vue compiler’s optional template engines)
            packages: 'external',
        });

        console.log('✅ Esbuild complete: Server bundled successfully to server/out/server.js');
    } catch (error) {
        console.error('❌ Esbuild failed:', error);
        process.exit(1);
    }
})();
