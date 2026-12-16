// Cloudflare Worker entry point. Routing and API logic live in src/.
import { handleRequest } from './src/router.js';

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env, ctx, { cache: caches.default });
  },
};
