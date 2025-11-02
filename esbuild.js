// esbuild.js (Finalized build call with ALL required external modules)

const esbuild = require('esbuild');
const path = require('path');

const SERVER_ENTRY = path.join(__dirname, 'server', 'src', 'server.js');
const SERVER_OUT = path.join(__dirname, 'server', 'out', 'server.js');

// CRITICAL FIX: List all modules that are causing "Could not resolve" errors.
const OPTIONAL_DEPENDENCIES = [
    // VSC/LSP Core (MUST be external)
    'vscode', 
    'vscode-languageclient',
    'vscode-languageserver/node', 
    
    // Node.js Core Modules (MUST be external)
    'os', 'path', 'fs', 'events', 'crypto', 'buffer', 'url', 'stream', 'net', 'http', 'https', 'tls', 'util', 'tty',
    'worker_threads', // Used by JSDOM/network
    
    // JSDOM / tough-cookie / node-fetch Deep Dependencies (CRITICAL ADDITIONS)
    'url-parse',
    'domexception/webidl2js-wrapper',
    'abab',
    'universalify',
    '@tootallnate/once',
    'psl',
    'rrweb-cssom',
    'form-data',
    
    // Previous Vue/Compiler Dynamic Dependencies (keep them external)
    'react', 
    'react-dom/server', 
    'velocityjs', 'dustjs-linkedin', 'atpl', 'liquor', 'twig', 'ejs', 
    'eco', 'jazz', 'jqtpl', 'hamljs', 'hamlet', 'whiskers', 'haml-coffee', 
    'hogan.js', 'templayed', 'handlebars', 'underscore', 'walrus', 
    'mustache', 'just', 'ect', 'mote', 'toffee', 'dot', 'bracket-template', 
    'ractive', 'htmling', 'babel-core', 'plates', 'vash', 'slm', 'marko', 
    'teacup/lib/express', 'coffee-script', 'squirrelly', 'twing',
    
    // JSDOM internal
    'nwsapi',
    'canvas',
    './xhr-sync-worker.js' 
];


esbuild.build({
    entryPoints: [SERVER_ENTRY],
    bundle: true,
    platform: 'node',
    target: 'node18',
    // Only specify outfile
    outfile: SERVER_OUT, 
    
    external: OPTIONAL_DEPENDENCIES, 
    
    format: 'cjs',           
    sourcemap: true,
    logLevel: 'info',
}).then(() => {
    console.log('✅ Esbuild complete: Server bundled successfully to server/out/server.js');
}).catch((error) => {
    console.error('❌ Esbuild failed:', error);
    process.exit(1);
});