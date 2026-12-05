// Test harness: gives Node the Workers globals the scan code needs.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { HTMLRewriter } = require('@miniflare/html-rewriter');
const undici = require('undici');
globalThis.HTMLRewriter = HTMLRewriter;
globalThis.Response = undici.Response;
