const HOST_NETWORK_FAILURE_CODE = "RH_NETWORK_FAILED";
const NON_RECOVERABLE_CODES = new Set(["RH_REQUEST_TIMEOUT", "RH_REQUEST_CANCELLED"]);

function isRhHostNetworkFailure(error) {
    const code = String(error?.code || "").trim();
    if (NON_RECOVERABLE_CODES.has(code)) return false;
    if (code === HOST_NETWORK_FAILURE_CODE) return true;
    const status = Number(error?.status);
    if (error?.status != null && Number.isFinite(status) && status !== 0) return false;

    const message = String(error?.message || error?.originalMessage || "");
    return /Network request failed|Failed to fetch|Load failed|RH_NETWORK_FAILED|TypeError:\s*fetch|网络请求失败|无法连接/i.test(message);
}

function rhBrowserSafeHeaders(headers) {
    return Object.fromEntries(
        Object.entries(headers || {}).filter(([name]) => String(name).toLowerCase() !== "user-agent")
    );
}

module.exports = {
    isRhHostNetworkFailure,
    rhBrowserSafeHeaders,
};
