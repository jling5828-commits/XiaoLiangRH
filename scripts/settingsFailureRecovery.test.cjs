/* eslint-env node */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const rules = require("../src/bridge/secureSettingsRules.js");

const hostSource = fs.readFileSync(path.resolve(__dirname, "../plugin/host/bridgeHandlers.js"), "utf8");
const hostSettings = hostSource.slice(hostSource.indexOf("async function xiaoliangRhDataFolderSettingsFile("),
    hostSource.indexOf("function xiaoliangRhBuildFetchTimeout("));
const uiSource = fs.readFileSync(path.resolve(__dirname, "../src/bridge/persistentStorage.js"), "utf8")
    .replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");

function hostFixture(options = {}) {
    const data = new Map();
    if (options.raw !== undefined) data.set("settings.json", options.raw);
    let secureValue = options.secureValue;
    const writes = [];
    const entry = (name) => ({
        name, isFile: true,
        async read() {
            if (options.readError && name === "settings.json") throw new Error("file busy");
            if (options.badBackup && name.startsWith("settings.corrupt.")) return "partial";
            return data.get(name);
        },
        async write(value) { data.set(name, value); writes.push(name); },
    });
    const dataFolder = {
        async getEntry(name) {
            if (options.lookupError || !data.has(name)) throw new Error("entry unavailable");
            return entry(name);
        },
        async getEntries() {
            if (options.listError) throw new Error("list unavailable");
            return [...data.keys()].map(entry);
        },
        async createFile(name) {
            if (options.full && name.startsWith("settings.corrupt.")) throw new Error("disk full");
            return entry(name);
        },
    };
    const secureStorage = {
        async getItem() { return secureValue; },
        async setItem(_key, value) { writes.push("secure"); secureValue = value; },
    };
    const api = vm.runInNewContext(hostSettings + '\n({read: xiaoliangRhReadSettingsTextOrNull, migrate: xiaoliangRhMigrateSettingsSecrets, quarantine: xiaoliangRhQuarantineSettingsAndReset})',
        { ...rules, fs: { getDataFolder: async () => dataFolder }, formats: { utf8: "utf8" }, secureStorage, TextDecoder });
    return { api, data, writes };
}

test("first use is distinct from settings read/lookup failures", async () => {
    assert.equal(await hostFixture().api.read(), null);
    for (const failure of [{ readError: true }, { lookupError: true }, { lookupError: true, listError: true }]) {
        const f = hostFixture({ raw: '{"mode":"kept"}', ...failure });
        await assert.rejects(f.api.read());
        assert.equal((await f.api.migrate()).ok, false);
        assert.deepEqual(f.writes, []);
    }
});

test("broken secure settings must not be silently replaced by an empty bundle", async () => {
    for (const secureValue of ["{", "null", "[]", '{"version":100,"values":{},"thirdProviderKeys":{}}']) {
        const f = hostFixture({ raw: '{"mode":"kept"}', secureValue });
        assert.equal((await f.api.migrate()).ok, false);
        assert.deepEqual(f.writes, []);
    }
});

test("a corrupt config is only cleared after a verified backup; a repaired config is not reset", async () => {
    const raw = '{"mode":';
    for (const failure of [{ full: true }, { badBackup: true }, { readError: true }]) {
        const f = hostFixture({ raw, ...failure });
        assert.equal((await f.api.quarantine()).ok, false);
        assert.equal(f.data.get("settings.json"), raw);
    }
    const valid = hostFixture({ raw: '{"mode":"kept"}' });
    assert.equal((await valid.api.quarantine()).ok, false);
    assert.deepEqual(valid.writes, []);
    const f = hostFixture({ raw });
    const result = await f.api.quarantine();
    assert.equal(result.ok, true);
    assert.equal(result.backupWritten, true);
    assert.equal(f.data.get("settings.json"), "{}");
    assert.ok([...f.data.entries()].some(([name, text]) => name.startsWith("settings.corrupt.") && text === raw));
});

function uiFixture(raw, quarantine) {
    let written = 0;
    const storage = {
        async migrateSettingsSecrets() { return { ok: true, available: true, bundle: rules.normalizeSecureSettingsBundle() }; },
        async readSettings() { return raw; },
        quarantineAndResetSettings: quarantine,
        async writeSettings() { written++; return { ok: true }; },
        async writeSecureSettings() { written++; return { ok: true }; },
    };
    const api = vm.runInNewContext(uiSource + "\n({readSettingsOnce, createPersistentStorage})", {
        storage, require: () => rules, isInWebView: () => true,
        console: { warn() {}, info() {} }, setTimeout, clearTimeout,
    });
    return { ...api, written: () => written };
}

test("WebView cannot flush a blank cache after a failed quarantine or invalid storage reply", async () => {
    for (const [raw, quarantine] of [
        ["{", async () => ({ ok: false })],
        ["[]", async () => { throw new Error("not writable"); }],
        [undefined, async () => ({ ok: true })],
    ]) {
        const f = uiFixture(raw, quarantine);
        assert.equal(await f.readSettingsOnce(), false);
        assert.equal(await f.createPersistentStorage().flush(), false);
        assert.equal(f.written(), 0);
    }
});
