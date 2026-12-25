const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const guideRules = require(path.join(root, "src/banana/bananaPromptGuideRules.js"));

function makeFolder(name, nativePath) {
    const entries = new Map();
    const folder = {
        name,
        nativePath,
        isFile: false,
        entries,
        async getEntries() {
            return [...entries.values()];
        },
        async getEntry(entryName) {
            if (!entries.has(entryName)) throw new Error(`Missing entry: ${entryName}`);
            return entries.get(entryName);
        },
        async createFolder(entryName) {
            const child = makeFolder(entryName, `${nativePath}/${entryName}`);
            entries.set(entryName, child);
            return child;
        },
        async createFile(entryName) {
            const file = makeFile(entryName, "", entries);
            entries.set(entryName, file);
            return file;
        },
    };
    return folder;
}

function makeFile(name, content, entries) {
    return {
        name,
        isFile: true,
        dateModifiedMs: 1,
        content,
        async read() {
            return new TextEncoder().encode(this.content).buffer;
        },
        async write(nextContent) {
            this.content = String(nextContent);
        },
        async delete() {
            entries.delete(name);
        },
    };
}

function addTextFile(folder, name, content) {
    const file = makeFile(name, content, folder.entries);
    folder.entries.set(name, file);
    return file;
}

function loadPromptGuidesModule({ pickedFile }) {
    const dataFolder = makeFolder("PluginData", "C:/PluginData");
    const replacementFolder = makeFolder("prompt_guides", "C:/PluginData/prompt_guides");
    dataFolder.entries.set("prompt_guides", replacementFolder);

    const pluginFolder = makeFolder("plugin", "C:/Plugin");
    const bundledFolder = makeFolder("prompt_guides", "C:/Plugin/prompt_guides");
    pluginFolder.entries.set("prompt_guides", bundledFolder);

    const uxp = {
        storage: {
            formats: { binary: "binary", utf8: "utf8" },
            localFileSystem: {
                getDataFolder: async () => dataFolder,
                getPluginFolder: async () => pluginFolder,
                getFileForOpening: async () => pickedFile,
            },
        },
        shell: { openPath: async () => {} },
    };

    const source = fs
        .readFileSync(path.join(root, "src/banana/bananaPromptGuides.js"), "utf8")
        .replace(/\bexport\s+/g, "");
    const context = {
        Array,
        ArrayBuffer,
        Boolean,
        console,
        Error,
        Map,
        Number,
        Object,
        Promise,
        Set,
        String,
        TextDecoder,
        TextEncoder,
        Uint8Array,
        require(id) {
            if (id === "uxp") return uxp;
            if (id === "./bananaPromptGuideRules.js") return guideRules;
            throw new Error(`Unexpected require: ${id}`);
        },
    };
    vm.createContext(context);
    vm.runInContext(
        `${source}\n;globalThis.__testExports = { replaceBananaPromptGuide, listBananaPromptGuides };`,
        context
    );
    return { ...context.__testExports, replacementFolder, bundledFolder };
}

async function run() {
    const pickedEntries = new Map();
    const pickedFile = makeFile("我的规范.prompt", "新的提示词规范", pickedEntries);
    const loaded = loadPromptGuidesModule({ pickedFile });
    addTextFile(loaded.replacementFolder, "旧规范.md", "旧内容");

    const result = await loaded.replaceBananaPromptGuide();
    assert.deepStrictEqual({ ...result }, { name: "我的规范.prompt" });
    assert.deepStrictEqual([...loaded.replacementFolder.entries.keys()], ["我的规范.prompt"]);
    assert.strictEqual(loaded.replacementFolder.entries.get("我的规范.prompt").content, "新的提示词规范");
    assert.deepStrictEqual(
        (await loaded.listBananaPromptGuides()).map((item) => item.name),
        ["我的规范.prompt"]
    );

    const cancelled = loadPromptGuidesModule({ pickedFile: null });
    addTextFile(cancelled.replacementFolder, "保留规范.md", "保留内容");
    assert.strictEqual(await cancelled.replaceBananaPromptGuide(), null);
    assert.deepStrictEqual([...cancelled.replacementFolder.entries.keys()], ["保留规范.md"]);

    const bundled = loadPromptGuidesModule({ pickedFile: null });
    addTextFile(bundled.bundledFolder, "内置规范.md", "内置内容");
    assert.deepStrictEqual(
        (await bundled.listBananaPromptGuides()).map((item) => item.name),
        ["内置规范.md"]
    );

    const invalidPickedFile = {
        name: "图片.prompt",
        read: async () => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x00]).buffer,
    };
    const invalid = loadPromptGuidesModule({ pickedFile: invalidPickedFile });
    addTextFile(invalid.replacementFolder, "原规范.md", "原内容");
    await assert.rejects(() => invalid.replaceBananaPromptGuide(), /不是可读取的普通文本文件/);
    assert.deepStrictEqual([...invalid.replacementFolder.entries.keys()], ["原规范.md"]);

    const uiSource = fs.readFileSync(path.join(root, "src/banana/BananaShell.jsx"), "utf8");
    const bridgeSource = fs.readFileSync(path.join(root, "src/bridge/uxpBridge.js"), "utf8");
    const hostStorageSource = fs.readFileSync(path.join(root, "plugin/host/xiaoliangRhStorageBridgeHost.js"), "utf8");
    assert.match(uiSource, /"替换提示词规范文件"/);
    assert.doesNotMatch(uiSource, />导入提示词规范文件<\/button>/);
    assert.doesNotMatch(bridgeSource, /writePluginTextFile/);
    assert.doesNotMatch(hostStorageSource, /writePluginTextFile/);

    console.log("PASS replacing a prompt guide removes the old guide and activates the new text file");
    console.log("PASS cancelling prompt guide replacement leaves the current guide unchanged");
    console.log("PASS bundled guides remain active until a valid replacement is saved");
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
