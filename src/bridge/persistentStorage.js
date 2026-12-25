import { isInWebView, storage } from "./uxpBridge.js";
const {
    normalizeSecureSettingsBundle,
    rehydrateSecureSettings,
    splitSecureSettings,
} = require("./secureSettingsRules.js");

const SAVE_DELAY_MS = 300;
const RETRY_DELAY_MS = 700;
const BRIDGE_TIMEOUT_MS = 3500;
const BRIDGE_POLL_MS = 60;
const MAX_BRIDGE_ATTEMPTS = 3;
const READ_RETRY_DELAYS = [0, 80, 160, 320, 640];
const VOLATILE_UPLOAD_STORAGE_KEYS = [
    "rh_pending_uploads",
    "com" + "fy_pending_uploads",
    "ba" + "nana_pending_upload",
    "ba" + "nana_multi_uploads",
];

const state = {
    cache: {},
    loaded: false,
    secureInitialized: false,
    secureAvailable: false,
    secureBundle: normalizeSecureSettingsBundle(),
    saveTimer: null,
    retryTimer: null,
    writePromise: null,
    writeDirty: false,
};

function bridgeAvailable() {
    return typeof window !== "undefined" && !!window.uxpHost && typeof window.uxpHost.postMessage === "function";
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isSettingsObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function initializeSecureSettings() {
    if (state.secureInitialized) return;
    const result = await storage.migrateSettingsSecrets();
    if (result?.ok === true && result?.available === true) {
        state.secureInitialized = true;
        state.secureAvailable = true;
        state.secureBundle = normalizeSecureSettingsBundle(result.bundle);
        return;
    }
    if (result?.ok === true && result?.available === false) {
        state.secureInitialized = true;
        state.secureAvailable = false;
        state.secureBundle = normalizeSecureSettingsBundle();
        console.warn("[persistentStorage] UXP 安全存储不可用，已保留原 settings.json，未迁移密钥。");
        return;
    }
    state.secureInitialized = false;
    state.secureAvailable = false;
    throw new Error(result?.error || "UXP 安全存储初始化失败");
}

function setCacheFromSettings(value) {
    const settings = isSettingsObject(value) ? value : {};
    state.cache = state.secureAvailable
        ? rehydrateSecureSettings(settings, state.secureBundle)
        : settings;
    state.loaded = true;
}

async function quarantineSettings(reason) {
    const result = await storage.quarantineAndResetSettings();
    if (!result?.ok || !result.backupWritten) throw new Error(result?.error || "配置隔离未完成，已阻止覆盖");
    console.info(`[persistentStorage] 已隔离损坏的 settings.json（${reason}）。`);
}

async function waitForBridge(timeoutMs = BRIDGE_TIMEOUT_MS) {
    if (bridgeAvailable()) return true;
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        await sleep(BRIDGE_POLL_MS);
        if (bridgeAvailable()) return true;
    }
    return bridgeAvailable();
}

async function writeCacheOnce() {
    if (!isInWebView()) return false;
    if (!state.loaded) {
        console.warn("[persistentStorage] 设置尚未加载完成，已跳过写入 settings.json。");
        return false;
    }
    try {
        const snapshot = { ...state.cache };
        let settingsToWrite = snapshot;
        if (state.secureAvailable) {
            const split = splitSecureSettings(snapshot);
            const secureResult = await storage.writeSecureSettings(split.bundle);
            if (!secureResult?.ok) throw new Error(secureResult?.error || "安全存储写入失败");
            state.secureBundle = split.bundle;
            settingsToWrite = split.settings;
        }
        const result = await storage.writeSettings(JSON.stringify(settingsToWrite));
        if (result?.ok === false) throw new Error(result.error || "写入设置失败");
        return true;
    } catch (error) {
        console.warn("[persistentStorage] writeSettings 失败:", error?.message || error);
        return false;
    }
}

function writeCacheNow() {
    if (state.writePromise) {
        state.writeDirty = true;
        return state.writePromise;
    }
    state.writePromise = (async () => {
        let lastOk = true;
        try {
            do {
                state.writeDirty = false;
                lastOk = await writeCacheOnce();
            } while (state.writeDirty);
            return lastOk;
        } finally {
            state.writePromise = null;
        }
    })();
    return state.writePromise;
}

function queueSave() {
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
        state.saveTimer = null;
        writeCacheNow()
            .then((ok) => {
                if (ok || state.retryTimer) return;
                state.retryTimer = setTimeout(() => {
                    state.retryTimer = null;
                    writeCacheNow().catch((error) => console.warn("[persistentStorage] 重试保存失败:", error?.message || error));
                }, RETRY_DELAY_MS);
            })
            .catch((error) => console.warn("[persistentStorage] 保存失败:", error?.message || error));
    }, SAVE_DELAY_MS);
}

