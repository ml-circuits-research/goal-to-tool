/** Node-only host registration helpers. Catalogs cannot choose executables or module URLs. */
import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { throwIfAborted } from '../lib/deadline.mjs';

const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
function fail(code, message) { const error = new TypeError(message); error.code = code; throw error; }

/** The host supplies exact module URLs and export names. Only named function exports are exposed. */
export async function loadNodeFunctions(registrations) {
  if (!Array.isArray(registrations)) fail('binding_registration', 'Function registrations must be an array');
  const result = new Map();
  for (const registration of registrations) {
    if (!registration || !NAME.test(registration.target) || result.has(registration.target) || typeof registration.export !== 'string' || !registration.export)
      fail('binding_registration', 'Each function needs a unique target and an export name');
    const moduleUrl = registration.module instanceof URL ? registration.module : typeof registration.module === 'string' && isAbsolute(registration.module) ? pathToFileURL(registration.module) : null;
    if (!moduleUrl || moduleUrl.protocol !== 'file:') fail('binding_registration', 'The host must register a local file URL or an absolute module path');
    const module = await import(moduleUrl.href);
    if (typeof module[registration.export] !== 'function') fail('binding_registration', 'Registered export is not a function: ' + registration.export);
    result.set(registration.target, module[registration.export]);
  }
  return result;
}

/** A registered command accepts the contract's already-grounded argv and execution context.
 * There is no shell, automatic retry, text interpretation, or command discovery.
 */
export function createNodeCommand({ executable, baseArgs = [], cwd, env, maxOutputBytes = 1048576, killGraceMs = 250 } = {}) {
  if (typeof executable !== 'string' || !isAbsolute(executable) || executable.includes('\0')) fail('binding_command', 'Register an absolute executable path');
  if (cwd !== undefined && (typeof cwd !== 'string' || !isAbsolute(cwd))) fail('binding_command', 'Command cwd must be absolute');
  if (!Array.isArray(baseArgs) || baseArgs.some(value => typeof value !== 'string' || value.includes('\0'))) fail('binding_command', 'Command baseArgs must contain strings without NUL');
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > 16777216) fail('binding_command', 'Command output budget must be 1..16777216 bytes');
  if (!Number.isSafeInteger(killGraceMs) || killGraceMs < 0 || killGraceMs > 1000) fail('binding_command', 'Command kill grace must be 0..1000 ms');
  if (env !== undefined && (!env || typeof env !== 'object' || Array.isArray(env) || Object.values(env).some(value => typeof value !== 'string' || value.includes('\0')))) fail('binding_command', 'Command env must map names to strings without NUL');
  const prefix = [...baseArgs], environment = env === undefined ? undefined : { ...env };
  return async (argv, { signal } = {}) => {
    throwIfAborted(signal);
    if (!Array.isArray(argv) || argv.length > 4096 || argv.some(value => typeof value !== 'string' || value.includes('\0')) || argv.reduce((n, value) => n + value.length, 0) > 1048576)
      fail('binding_command', 'Command argv exceeds its argument budget or contains invalid values');
    return await new Promise((resolve, reject) => {
      let child, stopError, killTimer, settled = false, bytes = 0;
      const stdout = [], stderr = [];
      function finish(error, value) {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        signal?.removeEventListener('abort', abort);
        if (error) reject(error); else resolve(value);
      }
      function stop(error) {
        if (stopError || settled) return;
        stopError = error;
        child?.kill('SIGTERM');
        killTimer = setTimeout(() => child?.kill('SIGKILL'), killGraceMs);
        killTimer.unref?.();
      }
      function abort() {
        const error = new Error('Execution cancelled by the host');
        error.code = 'execution_cancelled'; error.status = 'cancelled';
        stop(error);
      }
      function receive(parts, chunk) {
        bytes += chunk.length;
        if (bytes > maxOutputBytes) {
          const error = new Error('Command output exceeded its byte budget'); error.code = 'binding_command_budget';
          stop(error);
        } else if (!stopError) parts.push(chunk);
      }
      try { child = spawn(executable, [...prefix, ...argv], { cwd, env: environment, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
      catch (error) { finish(error); return; }
      child.stdout.on('data', chunk => receive(stdout, chunk));
      child.stderr.on('data', chunk => receive(stderr, chunk));
      child.on('error', error => finish(stopError ?? error));
      child.on('close', (exitCode, stoppedBy) => {
        if (stopError) { finish(stopError); return; }
        try {
          const decoder = new TextDecoder('utf-8', { fatal: true });
          finish(null, { exitCode, signal: stoppedBy ?? null, stdout: decoder.decode(Buffer.concat(stdout)), stderr: decoder.decode(Buffer.concat(stderr)) });
        } catch (error) { finish(error); }
      });
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  };
}
