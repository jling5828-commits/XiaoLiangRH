import { readCompatLocalStorage } from "../utils/storageKeyCompat.js";

const EVENT_UPLOAD_SESSIONS_INVALIDATED = "xiaoliangRh-upload-sessions-invalidated";
const MESSAGE_UPLOAD_SESSIONS_INVALIDATED = "xiaoliangRh.uploadSessionsInvalidated";
const MESSAGE_PS_NOTIFICATION = "ps.notification";
const MESSAGE_DOWNLOAD_PROGRESS = "network.downloadProgress";
const MESSAGE_UXP_PROGRESS = "uxp.progress";
const DEBUG_UPLOAD_SESSION_KEY = "xlrh_xiaoliangRh_probe_debug";

const state = {
    rpcSeq: 0,
    listenerSeq: 0,
    pending: new Map(),
    notifications: new Map(),
    progress: new Map(),
};

function currentWindow() {
    return typeof window === "undefined" ? null : window;
}

function hostEndpoint() {
    const target = currentWindow()?.uxpHost;
    return target && typeof target.postMessage === "function" ? target : null;
}

function hasHostEndpoint() {
    return Boolean(hostEndpoint());
}

function unavailableError(method = "UXP API") {
    return new Error(`[Bridge] ${method} \u4ec5\u652f\u6301 WebView \u73af\u5883`);
}

function nextRpcId() {
    state.rpcSeq += 1;
    return state.rpcSeq;
}

function nextListenerId() {
    state.listenerSeq += 1;
    return `xlrh_listener_${state.listenerSeq}`;
}

function safeCall(fn, payload, label) {
    try {
        fn(payload);
    } catch (error) {
        console.error(label, error);
    }
}

function postToHost(message) {
    const endpoint = hostEndpoint();
    if (!endpoint) throw unavailableError(message?.method);
    endpoint.postMessage(message);
}

function rpc(method, args = [], onProgress) {
    if (!hasHostEndpoint()) {
        return { requestId: 0, promise: Promise.reject(unavailableError(method)) };
    }

    const requestId = nextRpcId();
    if (typeof onProgress === "function") state.progress.set(requestId, onProgress);

    const promise = new Promise((resolve, reject) => {
        state.pending.set(requestId, { method, resolve, reject });
        try {
            postToHost({ id: requestId, method, args });
        } catch (error) {
            state.pending.delete(requestId);
            state.progress.delete(requestId);
            reject(error);
        }
    });

    promise.finally(() => state.progress.delete(requestId)).catch(() => {});
    return { requestId, promise };
}

export function invoke(method, ...args) {
    return rpc(method, args).promise;
}

function progressPayloadFromDownload(data) {
    return {
        domain: "download",
        phase: String(data.phase || "downloading"),
        detail: "",
        extra: {
            loaded: Number(data.loaded || 0),
            total: Number(data.total || 0),
            percent: Number(data.percent || 0),
        },
    };
}

function progressPayloadFromUx(data) {
    return {
        domain: data.domain || "uxp",
        phase: data.phase || "",
        detail: data.detail || "",
        extra: data.extra ?? null,
    };
}

function parseProgressMessage(data) {
    if (data?.type === MESSAGE_DOWNLOAD_PROGRESS) {
        return { requestId: data.requestId, payload: progressPayloadFromDownload(data) };
    }
    if (data?.type === MESSAGE_UXP_PROGRESS) {
        return { requestId: data.requestId, payload: progressPayloadFromUx(data) };
    }
    return null;
}

function deliverProgress(data) {
    const parsed = parseProgressMessage(data);
    if (!parsed) return false;
    const listener = state.progress.get(parsed.requestId);
    if (listener) safeCall(listener, parsed.payload, "[XiaoLiangRH bridge progress]");
    return true;
}

function deliverPhotoshopNotification(data) {
    if (data?.type !== MESSAGE_PS_NOTIFICATION || !data.listenerId) return false;
    const listener = state.notifications.get(data.listenerId);
    if (listener) safeCall(listener, data.event, "[XiaoLiangRH photoshop notification]");
    return true;
}

