const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const httpSource = fs.readFileSync(path.join(root, "src/runninghub/http.js"), "utf8");
const bridgeSource = fs.readFileSync(path.join(root, "src/bridge/uxpBridge.js"), "utf8");

assert.match(
    bridgeSource,
    /export function fetchDirectFromWebView\(/,
    "the RunningHub recovery path must be able to bypass the UXP host network context"
);
assert.match(
    httpSource,
    /hostRequestWithWebViewRecovery\(/,
    "RunningHub JSON requests must recover from a failed UXP host network context"
);

const {
    isRhHostNetworkFailure,
    rhBrowserSafeHeaders,
} = require("../src/runninghub/rhNetworkRecovery.js");

assert.strictEqual(isRhHostNetworkFailure({ code: "RH_NETWORK_FAILED", status: 0 }), true);
assert.strictEqual(isRhHostNetworkFailure({ status: 0, message: "Network request failed" }), true);
assert.strictEqual(isRhHostNetworkFailure({ code: "RH_REQUEST_TIMEOUT", status: 0, message: "请求超时" }), false);
assert.strictEqual(isRhHostNetworkFailure({ status: 401, message: "HTTP 401" }), false);
assert.strictEqual(isRhHostNetworkFailure({ status: 429, message: "HTTP 429" }), false);
assert.strictEqual(isRhHostNetworkFailure({ status: 500, message: "HTTP 500" }), false);

assert.deepStrictEqual(
    rhBrowserSafeHeaders({
        Authorization: "Bearer test-placeholder",
        "Content-Type": "application/json",
        "User-Agent": "XiaoLiangRH/test",
    }),
    {
        Authorization: "Bearer test-placeholder",
        "Content-Type": "application/json",
    },
    "WebView recovery must keep API authentication but remove the forbidden User-Agent header"
);

console.log("PASS RunningHub recovers only host-level network failures through the WebView request context");
