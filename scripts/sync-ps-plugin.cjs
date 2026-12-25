#!/usr/bin/env node
/* eslint-env node */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const PLUGIN_NAME = "XiaoLiangRH";

function candidateRoots() {
    const configured = String(process.env.XLRH_PS_PLUGIN_DIR || "").trim();
    const roots = configured ? [configured] : [
        "D:\\PS27.0\\Adobe Photoshop 2026\\Plug-ins",
        "C:\\Program Files\\Adobe\\Adobe Photoshop 2026\\Plug-ins",
        "C:\\Program Files (x86)\\Adobe\\Adobe Photoshop 2026\\Plug-ins",
    ];
    return roots.map((value) => path.resolve(value));
}

function assertWithinRoot(root, target) {
    const relative = path.relative(root, target);
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error(`sync path is outside its root: ${target}`);
    }
}

function statIfPresent(target) {
    try {
        return fs.lstatSync(target);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return null;
    }
}

function validateTarget(root, target) {
    assertWithinRoot(root, target);
    const stat = statIfPresent(target);
    if (stat) {
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`sync target must be a normal directory: ${target}`);
        assertWithinRoot(root, fs.realpathSync(target));
    }
    return Boolean(stat);
}

function resolveTarget(roots, version) {
    const existing = roots.find((root) => fs.existsSync(root) && fs.statSync(root).isDirectory());
    if (!existing) throw new Error(`Photoshop Plug-ins directory not found; set XLRH_PS_PLUGIN_DIR explicitly (checked: ${roots.join(", ")})`);
    const root = fs.realpathSync(existing);
    const target = path.join(root, `${PLUGIN_NAME}-${version}`);
    validateTarget(root, target);
    return { root, target };
}

function syncPlugin({ projectRoot = ROOT, roots = candidateRoots(), log = console.log } = {}) {
    const dist = path.join(projectRoot, "dist");
    if (!fs.existsSync(dist)) throw new Error("dist is missing; build production bundles first");
    const manifestPath = path.join(dist, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const { version } = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
    if (manifest.id !== PLUGIN_NAME) throw new Error(`unexpected plugin id: ${manifest.id}`);
    if (typeof version !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
        throw new Error(`invalid package version: ${version}`);
    }
    if (manifest.version !== version) throw new Error(`version mismatch: package ${version}, dist manifest ${manifest.version}`);
    if (fs.existsSync(path.join(dist, "app.js.map")) || fs.existsSync(path.join(dist, "host.js.map"))) {
        throw new Error("refusing to sync a production directory containing source maps");
    }

    const { root, target } = resolveTarget(roots, version);
    // Keep rollback copies outside Plug-ins so Photoshop cannot load them as duplicates.
    const backupRoot = path.join(path.dirname(root), ".XiaoLiangRH-sync-backups");
    const backupStat = statIfPresent(backupRoot);
    if (backupStat && (backupStat.isSymbolicLink() || !backupStat.isDirectory())) {
        throw new Error(`backup root must be a normal directory: ${backupRoot}`);
    }
    fs.mkdirSync(backupRoot, { recursive: true });
    const workDir = fs.mkdtempSync(path.join(backupRoot, `${PLUGIN_NAME}-${version}-`));
    const staged = path.join(workDir, "new");
    const backup = path.join(workDir, "previous");
    let backedUp = false;
    try {
        fs.cpSync(dist, staged, { recursive: true });
        if (validateTarget(root, target)) {
            fs.renameSync(target, backup);
            backedUp = true;
        }
        fs.renameSync(staged, target);
    } catch (error) {
        if (backedUp && !statIfPresent(target)) {
            try {
                validateTarget(root, target);
                fs.renameSync(backup, target);
            } catch (restoreError) {
                error.message += `; rollback failed: ${restoreError.message}`;
            }
        }
        error.message += `; sync work directory retained at ${workDir}`;
        throw error;
    }
    if (!backedUp) {
        assertWithinRoot(backupRoot, workDir);
        fs.rmdirSync(workDir); // Only remove our now-empty staging directory, never an installed plugin.
    }
    log(`[xlrh-sync] ${manifest.id} ${version} synced to ${target}`);
    if (backedUp) log(`[xlrh-sync] rollback backup retained at ${backup}`);
    return { target, backup: backedUp ? backup : null };
}

if (require.main === module) syncPlugin();

module.exports = { syncPlugin, assertWithinRoot };
