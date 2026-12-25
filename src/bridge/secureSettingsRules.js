const SECURE_SETTINGS_BUNDLE_VERSION = 1;
const SECURE_SETTINGS_STORAGE_KEY = "xiaoliang-rh.settings-secrets.v1";
const THIRD_PROVIDER_SETTINGS_KEY = "banana_third_providers";
const SECURE_SIMPLE_SETTINGS_KEYS = Object.freeze([
    "banana_aji_api_key",
    "banana_grs_api_key",
    "banana_third_api_key",
    "rh_api_key",
    "rh_api_key_consumer",
    "rh_api_key_enterprise",
    "rh_api_key_ai_consumer",
    "rh_api_key_ai_enterprise",
    "mj_ttapi_key",
]);

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
}

function nonEmptySecret(value) {
    const raw = typeof value === "string" ? value : String(value ?? "");
    if (!raw.trim()) return "";
    try {
        const parsed = JSON.parse(raw);
        if (typeof parsed === "string" && !parsed.trim()) return "";
    } catch (_) {
        // RunningHub keys are stored as raw strings rather than JSON strings.
    }
    return raw;
}

function normalizeSecureSettingsBundle(value) {
    const source = isPlainObject(value) ? value : {};
    const sourceValues = isPlainObject(source.values) ? source.values : {};
    const sourceProviderKeys = isPlainObject(source.thirdProviderKeys) ? source.thirdProviderKeys : {};
    const values = {};
    const thirdProviderKeys = {};

    for (const key of SECURE_SIMPLE_SETTINGS_KEYS) {
        const secret = hasOwn(sourceValues, key) ? nonEmptySecret(sourceValues[key]) : "";
        if (secret) values[key] = secret;
    }
    for (const [id, value] of Object.entries(sourceProviderKeys)) {
        const providerId = String(id || "").trim();
        const secret = nonEmptySecret(value);
        if (providerId && secret) thirdProviderKeys[providerId] = secret;
    }
    return { version: SECURE_SETTINGS_BUNDLE_VERSION, values, thirdProviderKeys };
}

function parseProviderSetting(value) {
    if (Array.isArray(value)) return { list: value, serialized: false };
    if (typeof value !== "string") return null;
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? { list: parsed, serialized: true } : null;
    } catch (_) {
        return null;
    }
}

function encodeProviderSetting(parsed, list) {
    return parsed.serialized ? JSON.stringify(list) : list;
}

function rehydrateSecureSettings(settings, bundleInput) {
    const output = isPlainObject(settings) ? { ...settings } : {};
    const bundle = normalizeSecureSettingsBundle(bundleInput);

    for (const key of SECURE_SIMPLE_SETTINGS_KEYS) {
        if (!nonEmptySecret(output[key]) && hasOwn(bundle.values, key)) output[key] = bundle.values[key];
    }

    const parsed = parseProviderSetting(output[THIRD_PROVIDER_SETTINGS_KEY]);
    if (parsed) {
        const list = parsed.list.map((item) => {
            if (!isPlainObject(item) || nonEmptySecret(item.apiKey)) return item;
            const id = String(item.id || "").trim();
            return id && hasOwn(bundle.thirdProviderKeys, id)
                ? { ...item, apiKey: bundle.thirdProviderKeys[id] }
                : item;
        });
        output[THIRD_PROVIDER_SETTINGS_KEY] = encodeProviderSetting(parsed, list);
    }
    return output;
}

function splitSecureSettings(settings) {
    const output = isPlainObject(settings) ? { ...settings } : {};
    const values = {};
    const thirdProviderKeys = {};

    for (const key of SECURE_SIMPLE_SETTINGS_KEYS) {
        if (hasOwn(output, key)) {
            const secret = nonEmptySecret(output[key]);
            if (secret) values[key] = secret;
            delete output[key];
        }
    }

    const parsed = parseProviderSetting(output[THIRD_PROVIDER_SETTINGS_KEY]);
    if (parsed) {
        const list = parsed.list.map((item) => {
            if (!isPlainObject(item)) return item;
            const id = String(item.id || "").trim();
            const secret = hasOwn(item, "apiKey") ? nonEmptySecret(item.apiKey) : "";
            if (id && secret) thirdProviderKeys[id] = secret;
            const sanitized = { ...item };
            delete sanitized.apiKey;
            return sanitized;
        });
        output[THIRD_PROVIDER_SETTINGS_KEY] = encodeProviderSetting(parsed, list);
    }

    return {
        settings: output,
        bundle: normalizeSecureSettingsBundle({
            version: SECURE_SETTINGS_BUNDLE_VERSION,
            values,
            thirdProviderKeys,
        }),
    };
}

function migrateSecureSettings(settings, existingBundle) {
    return splitSecureSettings(rehydrateSecureSettings(settings, existingBundle));
}

module.exports = {
    SECURE_SETTINGS_BUNDLE_VERSION,
    SECURE_SETTINGS_STORAGE_KEY,
    SECURE_SIMPLE_SETTINGS_KEYS,
    THIRD_PROVIDER_SETTINGS_KEY,
    migrateSecureSettings,
    normalizeSecureSettingsBundle,
    rehydrateSecureSettings,
    splitSecureSettings,
};
