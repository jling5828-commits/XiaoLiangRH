/* eslint-env node */
const fs = require("node:fs");
const path = require("node:path");

const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function requirePlainDir(dir) {
    const stat = fs.lstatSync(dir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("not a normal directory: " + dir);
}

function checkDistTree(dir) {
    requirePlainDir(dir);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) checkDistTree(file);
        else if (!entry.isFile()) throw new Error("dist includes a link or unsupported entry: " + file);
        else if (/\.map$/i.test(entry.name)) throw new Error("release dist must not contain source maps");
    }
}

// Do not create, overwrite or remove anything until both metadata and assets are verified.
function preflightDist(root) {
    requirePlainDir(root);
    const dist = path.join(root, "dist");
    checkDistTree(dist);
    for (const name of ["manifest.json", "index.html", "app.html", "host.js", "app.js"]) {
        const stat = fs.lstatSync(path.join(dist, name));
        if (!stat.isFile() || !stat.size) throw new Error("missing or empty dist file: " + name);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(dist, "manifest.json"), "utf8"));
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    if (typeof manifest.version !== "string" || !VERSION_PATTERN.test(manifest.version)) {
        throw new Error("invalid release version");
    }
    if (manifest.version !== pkg.version) throw new Error("package and dist version mismatch");
    if (manifest.id !== "XiaoLiangRH") throw new Error("manifest id must stay XiaoLiangRH");
    if (!Array.isArray(manifest.entrypoints) || !manifest.entrypoints.some(
        (entry) => entry?.type === "panel" && entry.id === "xiaoliangRhPanel"
    )) throw new Error("manifest panel id must stay xiaoliangRhPanel");
    return manifest.version;
}

const statIfPresent = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

function ensurePlainDir(dir) {
    if (!statIfPresent(dir)) fs.mkdirSync(dir);
    requirePlainDir(dir);
}

function requireReleaseArtifacts(dir, version, isPublic) {
    requirePlainDir(dir);
    const name = "XiaoLiangRH-" + version;
    for (const [type, suffix] of [["zip", ".zip"], ["ccx", ".ccx"], ["exe", "-Installer.exe"]]) {
        const folder = isPublic ? path.join(dir, type) : dir;
        requirePlainDir(folder);
        const file = path.join(folder, name + suffix);
        const stat = statIfPresent(file);
        if (!stat?.isFile() || !stat.size) throw new Error("missing or empty release artifact: " + file);
    }
}

// Variant, folder name and artifact names all derive from the validated manifest, never a CLI path.
function publishRelease({ root, isPublic, replace = false }, build) {
    const version = preflightDist(root);
    const dirName = isPublic ? version : "XiaoLiangRH-" + version;
    const releaseRoot = path.join(path.dirname(root), isPublic ? "小梁RH公版" : "小梁RH发布包");
    ensurePlainDir(releaseRoot);
    const target = path.join(releaseRoot, dirName);
    const previous = statIfPresent(target);
    if (previous) {
        if (!replace) throw new Error("release already exists; use --replace only for an authorized same-version replacement: " + target);
        requireReleaseArtifacts(target, version, isPublic);
    }
    const tempRoot = fs.mkdtempSync(path.join(root, ".tmp-xlrh-release-"));
    const staged = path.join(tempRoot, "output");
    let backup = null;
    try {
        fs.mkdirSync(staged);
        build({ version, releaseDir: staged, tempRoot });
        requireReleaseArtifacts(staged, version, isPublic);
        requirePlainDir(releaseRoot);
        const current = statIfPresent(target);
        if (previous?.dev !== current?.dev || previous?.ino !== current?.ino) {
            throw new Error("release directory changed during the build: " + target);
        }
        if (previous) {
            requireReleaseArtifacts(target, version, isPublic);
            const backups = path.join(root, ".xlrh-release-backups");
            ensurePlainDir(backups);
            const backupDir = fs.mkdtempSync(path.join(backups, dirName + "-"));
            backup = path.join(backupDir, "previous");
            fs.renameSync(target, backup);
        }
        try {
            fs.renameSync(staged, target);
        } catch (error) {
            if (backup) {
                try {
                    if (statIfPresent(target)) throw new Error("destination is occupied");
                    fs.renameSync(backup, target);
                } catch (restoreError) {
                    error.message += "; rollback failed: " + restoreError.message + "; previous release retained at " + backup;
                }
            }
            throw error;
        }
        return { target, backup };
    } finally {
        if (path.dirname(tempRoot) !== root || !path.basename(tempRoot).startsWith(".tmp-xlrh-release-")) {
            throw new Error("unexpected release work directory");
        }
        requirePlainDir(tempRoot);
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

function installerPreflight() {
    return fs.readFileSync(path.join(__dirname, "installer-preflight.iss"), "utf8");
}

module.exports = { preflightDist, publishRelease, installerPreflight };
