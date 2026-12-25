const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
    SECURE_SIMPLE_SETTINGS_KEYS,
    migrateSecureSettings,
    rehydrateSecureSettings,
    splitSecureSettings,
} = require("../src/bridge/secureSettingsRules.js");

const settings = {
    banana_aji_api_key: JSON.stringify("AJI_TEST_KEY"),
    banana_grs_api_key: JSON.stringify("GRS_TEST_KEY"),
    banana_third_api_key: JSON.stringify("THIRD_TEST_KEY"),
    rh_api_key: "RH_TEST_KEY",
    rh_api_key_consumer: "RH_CONSUMER_TEST_KEY",
    rh_api_key_enterprise: "RH_ENTERPRISE_TEST_KEY",
    rh_api_key_ai_consumer: "RH_AI_CONSUMER_TEST_KEY",
    rh_api_key_ai_enterprise: "RH_AI_ENTERPRISE_TEST_KEY",
    banana_third_providers: JSON.stringify([
        { id: "provider-a", name: "A", baseUrl: "https://a.example", apiKey: "PROVIDER_A_TEST_KEY" },
        { id: "provider-b", name: "B", baseUrl: "https://b.example", apiKey: "" },
    ]),
    harmless_setting: "kept",
};

const migrated = migrateSecureSettings(settings, { version: 1, values: {}, thirdProviderKeys: {} });
for (const key of SECURE_SIMPLE_SETTINGS_KEYS) {
    assert.strictEqual(Object.prototype.hasOwnProperty.call(migrated.settings, key), false, `${key} must leave settings.json`);
}
assert.strictEqual(migrated.settings.harmless_setting, "kept");
assert.deepStrictEqual(
    JSON.parse(migrated.settings.banana_third_providers),
    [
        { id: "provider-a", name: "A", baseUrl: "https://a.example" },
        { id: "provider-b", name: "B", baseUrl: "https://b.example" },
    ]
);
assert.strictEqual(migrated.bundle.thirdProviderKeys["provider-a"], "PROVIDER_A_TEST_KEY");

const restored = rehydrateSecureSettings(migrated.settings, migrated.bundle);
assert.strictEqual(restored.rh_api_key, "RH_TEST_KEY");
assert.strictEqual(restored.rh_api_key_ai_consumer, "RH_AI_CONSUMER_TEST_KEY");
assert.strictEqual(restored.rh_api_key_ai_enterprise, "RH_AI_ENTERPRISE_TEST_KEY");
assert.strictEqual(JSON.parse(restored.banana_aji_api_key), "AJI_TEST_KEY");
assert.strictEqual(JSON.parse(restored.banana_third_providers)[0].apiKey, "PROVIDER_A_TEST_KEY");

delete restored.rh_api_key;
const providers = JSON.parse(restored.banana_third_providers);
providers[0].apiKey = "PROVIDER_A_UPDATED_KEY";
restored.banana_third_providers = JSON.stringify(providers);
const updated = splitSecureSettings(restored);
assert.strictEqual(updated.bundle.values.rh_api_key, undefined, "removed keys must also leave secure storage");
assert.strictEqual(updated.bundle.thirdProviderKeys["provider-a"], "PROVIDER_A_UPDATED_KEY");
assert.doesNotMatch(JSON.stringify(updated.settings), /_TEST_KEY|_UPDATED_KEY/);

const persistentSource = fs.readFileSync(path.join(__dirname, "../src/bridge/persistentStorage.js"), "utf8");
assert.ok(
    persistentSource.indexOf("migrateSettingsSecrets") < persistentSource.indexOf("setCacheFromSettings"),
    "secure migration must run before settings are exposed to React"
);
assert.match(persistentSource, /writeSecureSettings[\s\S]*?writeSettings/);

const hostSource = fs.readFileSync(path.join(__dirname, "../plugin/host/bridgeHandlers.js"), "utf8");
assert.match(hostSource, /storage\.migrateSettingsSecrets/);
assert.match(hostSource, /storage\.writeSecureSettings/);
assert.match(hostSource, /secureStorage/);

console.log("PASS settings secrets migrate out of plaintext JSON and rehydrate in memory");
console.log("PASS secure storage is verified before sanitized settings are written");
