/* eslint-env node */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { syncPlugin, assertWithinRoot } = require("./sync-ps-plugin.cjs");

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "xlrh-sync-test-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const projectRoot = path.join(root, "project");
    const plugins = path.join(root, "Photoshop", "Plug-ins");
    const dist = path.join(projectRoot, "dist");
    const target = path.join(plugins, "XiaoLiangRH-2.4.5");
    fs.mkdirSync(dist, { recursive: true });
    fs.mkdirSync(plugins, { recursive: true });
    const json = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
    json(path.join(projectRoot, "package.json"), { version: "2.4.5" });
    json(path.join(dist, "manifest.json"), { id: "XiaoLiangRH", version: "2.4.5" });
    fs.writeFileSync(path.join(dist, "app.js"), "new bundle");
    const installOld = () => {
        fs.mkdirSync(target);
        fs.writeFileSync(path.join(target, "app.js"), "old bundle");
    };
    return { root, projectRoot, plugins, dist, target, json, installOld,
        sync: () => syncPlugin({ projectRoot, roots: [plugins], log: () => {} }) };
}

test("installs the package version and leaves unversioned/other versions untouched", (t) => {
    const f = fixture(t);
    for (const name of ["XiaoLiangRH", "XiaoLiangRH-2.4.4"]) {
        fs.mkdirSync(path.join(f.plugins, name));
        fs.writeFileSync(path.join(f.plugins, name, "keep.txt"), name);
    }
    assert.deepEqual(f.sync(), { target: fs.realpathSync(f.target), backup: null });
    assert.equal(fs.readFileSync(path.join(f.target, "app.js"), "utf8"), "new bundle");
    for (const name of ["XiaoLiangRH", "XiaoLiangRH-2.4.4"]) {
        assert.equal(fs.readFileSync(path.join(f.plugins, name, "keep.txt"), "utf8"), name);
    }
});

test("preserves prior contents in a unique rollback backup outside Plug-ins", (t) => {
    const f = fixture(t);
    f.installOld();
    const first = f.sync();
    assert.equal(fs.readFileSync(path.join(first.backup, "app.js"), "utf8"), "old bundle");
    assert.throws(() => assertWithinRoot(f.plugins, first.backup), /outside its root/);
    fs.writeFileSync(path.join(f.dist, "app.js"), "newer bundle");
    const second = f.sync();
    assert.notEqual(second.backup, first.backup);
    assert.equal(fs.readFileSync(path.join(first.backup, "app.js"), "utf8"), "old bundle");
    assert.equal(fs.readFileSync(path.join(second.backup, "app.js"), "utf8"), "new bundle");
    assert.equal(fs.readFileSync(path.join(f.target, "app.js"), "utf8"), "newer bundle");
});

test("rejects bad metadata and source maps before modifying an installation", async (t) => {
    for (const [name, mutate, expected] of [
        ["version mismatch", (f) => f.json(path.join(f.dist, "manifest.json"), { id: "XiaoLiangRH", version: "2.4.4" }), /version mismatch/],
        ["wrong id", (f) => f.json(path.join(f.dist, "manifest.json"), { id: "Other", version: "2.4.5" }), /unexpected plugin id/],
        ["unsafe version", (f) => f.json(path.join(f.projectRoot, "package.json"), { version: "../../outside" }), /invalid package version/],
        ["source map", (f) => fs.writeFileSync(path.join(f.dist, "app.js.map"), "{}"), /source maps/],
    ]) {
        await t.test(name, (subtest) => {
            const f = fixture(subtest);
            f.installOld();
            mutate(f);
            assert.throws(f.sync, expected);
            assert.equal(fs.readFileSync(path.join(f.target, "app.js"), "utf8"), "old bundle");
            assert.equal(fs.existsSync(path.join(path.dirname(f.plugins), ".XiaoLiangRH-sync-backups")), false);
        });
    }
});

test("rejects symlink/junction destinations without touching their contents", (t) => {
    const f = fixture(t);
    const outside = path.join(f.root, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "keep.txt"), "keep");
    fs.symlinkSync(outside, f.target, process.platform === "win32" ? "junction" : "dir");
    assert.throws(f.sync, /normal directory/);
    assert.equal(fs.readFileSync(path.join(outside, "keep.txt"), "utf8"), "keep");
});

test("rejects destinations at or outside the selected root", (t) => {
    const f = fixture(t);
    for (const target of [f.plugins, path.dirname(f.plugins), `${f.plugins}-other`]) {
        assert.throws(() => assertWithinRoot(f.plugins, target), /outside its root/);
    }
    assert.doesNotThrow(() => assertWithinRoot(f.plugins, f.target));
});

test("copy failure leaves the existing installation untouched", (t) => {
    const f = fixture(t);
    f.installOld();
    const copy = fs.cpSync;
    fs.cpSync = () => { throw new Error("injected copy failure"); };
    try {
        assert.throws(f.sync, /injected copy failure.*work directory retained/);
    } finally {
        fs.cpSync = copy;
    }
    assert.equal(fs.readFileSync(path.join(f.target, "app.js"), "utf8"), "old bundle");
});

test("restores the original installation when final replacement fails", (t) => {
    const f = fixture(t);
    f.installOld();
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
        if (path.basename(from) === "new") throw new Error("injected install failure");
        return rename(from, to);
    };
    try {
        assert.throws(f.sync, /injected install failure.*work directory retained/);
    } finally {
        fs.renameSync = rename;
    }
    assert.equal(fs.readFileSync(path.join(f.target, "app.js"), "utf8"), "old bundle");
});

test("retains the rollback copy if automatic restoration also fails", (t) => {
    const f = fixture(t);
    f.installOld();
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
        if (["new", "previous"].includes(path.basename(from))) throw new Error("injected locked directory");
        return rename(from, to);
    };
    try {
        assert.throws(f.sync, /rollback failed: injected locked directory/);
    } finally {
        fs.renameSync = rename;
    }
    const backupRoot = path.join(path.dirname(f.plugins), ".XiaoLiangRH-sync-backups");
    const [workDir] = fs.readdirSync(backupRoot);
    assert.equal(fs.readFileSync(path.join(backupRoot, workDir, "previous", "app.js"), "utf8"), "old bundle");
});