function deliverUploadSessionInvalidation(data) {
    if (data?.type !== MESSAGE_UPLOAD_SESSIONS_INVALIDATED) return false;
    const target = currentWindow();
    if (!target) return true;

    const detail = {
        reason: data.reason || "",
        scope: data.scope != null ? String(data.scope) : "global",
    };

    try {
        target.dispatchEvent(new CustomEvent(EVENT_UPLOAD_SESSIONS_INVALIDATED, { detail }));
        if (typeof localStorage !== "undefined" && readCompatLocalStorage(DEBUG_UPLOAD_SESSION_KEY) === "1") {
            console.warn("[XiaoLiangRH:probe] uploadSessionsInvalidated", detail);
        }
    } catch (error) {
        console.warn("[XiaoLiangRH] uploadSessionsInvalidated", error);
    }
    return true;
}

function resolveRpc(data) {
    if (!data || typeof data !== "object" || !("id" in data)) return false;
    const pending = state.pending.get(data.id);
    if (!pending) return false;

    state.pending.delete(data.id);
    state.progress.delete(data.id);
    if (data.error) {
        const error = new Error(data.error.message || "Bridge error");
        if (data.error.code != null) error.code = data.error.code;
        if (data.error.status != null) error.status = data.error.status;
        if (data.error.rawBody != null) error.rawBody = data.error.rawBody;
        if (data.error.originalMessage != null) error.originalMessage = data.error.originalMessage;
        pending.reject(error);
    } else pending.resolve(data.result);
    return true;
}

function onHostMessage(event) {
    const data = event?.data;
    if (!data || typeof data !== "object") return;
    if (deliverProgress(data)) return;
    if (deliverPhotoshopNotification(data)) return;
    if (deliverUploadSessionInvalidation(data)) return;
    resolveRpc(data);
}

const bootWindow = currentWindow();
if (bootWindow && typeof bootWindow.addEventListener === "function") {
    bootWindow.addEventListener("message", onHostMessage);
}

const call = (method, ...args) => invoke(method, ...args);

function buildSimpleCalls(methods) {
    return Object.fromEntries(Object.entries(methods).map(([name, method]) => [name, (...args) => call(method, ...args)]));
}

const localFileSystem = {
    ...buildSimpleCalls({
        getFolder: "storage.getFolder",
        getDataFolder: "storage.getDataFolder",
        getTemporaryFolder: "storage.getTemporaryFolder",
        getPluginFolder: "storage.getPluginFolder",
        getEntryForPersistentToken: "storage.getEntryForPersistentToken",
        createSessionTokenForFile: "storage.createSessionTokenForFile",
        folderGetEntries: "storage.folderGetEntries",
        folderGetEntriesBySessionToken: "storage.folderGetEntriesBySessionToken",
        folderGetEntry: "storage.folderGetEntry",
        folderCreateFile: "storage.folderCreateFile",
        folderCreateFolder: "storage.folderCreateFolder",
        fileRead: "storage.fileRead",
        fileDeleteInFolder: "storage.fileDeleteInFolder",
        fileDelete: "storage.fileDelete",
        readPluginFile: "storage.readPluginFile",
        getResultImageCacheInfo: "storage.getResultImageCacheInfo",
        openResultImageCacheFolder: "storage.openResultImageCacheFolder",
        openForgePresetFolder: "storage.openForgePresetFolder",
        openSoundFolder: "storage.openSoundFolder",
        clearResultImageCache: "storage.clearResultImageCache",
        saveTextFile: "storage.saveTextFile",
    }),
    getFileForOpening: (opts) => call("storage.getFileForOpening", opts?.types, opts?.allowAll === true),
    createPersistentToken: (folder) => call("storage.createPersistentToken", folder?.token ?? folder),
    fileReadInFolder: (folderToken, fileName, format = "binary") => call("storage.fileReadInFolder", folderToken, fileName, format),
    openTextFile: (types) => call("storage.openTextFile", types || ["json"]),
};

export const storage = {
    localFileSystem,
    formats: { binary: "binary", utf8: "utf8" },
    readSettings: () => call("storage.readSettings"),
    writeSettings: (content) => call("storage.writeSettings", content),
    migrateSettingsSecrets: () => call("storage.migrateSettingsSecrets"),
    writeSecureSettings: (bundle) => call("storage.writeSecureSettings", bundle),
    getManifestVersion: () => call("storage.getManifestVersion"),
    quarantineAndResetSettings: () => call("storage.quarantineAndResetSettings"),
};

