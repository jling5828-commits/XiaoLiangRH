/* eslint-env node */
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { publishRelease, preflightDist } = require("./release-installer/releaseSafety.cjs");
const publicBuilder = require("./release-installer/build-public-release.cjs");
const plainBuilder = require("./release-installer/build-release.cjs");

function fixture(t) {
    const parent = fs.realpathSync(os.tmpdir());
    const base = fs.mkdtempSync(path.join(parent, "xlrh-public-test-"));
    t.after(() => {
        assert.equal(path.dirname(fs.realpathSync(base)), parent);
        assert.ok(path.basename(base).startsWith("xlrh-public-test-"));
        fs.rmSync(base, { force: true, recursive: true });
    });
    const root = path.join(base, "project");
    const dist = path.join(root, "dist");
    fs.mkdirSync(dist, { recursive: true });
    const version = "7.8.9";
    const manifest = { version, id: "XiaoLiangRH", entrypoints: [{ type: "panel", id: "xiaoliangRhPanel" }] };
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ version }));
    fs.writeFileSync(path.join(dist, "manifest.json"), JSON.stringify(manifest));
    for (const asset of ["app.js", "host.js", "app.html", "index.html"]) fs.writeFileSync(path.join(dist, asset), "fixture");
    const files = (dir, isPublic = true) => ["zip", "ccx", "exe"].map((ext) => path.join(
        dir, isPublic ? ext : "", "XiaoLiangRH-" + version + (ext === "exe" ? "-Installer.exe" : "." + ext)
    ));
    const build = (label, isPublic = true) => ({ releaseDir }) => {
        for (const file of files(releaseDir, isPublic)) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, label); // Inert text fixtures only. No compiler, archive or installer is run.
        }
    };
    const target = path.join(base, "小梁RH公版", version);
    const publish = (replace, generator, isPublic = true) => publishRelease({ root, isPublic, replace }, generator);
    return { base, root, dist, version, manifest, build, files, target, publish };
}

test("release preflight rejects mismatched metadata, incomplete bundles and nested source maps", (t) => {
    const f = fixture(t);
    const write = (v) => fs.writeFileSync(path.join(f.dist, "manifest.json"), JSON.stringify(v));
    assert.equal(preflightDist(f.root), f.version);
    write({ ...f.manifest, version: "7.8.8" });
    assert.throws(() => preflightDist(f.root), /version mismatch/);
    write({ ...f.manifest, version: "7.8.9-beta" });
    assert.throws(() => preflightDist(f.root), /invalid release version/);
    write({ ...f.manifest, id: "Other" });
    assert.throws(() => preflightDist(f.root), /manifest id/);
    write({ ...f.manifest, entrypoints: [] });
    assert.throws(() => preflightDist(f.root), /panel id/);
    write(f.manifest);
    fs.mkdirSync(path.join(f.dist, "nested"));
    fs.writeFileSync(path.join(f.dist, "nested", "app.js.MAP"), "{}");
    assert.throws(() => preflightDist(f.root), /source maps/);
    fs.unlinkSync(path.join(f.dist, "nested", "app.js.MAP"));
    fs.writeFileSync(path.join(f.dist, "host.js"), "");
    assert.throws(() => preflightDist(f.root), /empty dist file/);
    assert.ok(!fs.existsSync(path.dirname(f.target)));
});

for (const isPublic of [true, false]) {
    test((isPublic ? "public" : "plain") + " replacement is explicit, staged and retains the old version", (t) => {
        const f = fixture(t);
        const first = f.publish(false, f.build("old", isPublic), isPublic);
        const read = (dir) => f.files(dir, isPublic).map((file) => fs.readFileSync(file, "utf8"));
        assert.equal(first.backup, null);
        assert.throws(() => f.publish(false, () => assert.fail("unexpected rebuild"), isPublic), /already exists/);
        assert.throws(() => f.publish(true, () => { throw new Error("build stopped"); }, isPublic), /build stopped/);
        assert.throws(() => f.publish(true, () => {}, isPublic), /missing|ENOENT/);
        assert.deepEqual(read(first.target), ["old", "old", "old"]);
        const result = f.publish(true, f.build("new", isPublic), isPublic);
        assert.equal(result.target, first.target);
        assert.deepEqual(read(first.target), ["new", "new", "new"]);
        assert.deepEqual(read(result.backup), ["old", "old", "old"]);
        assert.ok(!fs.readdirSync(f.root).some((name) => name.startsWith(".tmp-xlrh-release-")));
    });
}

