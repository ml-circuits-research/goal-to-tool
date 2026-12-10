/** Cooperative cancellation at asynchronous adapter boundaries. Timers cannot preempt synchronous code. */
export function throwIfAborted(signal) {
    if (signal?.aborted) {
        const error = new Error('Execution cancelled by the host');
        error.code = 'execution_cancelled';
        error.status = 'cancelled';
        throw error;
    }
}

export async function withDeadline(work, { timeoutMs, signal, label = 'Adapter operation' }) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647)
        throw new TypeError('Adapter timeout must be an integer in 1..2147483647 milliseconds');
    if (signal != null && (typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function' || typeof signal.aborted !== 'boolean'))
        throw new TypeError('Expected an AbortSignal');
    throwIfAborted(signal);
    const controller = new AbortController();
    let timer, rejectStop;
    const stop = new Promise((resolve, reject) => { rejectStop = reject; });
    function cancel(code, status, message) {
        const error = new Error(message);
        error.code = code;
        error.status = status;
        // Settle the stop promise before dispatching abort: a handler may itself reject on abort.
        rejectStop(error);
        controller.abort(error);
    }
    const onAbort = () => cancel('execution_cancelled', 'cancelled', 'Execution cancelled by the host');
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => cancel('operation_timeout', 'timeout', label + ' exceeded ' + timeoutMs + ' ms'), timeoutMs);
    try {
        return await Promise.race([stop, Promise.resolve().then(() => {
            throwIfAborted(controller.signal);
            return work(controller.signal);
        })]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
    }
}
