const PLATFORM_BANANA = "ba" + "nana";

const PLATFORM_LABELS = {
    runninghub: "RunningHub",
    comfy: "Comfy UI",
    forge: "Forge UI",
    [PLATFORM_BANANA]: "Banana",
};

export function taskRunPlatform(run, fallback = "runninghub") {
    const value = String(run?.platform || "").trim();
    return PLATFORM_LABELS[value] ? value : fallback;
}

export function taskRunPlatformLabel(platform) {
    return PLATFORM_LABELS[platform] || PLATFORM_LABELS.runninghub;
}

export function taskRunSnapshot(run) {
    return run?.snapshot && typeof run.snapshot === "object" ? run.snapshot : null;
}

export function normalizeTaskPreviewSource(value, mimeType = "image/png") {
    const text = String(value || "").trim();
    if (!text) return "";
    if (/^(?:data:image\/|blob:|https?:\/\/|file:|uxp:)/i.test(text)) return text;
    const base64 = text.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return "";
    const resolvedMime = /^image\/[a-z0-9.+-]+$/i.test(String(mimeType || "")) ? String(mimeType) : "image/png";
    return `data:${resolvedMime};base64,${base64}`;
}

export function taskRunPreviewBase64(run, platform, options = {}) {
    if (options.mainOnly) {
        const main = run?.pendingUploads?.main;
        return normalizeTaskPreviewSource(main?.previewBase64, main?.mimeType);
    }
    const snap = taskRunSnapshot(run);
    const uploads = platform === "runninghub" ? snap?.pendingUploads : run?.pendingUploads;
    const preview = Object.values(uploads || {}).find((item) => item?.previewBase64);
    return normalizeTaskPreviewSource(preview?.previewBase64, preview?.mimeType);
}

export function taskRunTitle(run, platform, options = {}) {
    const snap = taskRunSnapshot(run);
    if (platform === "runninghub") return snap?.appMetaName || run?.presetName || "RunningHub";
    if (platform === "comfy") return run?.workflowName || "Comfy UI";
    if (platform === "forge") return run?.presetName || "Forge UI";
    if (platform === PLATFORM_BANANA) {
        const provider = String(run?.providerDisplayName || "").trim()
            || options.providerLabels?.[run?.provider]
            || run?.provider
            || "Banana";
        return `${provider} \u00b7 ${run?.model || "Banana"}`;
    }
    return run?.presetName || run?.workflowName || platform || "";
}

export function taskRunSubmitTime(run) {
    if (run?.startTime == null) return "--:--";
    const submitTime = new Date(run.startTime);
    if (!Number.isFinite(submitTime.getTime())) return "--:--";
    return `${submitTime.getHours().toString().padStart(2, "0")}:${submitTime.getMinutes().toString().padStart(2, "0")}`;
}

export function taskRunElapsedSec(run) {
    if (run?.elapsedSec != null) return Number(run.elapsedSec) || 0;
    return run?.completedAt && run?.startTime ? (run.completedAt - run.startTime) / 1000 : 0;
}

export function taskRunElapsedText(run) {
    const elapsed = Math.max(0, Number(taskRunElapsedSec(run)) || 0);
    if (elapsed < 60) return `${elapsed.toFixed(1)}秒`;
    const totalSec = Math.round(elapsed);
    return `${Math.floor(totalSec / 60)}分${totalSec % 60}秒`;
}

export function taskRunStatusClass(run, options = {}) {
    if (run?.status === "running") return "running";
    if (run?.status === "success") return options.successClass || "success";
    if (run?.status === "cancelled") return options.cancelledClass || "warning";
    if (run?.status === "warning") return "warning";
    if (run?.status === "error") return "error";
    return options.fallbackClass || "error";
}

export function taskRunBatchTotal(run) {
    return Number(run?.batchImageTotal || run?.batchTotal || 0);
}

export function taskRunBatchText(run) {
    const total = taskRunBatchTotal(run);
    return total > 1 ? `返回 ${Number(run?.batchDone || 0)} 张/共 ${total} 张` : "";
}

export function taskRunCanTruncate(run, platform) {
    return platform === PLATFORM_BANANA
        && run?.status === "running"
        && taskRunBatchTotal(run) > 1
        && run?.canTruncate === true;
}
