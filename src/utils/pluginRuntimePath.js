export function pluginRuntimeHint() {
    try {
        return typeof window !== "undefined" ? window.location?.href || "" : "";
    } catch (_) {
        return "";
    }
}

function cleanChildFolderName(folderName) {
    return String(folderName || "").replace(/[\\/]+/g, "").trim();
}

function fileUrlToNativePath(value) {
    const raw = String(value || "").trim();
    if (!/^file:\/\//i.test(raw)) return raw;
    const withoutScheme = raw.slice(7).split(/[?#]/)[0];
    let decoded = withoutScheme;
    try { decoded = decodeURIComponent(withoutScheme); } catch (_) {}
    if (/^\/[A-Za-z]:/.test(decoded)) {
        return decoded.slice(1).replace(/\//g, "\\");
    }
    if (decoded.startsWith("/")) {
        return decoded;
    }
    if (/^[A-Za-z]:/.test(decoded)) {
        return decoded.replace(/\//g, "\\");
    }
    return `\\\\${decoded.replace(/\//g, "\\")}`;
}

function isNativePath(value) {
    return /^[A-Za-z]:[\\/]/.test(value) || /^\\\\/.test(value) || /^\//.test(value);
}

function joinNativePath(rootPath, childName) {
    const root = String(rootPath || "").replace(/[\\/]+$/, "");
    const name = cleanChildFolderName(childName);
    if (!root || !name) return "";
    const sep = root.startsWith("/") && !root.startsWith("//") ? "/" : "\\";
    return `${root}${sep}${name}`;
}

async function getPluginChildFolder(folderName) {
    const name = cleanChildFolderName(folderName);
    if (!name) return null;
    const fs = require("uxp")?.storage?.localFileSystem;
    if (!fs || typeof fs.getPluginFolder !== "function") return null;
    const pluginFolder = await fs.getPluginFolder();
    let existing = null;
    try {
        existing = await pluginFolder.getEntry(name);
    } catch (_) {
        existing = null;
    }
    if (existing) {
        if (existing.isFile === false) return { pluginFolder, folder: existing };
        throw new Error(`${name} is not a folder`);
    }
    try {
        return { pluginFolder, folder: await pluginFolder.createFolder(name) };
    } catch (error) {
        const retryExisting = await pluginFolder.getEntry(name);
        if (retryExisting?.isFile === false) return { pluginFolder, folder: retryExisting };
        throw error;
    }
}

export function pluginChildNativePath(folderName, hint = pluginRuntimeHint()) {
    const pagePath = fileUrlToNativePath(hint);
    if (!isNativePath(pagePath)) return "";
    const root = pagePath.replace(/[\\/]+[^\\/]*$/, "").replace(/[\\/]+$/, "");
    return joinNativePath(root, folderName);
}

export async function pluginChildNativePathAsync(folderName, hint = pluginRuntimeHint()) {
    const direct = pluginChildNativePath(folderName, hint);
    if (isNativePath(direct)) return direct;
    try {
        const result = await getPluginChildFolder(folderName);
        const nativePath = result?.folder?.nativePath || joinNativePath(result?.pluginFolder?.nativePath, folderName);
        if (isNativePath(nativePath)) return nativePath;
    } catch (_) {}
    return "";
}
