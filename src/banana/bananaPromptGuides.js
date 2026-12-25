const uxp = require("uxp");
const uxpFs = uxp.storage.localFileSystem;
const uxpFormats = uxp.storage.formats;
const uxpShell = uxp.shell;
const { decodePromptGuideText } = require("./bananaPromptGuideRules.js");

export const BANANA_PROMPT_GUIDE_FOLDER = "prompt_guides";

async function getBundledPromptGuideFolder() {
    const pluginFolder = await uxpFs.getPluginFolder();
    try {
        const existing = await pluginFolder.getEntry(BANANA_PROMPT_GUIDE_FOLDER);
        if (existing?.isFile === false) return existing;
    } catch (_) {
        throw new Error("插件安装目录缺少提示词规范文件夹");
    }
    throw new Error("提示词规范路径不是文件夹");
}

async function getReplacementPromptGuideFolder() {
    const dataFolder = await uxpFs.getDataFolder();
    try {
        const existing = await dataFolder.getEntry(BANANA_PROMPT_GUIDE_FOLDER);
        if (existing?.isFile === false) return existing;
    } catch (_) {
        return dataFolder.createFolder(BANANA_PROMPT_GUIDE_FOLDER);
    }
    throw new Error("提示词规范替换路径不是文件夹");
}

async function listPromptGuidesInFolder(folder) {
    const entries = await folder.getEntries();
    const checked = await Promise.all((Array.isArray(entries) ? entries : []).filter((entry) => entry?.isFile !== false).map(async (entry) => {
        try {
            decodePromptGuideText(await entry.read({ format: uxpFormats.binary }), entry.name);
            return { name: String(entry.name || ""), dateModifiedMs: Number(entry.dateModifiedMs || 0) };
        } catch (_) {
            return null;
        }
    }));
    return checked
        .filter(Boolean)
        .sort((left, right) => left.name.localeCompare(right.name, "zh-CN"));
}

export async function listBananaPromptGuides() {
    const replacements = await listPromptGuidesInFolder(await getReplacementPromptGuideFolder());
    if (replacements.length) return replacements;
    return listPromptGuidesInFolder(await getBundledPromptGuideFolder());
}

export async function readBananaPromptGuide(fileName) {
    const replacementFolder = await getReplacementPromptGuideFolder();
    let file = null;
    try {
        file = await replacementFolder.getEntry(fileName);
    } catch (_) {}
    if (!file) file = await (await getBundledPromptGuideFolder()).getEntry(fileName);
    return decodePromptGuideText(await file.read({ format: uxpFormats.binary }), fileName).trim();
}

export async function replaceBananaPromptGuide() {
    const picked = await uxpFs.getFileForOpening({ allowAll: true });
    if (!picked) return null;
    const fileName = String(picked.name || "").replace(/^.*[\\/]/, "");
    const text = decodePromptGuideText(await picked.read({ format: uxpFormats.binary }), fileName);

    const folder = await getReplacementPromptGuideFolder();
    const replacement = await folder.createFile(fileName, { overwrite: true });
    await replacement.write(text, { format: uxpFormats.utf8 });
    const entries = await folder.getEntries();
    const targetLower = fileName.toLowerCase();
    await Promise.all((Array.isArray(entries) ? entries : [])
        .filter((entry) => entry?.isFile !== false && String(entry.name || "").toLowerCase() !== targetLower)
        .map((entry) => entry.delete()));
    return { name: fileName };
}

export async function openBananaPromptGuideFolder() {
    const folder = await getReplacementPromptGuideFolder();
    if (!folder?.nativePath) throw new Error("无法读取提示词规范文件夹路径");
    await uxpShell.openPath(folder.nativePath);
    return { ok: true, nativePath: folder.nativePath };
}