function addPhotoshopNotificationListener(events, callback) {
    const listenerId = nextListenerId();
    state.notifications.set(listenerId, callback);
    call("ps.addNotificationListener", events, listenerId).catch(() => state.notifications.delete(listenerId));
    return {
        remove: () => {
            state.notifications.delete(listenerId);
            call("ps.removeNotificationListener", listenerId).catch(() => {});
        },
    };
}

const photoshopCommands = {
    ...buildSimpleCalls({
        openDocument: "ps.commandOpenDocument",
        placeFileToCanvas: "ps.commandPlaceFileToCanvas",
        placeToDocument: "ps.commandPlaceToDocument",
        placeFilesIntoNewGroup: "ps.commandPlaceFilesIntoNewGroup",
        placeFilesIntoNewGroupInDocument: "ps.commandPlaceFilesIntoNewGroupInDocument",
        psGaussianBlur: "ps.commandPsGaussianBlur",
        getSelectionBounds: "ps.getSelectionBounds",
        getActiveSelectionBounds: "ps.getActiveSelectionBounds",
        clearActiveSelection: "ps.clearActiveSelection",
        recordRhRunPlaceContext: "ps.rhRecordRunPlaceContext",
        applyTaskPlaceContext: "ps.applyTaskPlaceContext",
        cloneUploadSession: "ps.cloneUploadSession",
        upscaleRemoveGuides: "ps.upscaleRemoveGuides",
        upscaleAddGuides: "ps.upscaleAddGuides",
    }),
    upscaleBeginUpscale: (payload) => call("ps.upscaleBeginUpscale", typeof payload === "string" ? { groupName: payload } : payload),
};

export const photoshop = {
    action: {
        batchPlay: (actions, opts) => call("ps.batchPlay", actions, opts),
        addNotificationListener: addPhotoshopNotificationListener,
        removeNotificationListener: () => {},
    },
    core: {},
    app: {
        getActiveDocument: () => call("ps.app.activeDocument"),
    },
    imaging: {
        getLayerMask: (opts) => call("ps.imaging.getLayerMask", opts),
    },
    captureSelection: (mode, sizeOpts) => call("ps.captureSelection", mode, sizeOpts),
    commands: photoshopCommands,
    captureBoundsForPreviewInHost: (bounds, maxSize) => call("ps.captureBoundsForPreviewInHost", bounds, maxSize),
};

export const shell = buildSimpleCalls({
    openPath: "shell.openPath",
    openExternal: "shell.openExternal",
    openPluginFile: "shell.openPluginFile",
});

export function ensureHwMonitorRunning(force = false) {
    return call("hwMonitor.ensureRunning", force);
}

export function stopHwMonitorServer() {
    return call("hwMonitor.shutdown");
}

export function runtimeWriteLog(entries) {
    if (!hasHostEndpoint()) return Promise.resolve({ ok: false, skipped: "not_webview" });
    return call("runtime.writeLog", Array.isArray(entries) ? entries : []);
}

function bytesToBase64(bytes) {
    const parts = [];
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const chunk = bytes.subarray(offset, offset + chunkSize);
        parts.push(String.fromCharCode(...chunk));
    }
    return btoa(parts.join(""));
}

async function fetchDirect(url, opts = {}) {
    const timeoutRaw = Number(opts.timeoutMs);
    const controller = Number.isFinite(timeoutRaw) && timeoutRaw > 0 && typeof AbortController !== "undefined" ? new AbortController() : null;
    let timedOut = false;
    const timeoutId = controller ? setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, Math.max(1000, timeoutRaw)) : null;
    const parentSignal = opts.signal;
    const abortFromParent = () => controller?.abort();
    if (controller && parentSignal) {
        if (parentSignal.aborted) controller.abort();
        else parentSignal.addEventListener("abort", abortFromParent, { once: true });
    }
    try {
        const response = await fetch(url, {
            method: opts.method || "GET",
            headers: opts.headers || {},
            body: opts.body,
            ...((controller?.signal || parentSignal) ? { signal: controller?.signal || parentSignal } : {}),
        });
        if (opts.returnBinary) {
            const bytes = new Uint8Array(await response.arrayBuffer());
            return {
                ok: response.ok,
                status: response.status,
                statusText: response.statusText || "",
                bodyBase64: bytesToBase64(bytes),
                contentType: response.headers?.get?.("content-type") || "",
            };
        }
        return {
            ok: response.ok,
            status: response.status,
            statusText: response.statusText || "",
            body: await response.text(),
        };
    } catch (error) {
        if (error?.name === "AbortError") throw new Error(timedOut ? "请求超时" : "已取消");
        throw error;
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (parentSignal) parentSignal.removeEventListener("abort", abortFromParent);
    }
}

