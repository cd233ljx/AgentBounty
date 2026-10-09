// Environment-build guard: allow only loopback and Google Font build downloads.
const allowed = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "fonts.googleapis.com", "fonts.gstatic.com"]);
function validateHost(host) {
  const name = String(host || "localhost").replace(/:\d+$/, "");
  if (!allowed.has(name)) throw new Error(`M0 build refused external host: ${name}`);
}
const originalFetch = globalThis.fetch;
globalThis.fetch = function(input, ...args) {
  validateHost(new URL(typeof input === "string" || input instanceof URL ? input : input.url).hostname);
  return originalFetch.call(this, input, ...args);
};
for (const protocol of ["http", "https"]) {
  const module = require(protocol);
  for (const method of ["request", "get"]) {
    const original = module[method];
    module[method] = function(input, ...args) {
      const config = typeof input === "string" || input instanceof URL ? new URL(input) : input;
      validateHost(config.hostname || config.host);
      return original.call(this, input, ...args);
    };
  }
}
