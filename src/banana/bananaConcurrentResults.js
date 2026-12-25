function createBananaConcurrentResultGate(total) {
    let resolveStop;
    const gate = {
        total: Math.max(1, Number(total) || 1),
        accepting: true,
        requested: false,
        results: [],
        settledCount: 0,
        successfulCount: 0,
        failedCount: 0,
        readyImageCount: 0,
        stopPromise: new Promise((resolve) => { resolveStop = resolve; }),
    };

    gate.record = (result) => {
        if (!gate.accepting) return false;
        gate.results.push(result);
        gate.settledCount += 1;
        if (result?.error) gate.failedCount += 1;
        else {
            gate.successfulCount += 1;
            gate.readyImageCount += Array.isArray(result?.urls) ? result.urls.length : 0;
        }
        return true;
    };

    gate.truncate = () => {
        if (!gate.accepting || gate.requested || gate.readyImageCount < 1 || gate.settledCount >= gate.total) return false;
        gate.requested = true;
        gate.accepting = false;
        resolveStop("truncated");
        return true;
    };

    gate.cancel = () => {
        if (!gate.accepting) return false;
        gate.accepting = false;
        resolveStop("cancelled");
        return true;
    };

    gate.close = () => {
        gate.accepting = false;
    };

    return gate;
}

module.exports = { createBananaConcurrentResultGate };