export function fetchDirectFromWebView(url, opts = {}) {
    return fetchDirect(url, opts);
}

export async function fetchProxy(url, opts = {}) {
    if (!hasHostEndpoint()) return fetchDirect(url, opts);
    const { method = "GET", headers = {}, body, returnBinary, timeoutMs } = opts;
    return call("network.fetch", url, { method, headers, body, returnBinary, timeoutMs });
}

export function fetchProxyCancellable(url, opts = {}) {
    const { method = "GET", headers = {}, body, returnBinary, timeoutMs } = opts;
    if (!hasHostEndpoint()) {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        return {
            requestId: 0,
            promise: fetchDirect(url, { method, headers, body, returnBinary, timeoutMs, signal: controller?.signal }),
            cancel: () => controller?.abort(),
        };
    }
    const { requestId, promise } = rpc("network.fetchCancellable", [url, { method, headers, body, returnBinary, timeoutMs }]);
    return {
        requestId,
        promise,
        cancel: () => call("network.fetchCancel", requestId).catch(() => {}),
    };
}

function safeFormFieldName(value) {
    return String(value || "file").trim() || "file";
}

function multipartHeaders(headers) {
    const copy = { ...(headers || {}) };
    delete copy["Content-Type"];
    delete copy["content-type"];
    return copy;
}

function appendTextFields(formData, fields) {
    for (const [key, value] of Object.entries(fields || {})) {
        if (value != null) formData.append(key, String(value));
    }
}

function appendBase64Blob(formData, part) {
    if (!part?.base64) return;
    const binary = atob(String(part.base64 || ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    formData.append(part.field, new Blob([bytes], { type: part.mimeType }), part.fileName);
}

function normalizeUploadPart(part) {
    return {
        field: safeFormFieldName(part?.field),
        base64: String(part?.base64 || "").trim(),
        fileName: String(part?.fileName || "image.png").trim() || "image.png",
        mimeType: String(part?.mimeType || "image/png").trim() || "image/png",
    };
}

async function postMultipartDirect(url, fields, files, headers, timeoutMs, parentSignal) {
    if (parentSignal?.aborted) return { ok: false, status: 0, statusText: "已取消", body: "" };
    const formData = new FormData();
    appendTextFields(formData, fields);
    for (const part of files) appendBase64Blob(formData, part);
    const parsedTimeout = Number(timeoutMs);
    const effectiveTimeout = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? Math.max(1000, parsedTimeout) : 0;
    const controller = effectiveTimeout > 0 && typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), effectiveTimeout) : null;
    const abortFromParent = () => controller?.abort();
    const signal = controller?.signal || parentSignal;
    if (controller && parentSignal) parentSignal.addEventListener("abort", abortFromParent, { once: true });
    try {
        const fetchOpts = { method: "POST", body: formData, headers: multipartHeaders(headers) };
        if (signal) fetchOpts.signal = signal;
        const response = await fetch(url, fetchOpts);
        const body = await response.text();
        if (signal?.aborted) throw Object.assign(new Error("已取消"), { name: "AbortError" });
        return { ok: response.ok, status: response.status, statusText: response.statusText || "", body };
    } catch (error) {
        const aborted = error?.name === "AbortError";
        return {
            ok: false,
            status: 0,
            statusText: parentSignal?.aborted ? "已取消"
                : aborted && effectiveTimeout > 0 ? `上传超时（${Math.round(effectiveTimeout / 1000)}秒）` : (error?.message || String(error)),
            body: "",
        };
    } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (controller && parentSignal) parentSignal.removeEventListener("abort", abortFromParent);
    }
}