test("a failed promotion restores the previous version; foreign or linked directories are rejected", (t) => {
    const f = fixture(t);
    f.publish(false, f.build("old"));
    const rename = fs.renameSync;
    try {
        fs.renameSync = (from, to) => {
            if (path.basename(from) === "output") throw new Error("promotion failed");
            return rename(from, to);
        };
        assert.throws(() => f.publish(true, f.build("new")), /promotion failed/);
    } finally {
        fs.renameSync = rename;
    }
    const originalFile = f.files(f.target)[0];
    assert.equal(fs.readFileSync(originalFile, "utf8"), "old");
    fs.renameSync(originalFile, originalFile + ".other");
    assert.throws(() => f.publish(true, f.build("new")), /missing/);
    const detached = path.join(f.base, "detached");
    fs.renameSync(f.target, detached);
    fs.symlinkSync(detached, f.target, process.platform === "win32" ? "junction" : "dir");
    assert.throws(() => f.publish(true, f.build("new")), /normal directory/);
    assert.equal(fs.readFileSync(f.files(detached)[0] + ".other", "utf8"), "old");
});

test("installer instructions keep system protection on, both templates preflight before touching existing plugins", (t) => {
    const f = fixture(t);
    const paths = {};
    for (const type of ["zip", "ccx", "exe"]) {
        paths[type + "Dir"] = path.join(f.base, type);
        fs.mkdirSync(paths[type + "Dir"]);
    }
    publicBuilder.writePackageInstallNotes({ ...paths, version: f.version });
    assert.deepEqual(fs.readdirSync(paths.exeDir), ["安装说明.txt"]);
    const instructions = fs.readFileSync(path.join(paths.exeDir, "安装说明.txt"), "utf8");
    assert.match(instructions, /保持 Windows 安全防护开启/);
    assert.ok(instructions.includes("Plug-ins\\XiaoLiangRH-" + f.version));
    for (const builder of [plainBuilder, publicBuilder]) {
        const iss = builder.writeInnoScript({ stageDir: f.dist, releaseDir: f.base, version: f.version, installerBaseName: "synthetic" });
        const source = fs.readFileSync(iss, "utf8");
        assert.match(source, /function PrepareToInstall[\s\S]*Result := PluginTargetProblem/);
        assert.match(source, /ExtractFileName\(ParentDir\), 'Plug-ins'/);
        assert.match(source, /ExtractFileName\(Target\), '\{#MyPluginDirName\}'/);
        assert.match(source, /Photoshop\.exe/);
        assert.match(source, /FILE_ATTRIBUTE_REPARSE_POINT/);
        assert.doesNotMatch(source, /DelTree\((?:Candidate|LegacyDir)/);
        if (builder === publicBuilder) {
            assert.match(source, /RetirePluginDir\(Candidate, ExtractFileDir\(ParentDir\)\)/);
            assert.match(source, /RetirePluginDir\(LegacyDir,/);
            assert.match(source, /PrepareCleanInstall[\s\S]*PluginTargetProblem\(\)[\s\S]*RemoveOldPluginDirs\(ParentDir\)/);
        }
    }
    const build = fs.readFileSync(path.join(__dirname, "xlrhBuild.cjs"), "utf8");
    assert.doesNotMatch(build, /sync-ps-plugin|SYNC_PS_PLUGIN/);
});
