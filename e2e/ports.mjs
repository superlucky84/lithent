/**
 * Loopback ports of the E2E servers. They stay below the ranges operating
 * systems take local ports from (Linux 32768-60999, macOS and Windows
 * 49152-65535): an outgoing connection of any program can hold a port in those
 * ranges, and the server then fails to start with EADDRINUSE.
 */
export const ports = {
  fixtures: { base: 23130, concurrent: 23131 },
  examples: { base: 23132, concurrent: 23133 },
  docs: { base: 23134, concurrent: 23135 },
  express: 23140,
  basic: 23141,
  agentApp: 23142,
};

/** @param {number} port */
export const origin = port => `http://127.0.0.1:${port}`;

/**
 * Origin of the examples or docs app served with a Playwright project's core.
 * @param {'examples' | 'docs'} app
 * @param {string} project
 */
export const appOrigin = (app, project) =>
  origin(ports[app][project === 'concurrent' ? 'concurrent' : 'base']);