export function fetchProxyFormData(
    url,
    formFields,
    fileBase64,
    fileName = "image.png",
    mimeType = "image/png",
    extraHeaders,
    fileFieldName,
    timeoutMs,
    signal
) {
    const filePart = normalizeUploadPart({ field: fileFieldName, base64: fileBase64, fileName, mimeType });
    if (!hasHostEndpoint()) return postMultipartDirect(url, formFields || {}, [filePart], extraHeaders || {}, timeoutMs, signal);
    return call("network.fetchFormData", url, formFields || {}, fileBase64, fileName, mimeType, extraHeaders || {}, filePart.field, timeoutMs);
}

export function fetchProxyFormDataMultiFiles(url, formFields, fileParts, extraHeaders, timeoutMs) {
    const parts = (Array.isArray(fileParts) ? fileParts : []).map(normalizeUploadPart).filter((part) => part.base64);
    if (!hasHostEndpoint()) return postMultipartDirect(url, formFields || {}, parts, extraHeaders || {}, timeoutMs);
    return call("network.fetchFormDataMultiFiles", url, formFields || {}, parts, extraHeaders || {}, timeoutMs);
}

export function fetchProxyFormDataFromUploadSession(
    url,
    formFields,
    uploadSessionId,
    fileName = "image.png",
    mimeType = "image/png",
    extraHeaders,
    fileFieldName,
    timeoutMs
) {
    if (!hasHostEndpoint()) return Promise.reject(unavailableError("fetchProxyFormDataFromUploadSession"));
    return call(
        "network.fetchFormDataFromUploadSession",
        url,
        formFields || {},
        uploadSessionId,
        fileName,
        mimeType,
        extraHeaders || {},
        safeFormFieldName(fileFieldName),
        timeoutMs
    );
}

export function rhUploadBinaryInHost(payload) {
    return call("runninghub.uploadBinary", payload || {});
}

export function xiaoliangRhPutUploadSessionFromRawBase64(payload) {
    return call("xiaoliangRh.putUploadSessionFromRawBase64", payload || {});
}

export function xiaoliangRhPeekUploadSessionRawBase64(uploadSessionId) {
    return call("xiaoliangRh.peekUploadSessionRawBase64", String(uploadSessionId || "").trim());
}

export function xiaoliangRhProbeUploadSession(uploadSessionId) {
    return call("xiaoliangRh.probeUploadSession", String(uploadSessionId || "").trim());
}

export function xiaoliangRhReleaseUploadSession(uploadSessionId) {
    const id = String(uploadSessionId || "").trim();
    return id ? call("xiaoliangRh.releaseUploadSession", id) : Promise.resolve();
}

export function xiaoliangRhPickImageFileToUploadSession(payload = {}) {
    return call("xiaoliangRh.pickImageFileToUploadSession", payload || {});
}

function rpcWithSinglePayload(method, payload, onProgress) {
    return rpc(method, [payload || {}], onProgress);
}

export function downloadAndSaveImageInHost(payload, onProgress) {
    if (!hasHostEndpoint()) return Promise.reject(unavailableError("downloadAndSaveImageInHost"));
    return rpcWithSinglePayload("network.downloadAndSave", payload, onProgress).promise;
}

export function runRunningHubAiAppInHost(payload, onProgress) {
    if (!hasHostEndpoint()) {
        return { requestId: 0, promise: Promise.reject(unavailableError("runRunningHubAiAppInHost")) };
    }
    const { requestId, promise } = rpcWithSinglePayload("runninghub.runAiApp", payload, onProgress);
    return { requestId, promise };
}

export function cancelRunningHubAiAppRequest(requestId) {
    if (state.pending.get(requestId)?.method !== "runninghub.runAiApp") return Promise.resolve({ ok: true });
    // Release the original RPC and its progress listener even if host cleanup never replies.
    resolveRpc({ id: requestId, result: { success: false, cancelled: true, message: "已取消" } });
    return call("runninghub.runAiAppCancel", requestId);
}

export function subscribeUxProgress(requestId, fn) {
    if (requestId == null || typeof fn !== "function") return () => {};
    state.progress.set(requestId, fn);
    return () => state.progress.delete(requestId);
}

export const isInWebView = hasHostEndpoint;
