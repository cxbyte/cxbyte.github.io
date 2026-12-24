// Entry point of the Cloudflare Worker (#66). It exports only the default handler: Cloudflare's runtime refuses to
// start a Worker whose entry module exports anything that is not a handler, such as a number.
import { createHandler } from './handler.mjs';

const handler = createHandler();
export default { fetch: (request) => handler(request) };
