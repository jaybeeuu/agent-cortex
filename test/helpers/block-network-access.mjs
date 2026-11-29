// Make the network unreachable in a child process, so a test can prove the writer
// files its item without one. Load it with `node --import`: the resolve hook is
// installed before the writer's module graph is resolved, so a network module then
// fails to resolve, and the global network functions are already gone.
import { registerHooks } from "node:module";

/** Every network module Node ships, in its bare and `node:`-prefixed form. */
const NETWORK_MODULES = new Set([
  "http",
  "https",
  "http2",
  "net",
  "tls",
  "dns",
  "dns/promises",
  "dgram",
  "node:http",
  "node:https",
  "node:http2",
  "node:net",
  "node:tls",
  "node:dns",
  "node:dns/promises",
  "node:dgram",
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (NETWORK_MODULES.has(specifier)) {
      throw new Error(`this process cannot reach the network, so ${specifier} must not be imported`);
    }
    return nextResolve(specifier, context);
  },
});

for (const name of ["fetch", "WebSocket", "EventSource"]) {
  Reflect.deleteProperty(globalThis, name);
}