function dropVolatileUploadState() {
    let changed = false;
    for (const key of VOLATILE_UPLOAD_STORAGE_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(state.cache, key)) continue;
        delete state.cache[key];
        changed = true;
    }
    if (changed) queueSave();
    return changed;
}

function flushNow() {
    if (state.saveTimer) {
        clearTimeout(state.saveTimer);
        state.saveTimer = null;
    }
    return writeCacheNow();
}

async function readSettingsOnce() {
    if (!isInWebView()) return false;
    try {
        await initializeSecureSettings();
        const raw = await storage.readSettings();
        if (raw === null) {
            setCacheFromSettings({});
            console.info("[persistentStorage] 未读取到 settings.json，按首次启动处理。");
            return true;
        }
        if (typeof raw !== "string") throw new Error("readSettings 返回无效内容，已阻止覆盖");
        const text = raw.replace(/^\uFEFF/, "").trim();
        if (!text) {
            setCacheFromSettings({});
            console.info("[persistentStorage] settings.json 为空，已使用空配置。");
            return true;
        }
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch {
            await quarantineSettings("JSON 解析失败");
            setCacheFromSettings({});
            return true;
        }
        if (!isSettingsObject(parsed)) {
            await quarantineSettings("根节点非普通对象");
            setCacheFromSettings({});
            return true;
        }
        setCacheFromSettings(parsed);
        if (dropVolatileUploadState()) {
            console.info("[persistentStorage] dropped volatile upload state from settings.json");
        }
        console.info(`[persistentStorage] 已加载 ${Object.keys(state.cache).length} 个设置键。`);
        return true;
    } catch (error) {
        console.warn("[persistentStorage] 读取设置失败:", error?.message || error);
        return false;
    }
}

async function readSettingsWithRetry(delays = READ_RETRY_DELAYS) {
    const startedAt = Date.now();
    for (let index = 0; index < delays.length; index += 1) {
        if (delays[index] > 0) await sleep(delays[index]);
        if (await readSettingsOnce()) {
            console.info(`[persistentStorage] settings.json 加载成功（尝试 ${index + 1}/${delays.length}，耗时 ${Date.now() - startedAt}ms）`);
            return true;
        }
    }
    console.warn(`[persistentStorage] settings.json 加载失败（已重试 ${delays.length} 次，耗时 ${Date.now() - startedAt}ms）`);
    return false;
}

function bindLifecycleFlush() {
    if (typeof window === "undefined" || window.__xlrh_persistentFlushBound) return;
    window.__xlrh_persistentFlushBound = true;
    const save = () => flushNow().catch((error) => console.warn("[persistentStorage] 关闭前保存失败:", error?.message || error));
    window.addEventListener("pagehide", save);
    window.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") save();
    });
}

export function setShrinkPersistBypass() {}

export function unlockPersistentStorageWrites() {}

export function createPersistentStorage() {
    bindLifecycleFlush();
    return {
        getItem(key) {
            return Object.prototype.hasOwnProperty.call(state.cache, key) ? state.cache[key] : null;
        },
        setItem(key, value) {
            const next = String(value);
            if (Object.prototype.hasOwnProperty.call(state.cache, key) && state.cache[key] === next) return;
            state.cache[key] = next;
            queueSave();
        },
        removeItem(key) {
            if (!Object.prototype.hasOwnProperty.call(state.cache, key)) return;
            delete state.cache[key];
            queueSave();
        },
        clear() {
            state.cache = {};
            queueSave();
        },
        get length() {
            return Object.keys(state.cache).length;
        },
        key(index) {
            return Object.keys(state.cache)[index] ?? null;
        },
        flush() {
            bindLifecycleFlush();
            return flushNow();
        },
    };
}

export async function initPersistentStorage() {
    if (state.loaded) return;
    const ok = await readSettingsWithRetry();
    if (!ok) {
        throw new Error("[persistentStorage] 初始化失败：无法安全加载 settings.json（已停止启动以避免覆盖本地数据）");
    }
}

export async function ensureStorageReady() {
    if (typeof window === "undefined") return;
    if (!window.__xlrh_usingPersistentStorage) return;
    if (state.loaded) return;

    let ready = bridgeAvailable();
    for (let attempt = 0; attempt < MAX_BRIDGE_ATTEMPTS && !ready; attempt += 1) {
        ready = await waitForBridge();
        if (!ready) console.warn(`[persistentStorage] uxpHost 未就绪（${attempt + 1}/${MAX_BRIDGE_ATTEMPTS}），继续等待...`);
    }
    if (!ready) {
        throw new Error(`[persistentStorage] uxpHost 在 ${MAX_BRIDGE_ATTEMPTS} 次等待后仍未就绪，已阻止启动以避免覆盖本地数据`);
    }

    window.__xlrh_storageBridgeReady = true;
    await initPersistentStorage();
}
