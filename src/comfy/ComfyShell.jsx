import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { core, app } from "photoshop";
import { usePersistedState } from "../hooks/usePersistedState.js";
import {
    isInWebView,
    photoshop,
    storage as bridgeStorage,
    shell as bridgeShell,
    xiaoliangRhPeekUploadSessionRawBase64,
    xiaoliangRhReleaseUploadSession,
} from "../bridge/uxpBridge.js";
import { captureAll, computeRhPlaceContextBoundsSync } from "../components/ImageUpload/captureUtils.js";
import { useSquareSelectionWarning } from "../components/ImageUpload/SquareSelectionWarning.jsx";
import { CustomSelect } from "../components/CustomSelect.jsx";
import { TaskPreviewThumb } from "../components/shared/TaskPreviewLightbox.jsx";
import { Arch3TaskFilmstrip } from "../components/shared/Arch3TaskFilmstrip.jsx";
import "../components/shared/arch3Layout.css";
import { taskRunBatchText, taskRunCanTruncate, taskRunElapsedText, taskRunPlatform, taskRunPlatformLabel, taskRunPreviewBase64, taskRunSnapshot, taskRunStatusClass, taskRunSubmitTime, taskRunTitle } from "../components/shared/taskRunDisplay.js";
import { taskQueueErrorText } from "../components/shared/taskErrorMessage.js";
import { EditableSliderValue } from "../components/EditableSliderValue.jsx";
import { RhImagePreviewField } from "../runninghub/ui/RhImagePreviewField.jsx";
import { RhParamAutoGrowTextarea } from "../runninghub/ui/RhParamAutoGrowTextarea.jsx";
import {
    SharedInteractionSettingsCard,
    SharedPersonalizationSettingsCard,
} from "../components/settings/SharedInteractionSettingsCard.jsx";
import {
    Arch3SettingsTabs,
    IconSettingPalette,
    IconSettingSliders,
} from "../components/settings/Arch3SettingsTabs.jsx";
import { normalizeRhImageLongEdgeMax } from "../runninghub/rhImageLongEdge.js";
import { buildRhUploadEstimate } from "../runninghub/rhUploadEstimate.js";
import { compactPendingUploadsForTaskPreview, pruneCompletedRhRuns } from "../runninghub/hooks/xlrhRunQueueRecords.js";
import {
    RH_PS_CAPTURE_JPEG_QUALITY,
    RH_PS_CAPTURE_UPLOAD_FORMAT,
    RH_UPLOAD_DEFAULT_LONG_EDGE,
    base64ByteLength,
    normalizeRhUploadImageFormat,
    rhCaptureFileName,
    stripBase64FromDataUrl,
} from "../runninghub/ui/xlrhRhWorkPanelLogic.js";
import { saveImageWithBounds, getTempResultFolder } from "../utils/imageSaver.js";
import { performAutoPlace } from "../utils/autoPlace.js";
import { notifyResultFilesChanged } from "../utils/resultFilesSync.js";
import {
    RESULT_WORKBENCH_COMFY,
    getEffectiveResultFolderToken,
} from "../utils/resultFolderTokens.js";
import { playSound, playSoundFail } from "../utils/playSound.js";
import {
    readAutoReturnEnabled,
    readConcurrentReturnGroupEnabled,
    readFailSoundFile,
    readSuccessSoundFile,
} from "../utils/sharedInteractionSettings.js";
import {
    cancelComfyPrompt,
    ensureComfyReady,
    fetchComfyWorkflowJson,
    fetchComfyWorkflowList,
    fetchComfyObjectInfoForClasses,
    normalizeComfyBaseUrl,
    queueComfyPrompt,
    testComfyConnection,
    uploadComfyImage,
    waitForComfyImages,
} from "./comfyApi.js";
import {
    analyzeComfyPrompt,
    buildComfyPromptForRun,
    comfyRowKey,
    extractComfyWorkflowClassTypes,
    firstComfyImageMissing,
    initialComfyFieldValues,
    parseComfyWorkflowJson,
    randomizeComfyPromptSeeds,
    workflowOptionLabel,
} from "./comfyWorkflow.js";
import "../components/WorkPanel/WorkPanel.css";
import "../components/ImageUpload/ImageUpload.css";
import "../runninghub/ui/RhWorkPanel.css";
import "./ComfyShell.css";

const uxpStorage = require("uxp").storage;
const uxpShell = require("uxp").shell;
const uxpFs = uxpStorage.localFileSystem;

const COMFY_CLIENT_ID = `xlrh-comfy-${Date.now().toString(36)}`;
const COMFY_RUN_REPEAT_OPTIONS = [3, 6, 9];
const COMFY_MAX_BATCH_SIZE = 8;
const COMFY_MAX_TOTAL_RUNS = 72;
const XIANGONGYUN_COMFY_IMAGE_URL = "https://www.xiangongyun.com/image/detail/26eefbcd-cc48-4372-b762-5d7140f20cc4?r=2B7Q6T";

function normalizePlaceContext(ctx) {
    const bounds = ctx?.bounds;
    const hasBounds = bounds && ["left", "top", "right", "bottom"].every((key) => typeof bounds[key] === "number");
    return hasBounds && ctx.docId != null ? { docId: ctx.docId, bounds } : null;
}

function plainComfyBounds(bounds) {
    if (!bounds || typeof bounds !== "object") return null;
    const left = Number(bounds.left);
    const top = Number(bounds.top);
    const right = Number(bounds.right);
    const bottom = Number(bounds.bottom);
    if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) return null;
    return { left, top, right, bottom };
}

function normalizeComfyDocId(value) {
    if (value == null || value === "" || typeof value === "boolean") return null;
    if (typeof value === "string" && !value.trim()) return null;
    const docId = Number(value);
    return Number.isFinite(docId) && docId > 0 ? docId : null;
}

function comfyPlaceContextFromUpload(record) {
    const bounds = plainComfyBounds(record?.captureBounds || record?.bounds);
    if (!bounds) return null;
    return { bounds, docId: normalizeComfyDocId(record?.captureDocId ?? record?.docId) };
}

function comfyRunFileName(fileName, runId, key) {
    const text = String(fileName || "comfy-capture.png").trim();
    const dot = text.lastIndexOf(".");
    const stem = dot > 0 ? text.slice(0, dot) : text;
    const ext = dot > 0 ? text.slice(dot) : ".png";
    const suffix = `${runId}_${String(key || "").replace(/[^a-zA-Z0-9_-]+/g, "_")}`.slice(0, 80);
    return `${stem}_${suffix}${ext}`;
}

function comfySafeRunSuffix(...parts) {
    return parts
        .map((part) => String(part || "").trim())
        .filter(Boolean)
        .join("_")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .slice(0, 80);
}

function comfyResultFileSuffix(runId, itemIndex, imageIndex) {
    const shortRunId = String(runId || "").replace(/^comfy_/, "").slice(-24);
    return comfySafeRunSuffix(shortRunId, itemIndex, imageIndex).slice(0, 48);
}

function isComfyLinkedImageInput(name, value) {
    return /images?/i.test(String(name || "")) && Array.isArray(value) && value.length >= 2;
}

function isComfySaveImageNode(node) {
    const classType = String(node?.class_type || "").trim();
    const title = String(node?._meta?.title || "").trim();
    if (/^SaveImage$/i.test(classType)) return true;
    if (/^PreviewImage$/i.test(classType)) return false;
    const text = `${classType} ${title}`;
    return /(save.*image|image.*save|output.*image|image.*output|export.*image|image.*export|write.*image|image.*write)/i.test(text);
}

function isComfyOutputLikeNode(node) {
    const text = `${node?.class_type || ""} ${node?._meta?.title || ""}`;
    return /(preview.*image|save.*image|image.*save|output.*image|image.*output)/i.test(text);
}

function nextComfyPromptNodeId(prompt) {
    const ids = Object.keys(prompt || {}).map(Number).filter(Number.isFinite);
    return String((ids.length ? Math.max(...ids) : 0) + 1);
}

function isolateComfyOutputNames(prompt, suffix) {
    const safeSuffix = comfySafeRunSuffix(suffix);
    if (!safeSuffix) return { prompt, outputSuffix: "", outputNodeIds: [] };
    const collectLinks = (nodes) => {
        const links = [];
        for (const node of nodes) {
            const inputs = node?.inputs && typeof node.inputs === "object" ? node.inputs : null;
            if (!inputs) continue;
            for (const [name, value] of Object.entries(inputs)) {
                if (isComfyLinkedImageInput(name, value)) links.push(value);
            }
        }
        return links;
    };
    const allNodes = Object.values(prompt || {});
    const saveLinks = collectLinks(allNodes.filter((node) => isComfySaveImageNode(node)));
    const imageLinks = saveLinks.length > 0 ? saveLinks : collectLinks(allNodes.filter((node) => isComfyOutputLikeNode(node)));
    const seen = new Set();
    const outputNodeIds = [];
    for (const link of imageLinks) {
        const key = JSON.stringify(link);
        if (seen.has(key)) continue;
        seen.add(key);
        const nodeId = nextComfyPromptNodeId(prompt);
        prompt[nodeId] = {
            class_type: "SaveImage",
            inputs: { images: link, filename_prefix: `xlrh_${safeSuffix}` },
            _meta: { title: "XLRH isolated output" },
        };
        outputNodeIds.push(nodeId);
    }
    return { prompt, outputSuffix: outputNodeIds.length > 0 ? safeSuffix : "", outputNodeIds };
}

function comfyResultImageName(image) {
    return String(image?.filename || image?.name || image?.url || "").trim();
}

function filterComfyResultBySuffix(result, suffix) {
    const safeSuffix = comfySafeRunSuffix(suffix);
    const urls = Array.isArray(result?.urls) ? result.urls : [];
    const images = Array.isArray(result?.images) ? result.images : [];
    if (!safeSuffix || images.length === 0) return result;
    const expectedPrefix = `xlrh_${safeSuffix}`;
    const keptUrls = [];
    const keptImages = [];
    const keptRemoteUrls = [];
    const remoteUrls = Array.isArray(result?.remoteUrls) ? result.remoteUrls : [];
    for (let i = 0; i < images.length; i += 1) {
        const name = comfyResultImageName(images[i]);
        if (!name.startsWith(expectedPrefix)) continue;
        if (urls[i]) keptUrls.push(urls[i]);
        keptImages.push(images[i]);
        if (remoteUrls[i]) keptRemoteUrls.push(remoteUrls[i]);
    }
    return { ...result, urls: keptUrls, images: keptImages, remoteUrls: keptRemoteUrls };
}

async function doComfyFullCapture(longEdgeMax, uploadImageFormat) {
    const max = normalizeRhImageLongEdgeMax(longEdgeMax);
    const format = normalizeRhUploadImageFormat(uploadImageFormat);
    const opts = { longEdgeMax: max, uploadEncodeFormat: format, jpegQuality: RH_PS_CAPTURE_JPEG_QUALITY, __retainUploadSession: true };
    if (isInWebView()) return captureAll("canvas", opts);
    let res;
    await core.executeAsModal(async (executionContext) => {
        const docId = app.activeDocument?.id;
        if (!docId) throw new Error("[NO_DOC]请先打开一个文档");
        const suspensionID = await executionContext.hostControl.suspendHistory({ documentID: docId, name: "Comfy UI capture" });
        try {
            res = await captureAll("canvas", opts);
        } finally {
            await executionContext.hostControl.resumeHistory(suspensionID);
        }
    }, { commandName: "Comfy UI 截取" });
    return res;
}

async function recordComfyPlaceContext() {
    if (isInWebView()) {
        try {
            return normalizePlaceContext(await photoshop.commands.recordRhRunPlaceContext("canvas"));
        } catch (_) {
            return null;
        }
    }
    const box = { value: null };
    try {
        await core.executeAsModal(async () => {
            box.value = computeRhPlaceContextBoundsSync("canvas");
        }, { commandName: "Comfy UI 记录贴回上下文" });
    } catch (_) {}
    return box.value;
}

function uploadRecordFromCapture(capture, previousUpload, prefix, placeContext = null) {
    if (!capture?.uploadBase64 && !capture?.uploadSessionId) return null;
    const prior = previousUpload && typeof previousUpload === "object" ? previousUpload : {};
    const mimeType = capture.mimeType || prior.mimeType || "image/png";
    const bounds = plainComfyBounds(capture.bounds || placeContext?.bounds || prior.captureBounds);
    const docId = normalizeComfyDocId(capture.docId ?? placeContext?.docId ?? prior.captureDocId);
    const aspectRatio = bounds
        ? (bounds.right - bounds.left) / (bounds.bottom - bounds.top)
        : prior.aspectRatio;
    const common = {
        ...prior,
        fileName: rhCaptureFileName(prefix, mimeType),
        mimeType,
        previewBase64: capture.previewBase64 ?? prior.previewBase64,
        aspectRatio,
        uploadWidth: capture.uploadWidth ?? prior.uploadWidth,
        uploadHeight: capture.uploadHeight ?? prior.uploadHeight,
        uploadFormat: capture.uploadFormat ?? prior.uploadFormat,
        uploadByteLength: capture.uploadByteLength ?? prior.uploadByteLength,
        captureBounds: bounds ?? prior.captureBounds,
        captureDocId: docId ?? prior.captureDocId,
    };
    const sessionId = String(capture.uploadSessionId || "").trim();
    if (sessionId) return { ...common, uploadSessionId: sessionId, base64: "" };
    const base64 = stripBase64FromDataUrl(capture.uploadBase64);
    return { ...common, uploadSessionId: "", base64, uploadByteLength: capture.uploadByteLength ?? base64ByteLength(base64) };
}

function comfyWorkflowUploadId(workflowDetail, selectedWorkflowId) {
    const selected = String(selectedWorkflowId || "");
    const loaded = String(workflowDetail?.id || "");
    if (selected && loaded && selected !== loaded) return "";
    return loaded || selected;
}

function scopedComfyUpload(record, workflowId, workflowName, rowKey) {
    if (!record) return null;
    return { ...record, workflowId: workflowId || "", workflowName: workflowName || "", rowKey: rowKey || "" };
}

async function freezeComfyUploadRecord(record) {
    if (!record || typeof record !== "object") return record;
    const base64 = String(record.base64 || "").trim();
    if (base64) return { ...record, base64, uploadSessionId: "" };
    const sessionId = String(record.uploadSessionId || "").trim();
    if (!sessionId) return { ...record };
    const raw = await xiaoliangRhPeekUploadSessionRawBase64(sessionId);
    if (!raw?.ok || !raw.rawBase64) throw new Error(raw?.message || "捕获图缓存已失效，请重新捕获图像");
    return {
        ...record,
        base64: String(raw.rawBase64 || ""),
        uploadSessionId: "",
        mimeType: raw.mimeType || record.mimeType || "image/png",
        uploadByteLength: record.uploadByteLength || base64ByteLength(raw.rawBase64),
    };
}

async function materializeComfyCapture(capture) {
    const sessionId = String(capture?.uploadSessionId || "").trim();
    if (!sessionId) return capture;
    try {
        if (capture?.uploadBase64) return { ...capture, uploadSessionId: "" };
        const raw = await xiaoliangRhPeekUploadSessionRawBase64(sessionId);
        if (!raw?.ok || !raw.rawBase64) throw new Error(raw?.message || "捕获图缓存已失效，请重新捕获图像");
        const mimeType = raw.mimeType || capture.mimeType || "image/png";
        return {
            ...capture,
            uploadSessionId: "",
            uploadBase64: `data:${mimeType};base64,${raw.rawBase64}`,
            mimeType,
            uploadByteLength: capture.uploadByteLength || base64ByteLength(raw.rawBase64),
        };
    } finally {
        await xiaoliangRhReleaseUploadSession(sessionId).catch(() => {});
    }
}

async function freezeComfyUploadsForRun(pendingUploads) {
    const next = {};
    for (const [key, record] of Object.entries(pendingUploads || {})) {
        next[key] = await freezeComfyUploadRecord(record);
    }
    return next;
}

function shortTextHash(value) {
    const text = String(value || "");
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
}

function comfyUploadDebug(upload) {
    const base64 = String(upload?.base64 || "");
    return {
        fileName: upload?.fileName || "",
        mimeType: upload?.mimeType || "",
        base64Length: base64.length,
        base64Hash: shortTextHash(base64),
        uploadSessionId: upload?.uploadSessionId ? "[present]" : "",
        captureBounds: upload?.captureBounds || null,
        captureDocId: upload?.captureDocId ?? null,
    };
}

function comfyPromptImageInputDebug(prompt) {
    const rows = [];
    for (const [nodeId, node] of Object.entries(prompt || {})) {
        const inputs = node?.inputs && typeof node.inputs === "object" ? node.inputs : null;
        if (!inputs) continue;
        const classType = String(node?.class_type || "");
        for (const [fieldName, value] of Object.entries(inputs)) {
            if (Array.isArray(value)) continue;
            if (!/(load.*image|image)/i.test(`${classType} ${fieldName}`)) continue;
            rows.push({ nodeId, classType, fieldName, value: String(value ?? "") });
        }
    }
    return rows;
}

function isComfyWorkflowParseRetryable(error) {
    const message = String(error?.message || error || "");
    return /普通画布 workflow JSON|不是 Comfy 可提交格式|先读取 Comfy/.test(message);
}

const COMFY_UPLOAD_KEY_DELIMITER = "@@xlrh@@";

function comfyUploadStorageKey(workflowId, rowKey) {
    const workflow = String(workflowId || "");
    const row = String(rowKey || "");
    return workflow ? `${workflow}${COMFY_UPLOAD_KEY_DELIMITER}${row}` : row;
}

function comfyUploadRowKey(storageKey, upload) {
    if (upload?.rowKey) return upload.rowKey;
    const key = String(storageKey || "");
    const at = key.indexOf(COMFY_UPLOAD_KEY_DELIMITER);
    return at >= 0 ? key.slice(at + COMFY_UPLOAD_KEY_DELIMITER.length) : key;
}

function filterComfyUploadsForWorkflow(pendingUploads, workflowId) {
    const next = {};
    const wanted = String(workflowId || "");
    for (const [key, upload] of Object.entries(pendingUploads || {})) {
        const scopedKey = String(key || "").includes(COMFY_UPLOAD_KEY_DELIMITER);
        const uploadWorkflowId = String(upload?.workflowId || "");
        if (wanted) {
            if (scopedKey && uploadWorkflowId === wanted) next[comfyUploadRowKey(key, upload)] = upload;
        } else if (!scopedKey && !uploadWorkflowId) {
            next[key] = upload;
        }
    }
    return next;
}

function assertComfyRunUploads(imageRows, uploads, workflowId) {
    const runWorkflowId = String(workflowId || "");
    if (!runWorkflowId) throw new Error("工作流正在加载，请稍后再运行");
    const seen = new Set();
    for (const row of imageRows || []) {
        const key = row?.key || comfyRowKey(row?.nodeId, row?.fieldName);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const upload = uploads?.[key];
        if (!upload?.base64) throw new Error(`请重新捕获图像：${row?.label || row?.description || key}`);
        if (upload?.uploadSessionId) throw new Error("Comfy 上传图像未冻结，请重新捕获后再运行");
        if (String(upload.workflowId || "") !== runWorkflowId) throw new Error("捕获图像不属于当前工作流，请重新捕获");
        if (upload.rowKey && String(upload.rowKey) !== String(key)) throw new Error("捕获图像槽位不匹配，请重新捕获");
    }
}

function canAutoPlaceComfyResult(placeContext) {
    return !!(placeContext?.bounds && placeContext.docId != null);
}

function buildComfyUploadEstimate(imageRows, pendingUploads) {
    const rows = (imageRows || []).map((row) => {
        const key = row?.key || comfyRowKey(row?.nodeId, row?.fieldName);
        const at = key.indexOf("::");
        return at >= 0 ? { ...row, nodeId: key.slice(0, at), fieldName: key.slice(at + 2), fieldType: "IMAGE" } : row;
    });
    return buildRhUploadEstimate(rows, pendingUploads || {});
}

function elapsedSeconds(startTime) {
    return (Date.now() - startTime) / 1000;
}

function normalizeComfyRepeatCount(value) {
    const count = Number(value);
    return COMFY_RUN_REPEAT_OPTIONS.includes(count) ? count : 1;
}

function normalizeComfyBatchSize(value) {
    const parsed = Math.trunc(Number(value));
    if (!Number.isFinite(parsed)) return 1;
    return Math.max(1, Math.min(COMFY_MAX_BATCH_SIZE, parsed));
}

function resolveComfyTotalRuns(repeatCount, batchSize) {
    return Math.min(COMFY_MAX_TOTAL_RUNS, normalizeComfyRepeatCount(repeatCount) * normalizeComfyBatchSize(batchSize));
}

function clampComfySliderValue(value, row, min, max) {
    const parsed = row.fieldType === "INT" ? parseInt(value, 10) : parseFloat(value);
    if (!Number.isFinite(parsed)) return "";
    const lower = min !== "" && min != null && Number.isFinite(Number(min)) ? Number(min) : parsed;
    const upper = max !== "" && max != null && Number.isFinite(Number(max)) ? Number(max) : parsed;
    return Math.max(lower, Math.min(upper, parsed));
}

function runStatusText(run) {
    if (!run) return "暂无任务";
    if (run.status === "running") return run.stageText || "运行中";
    if (run.status === "success") return run.placeStatus === "pending" ? "已完成 · 待返回" : "已完成";
    if (run.status === "cancelled") return "已取消";
    if (run.status === "warning") return "待确认";
    return "失败";
}

const IconRefresh = ({ className }) => (
    <svg className={className} width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 4 23 10 17 10" />
        <polyline points="1 20 1 14 7 14" />
        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
);

const IconSettings = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
    </svg>
);

const IconBack = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 12H5" />
        <polyline points="12 19 5 12 12 5" />
    </svg>
);

const IconHelp = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M9.1 9a3 3 0 1 1 4.9 2.3c-.9.7-1.5 1.2-1.5 2.2" />
        <path d="M12 17h.01" />
    </svg>
);

const PlayIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="5 3 19 12 5 21 5 3" />
    </svg>
);

const IconComfyCamera = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
        <circle cx="12" cy="13" r="4" />
    </svg>
);

const IconComfySliders = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
        <line x1="4" y1="7" x2="20" y2="7" />
        <circle cx="9" cy="7" r="2" fill="currentColor" />
        <line x1="4" y1="17" x2="20" y2="17" />
        <circle cx="15" cy="17" r="2" fill="currentColor" />
    </svg>
);

const IconComfyLayers = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="12 2 2 7 12 12 22 7 12 2" />
        <polyline points="2 17 12 22 22 17" />
        <polyline points="2 12 12 17 22 12" />
    </svg>
);

function ComfyTopBar({ isSettingsOpen, onToggleView, onRefresh }) {
    const [showHelpPopup, setShowHelpPopup] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const handleOpenXiangongyunUrl = useCallback(async (event) => {
        event.preventDefault();
        try {
            if (isInWebView()) await bridgeShell.openExternal(XIANGONGYUN_COMFY_IMAGE_URL);
            else if (typeof uxpShell.openExternal === "function") await uxpShell.openExternal(XIANGONGYUN_COMFY_IMAGE_URL);
            else await uxpShell.openPath(XIANGONGYUN_COMFY_IMAGE_URL);
        } catch (error) {
            console.warn("[xiaoliang-rh openExternal] failed:", error);
        }
    }, []);
    const handleRefresh = useCallback(async () => {
        setRefreshing(true);
        try {
            await Promise.resolve(onRefresh?.());
        } finally {
            setRefreshing(false);
        }
    }, [onRefresh]);

    return (
        <>
            <div className="rh-balance-bar comfy-topbar">
                <div className="rh-balance-content comfy-topbar-left">
                    <img src="icons/eye.png" className="rh-balance-icon" alt="" />
                </div>
                <div className="rh-balance-bar-right">
                    <div className="icon-btn" onClick={handleRefresh} title="刷新工作流">
                        <IconRefresh className={refreshing ? "rh-spinning" : ""} />
                    </div>
                    <div className="icon-btn rh-help-btn" onClick={() => setShowHelpPopup(true)} title="使用说明">
                        <IconHelp />
                    </div>
                    <div className="icon-btn" onClick={onToggleView} title={isSettingsOpen ? "返回主页" : "打开设置"}>
                        {isSettingsOpen ? <IconBack /> : <IconSettings />}
                    </div>
                </div>
            </div>
            {showHelpPopup && (
                <div className="xl-popup-overlay" onClick={() => setShowHelpPopup(false)}>
                    <div className="xl-popup-dialog rh-help-dialog" role="dialog" aria-modal="true" aria-label="Comfy UI 使用说明" onClick={(e) => e.stopPropagation()}>
                        <div className="xl-popup-icon rh-help-icon">?</div>
                        <div className="xl-popup-title">Comfy UI 使用说明</div>
                        <div className="xl-popup-body rh-help-body">
                            <p className="rh-help-intro">插件可在 Photoshop 内快捷调用 Comfy UI 工作流。</p>
                            <p className="rh-help-intro">
                                <span>推荐实例：</span>
                                <button type="button" className="rh-help-link" onClick={handleOpenXiangongyunUrl}>{XIANGONGYUN_COMFY_IMAGE_URL}</button>
                            </p>
                            <ol className="rh-help-list">
                                <li>云端注册仙宫云账号，点击部署，选择 GPU，确认部署，等待部署成功点击蓝色 Comfy UI 按钮，复制链接。本地部署复制本地连接即可。</li>
                                <li>选择需要调用的工作流。</li>
                                <li>点击捕获图像，调整参数设置，点击开始运行等待回图。</li>
                            </ol>
                        </div>
                        <div className="xl-popup-actions rh-help-actions">
                            <button className="xl-btn xl-btn-primary" onClick={() => setShowHelpPopup(false)}>知道了</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

function ComfyWorkflowSelect({ workflows, value, onChange, disabled }) {
    const workflowIds = useMemo(() => workflows.map((item) => item.id), [workflows]);
    const workflowLabels = useMemo(() => {
        const labels = new Map();
        workflows.forEach((item) => labels.set(item.id, workflowOptionLabel(item)));
        return labels;
    }, [workflows]);

    return (
        <div className={`comfy-workflow-select ${disabled ? "is-disabled" : ""}`}>
            <CustomSelect
                controlClassName="comfy-workflow-select-box"
                label=""
                value={value || ""}
                compareValue={value || ""}
                displayValue={value ? workflowLabels.get(value) || value : "选择工作流"}
                options={workflowIds}
                onChange={onChange}
                disabled={disabled}
                getItemLabel={(id) => workflowLabels.get(id) || id}
                getItemTitle={(id) => workflowLabels.get(id) || id}
                dropdownPlacement="down"
                useDropdownPortal
            />
        </div>
    );
}

function insertTextAtSelection(value, text, start, end) {
    const source = String(value || "");
    const cleanText = String(text || "").trim();
    if (!cleanText) return source;
    const from = Number.isFinite(start) ? Math.max(0, start) : source.length;
    const to = Number.isFinite(end) ? Math.max(from, end) : from;
    return `${source.slice(0, from)}${cleanText}${source.slice(to)}`;
}

function ComfyUrlInput({ value, onChange }) {
    const handlePaste = useCallback((event) => {
        const pasted = event.clipboardData?.getData("text") || event.clipboardData?.getData("text/plain");
        if (!pasted) return;
        event.preventDefault();
        const input = event.currentTarget;
        onChange(insertTextAtSelection(input.value, pasted, input.selectionStart, input.selectionEnd));
    }, [onChange]);

    return (
        <input
            className="comfy-url-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onInput={(event) => onChange(event.currentTarget.value)}
            onPaste={handlePaste}
            placeholder="请输入 Comfy UI 地址"
            spellCheck={false}
        />
    );
}

function ComfyParamRow({ row, value, onChange }) {
    const name = row.description || row.fieldName;
    const rawNumberValue = value === "" || value == null ? row.fieldValue : value;
    const parsedNumber = rawNumberValue === "" || rawNumberValue == null ? NaN : Number(rawNumberValue);
    const numberValue = Number.isFinite(parsedNumber) ? parsedNumber : 0;
    const numberStep = row.step ?? (row.fieldType === "INT" ? 1 : 0.01);
    const numberMin = row.min != null ? row.min : Math.min(0, numberValue, row.max != null ? row.max : 0);
    const numberMax = row.max != null ? row.max : Math.max(numberMin, 100, numberValue, Math.abs(numberValue) * 2 || 100);
    if (row.fieldType === "BOOLEAN") {
        return (
            <div className="rh-param-row rh-param-row--numeric">
                <div className="rh-param-label-col"><span className="rh-param-name" title={name}>{name}</span></div>
                <label className="rh-toggle comfy-param-toggle">
                    <input type="checkbox" checked={value === true || value === "true"} onChange={(e) => onChange(e.target.checked)} />
                    <span className="rh-toggle-slider" />
                </label>
            </div>
        );
    }
    if (row.fieldType === "LIST") {
        return (
            <div className="rh-param-row rh-param-row--list">
                <div className="rh-param-label-col"><span className="rh-param-name" title={name}>{name}</span></div>
                <div className="rh-param-control-col rh-param-control-col--list">
                    <CustomSelect
                        label=" "
                        value={value ?? ""}
                        displayValue={value ?? ""}
                        options={row.options || []}
                        onChange={(next) => onChange(next)}
                        dropdownPlacement="down"
                        useDropdownPortal
                    />
                </div>
            </div>
        );
    }
    if (row.fieldType === "INT" || row.fieldType === "FLOAT") {
        return (
            <div className="rh-param-row rh-param-row--numeric rh-param-row--slider">
                <div className="rh-param-label-col"><span className="rh-param-name" title={name}>{name}</span></div>
                <div className="rh-param-control-col rh-param-control-col--slider">
                    <div className="rh-param-slider-wrapper comfy-param-slider-wrapper">
                        <input
                            type="range"
                            min={numberMin}
                            max={numberMax}
                            step={numberStep}
                            value={numberValue}
                            onChange={(e) => onChange(row.fieldType === "INT" ? parseInt(e.target.value, 10) : parseFloat(e.target.value))}
                            className="xlrh-slider"
                        />
                        <EditableSliderValue
                            value={numberValue}
                            parseValue={(next) => clampComfySliderValue(next, row, row.min, row.max)}
                            onCommit={onChange}
                        />
                    </div>
                </div>
            </div>
        );
    }
    return (
        <div className="rh-param-row">
            <div className="rh-param-meta"><span className="rh-param-name">{name}</span></div>
            <RhParamAutoGrowTextarea className="rh-param-textarea rh-param-textarea-autogrow" value={value ?? ""} onChange={onChange} />
        </div>
    );
}

function ComfyHome({ state, actions }) {
    const latest = state.runs[state.runs.length - 1];
    const connected = state.comfyConnected;
    const statusText = state.connectError || (latest ? runStatusText(latest) : connected ? "已连接" : "请先连接 Comfy UI");
    const running = state.runs.some((run) => run.status === "running");
    const progress = latest?.status === "running" ? Number(latest.progress || 0) : 0;
    const lowerStatusText = latest || state.connectError ? statusText : (state.workflowMessage || statusText);
    const primaryImageRow = state.imageRows[0] || null;
    const extraImageRows = state.imageRows.slice(1);
    const batchSize = normalizeComfyBatchSize(state.batchSize);
    return (
        <div className="rh-work comfy-work arch3-workbench">
            <div className="arch3-bento-grid">
                <div className="arch3-bento-tile arch3-bento-capture">
                    <div className="arch3-bento-head">
                        <span className="arch3-bento-label"><IconComfyCamera /><span>主图输入</span></span>
                        {state.imageRows.length > 0 && <span className="arch3-bento-count-tag">{state.imageRows.length} 槽</span>}
                    </div>
                    <div className="arch3-bento-capture-body">
                        {primaryImageRow ? (
                            <RhImagePreviewField
                                label={primaryImageRow.label ? `图1 · ${primaryImageRow.label}` : "图1"}
                                pending={state.pendingUploads[primaryImageRow.key]}
                                busy={state.capturingImageKey === primaryImageRow.key}
                                onCapture={() => actions.captureImage(primaryImageRow, 0)}
                                onClear={() => actions.clearImage(primaryImageRow)}
                                minPreviewHeight={116}
                            />
                        ) : (
                            <div className="arch3-bento-empty-capture">
                                {connected ? "当前工作流暂无图片输入" : "连接后加载图像节点"}
                            </div>
                        )}
                    </div>
                </div>

                <div className="arch3-bento-right">
                    <div className="arch3-bento-tile arch3-bento-spec">
                        <ComfyWorkflowSelect workflows={state.workflowList} value={state.selectedWorkflowId} onChange={actions.selectWorkflow} disabled={!connected} />
                        <div className="arch3-bento-url-row">
                            <ComfyUrlInput value={state.comfyBaseUrl} onChange={actions.setComfyBaseUrl} />
                            <button type="button" className="rh-work-btn-primary comfy-connect-btn" onClick={actions.connect} disabled={state.connecting}>
                                {state.connecting ? "连接中" : "连接"}
                            </button>
                        </div>
                        <div className="arch3-bento-meta-row">
                            <span>工作流 {state.workflowList.length} 个</span>
                            <span className="arch3-bento-meta-val">{state.paramRows.length} 参数</span>
                        </div>
                    </div>

                    <div className="arch3-bento-tile arch3-bento-action">
                        <div className="arch3-batch-row">
                            <span className="arch3-bento-meta-row">单批张数 <strong className="arch3-bento-meta-val" style={{ marginLeft: 4 }}>×{batchSize}</strong></span>
                            <div className="arch3-batch-stepper">
                                <button type="button" disabled={batchSize <= 1} onClick={() => actions.setBatchSize(Math.max(1, batchSize - 1))} title="减少张数">−</button>
                                <button type="button" disabled={batchSize >= COMFY_MAX_BATCH_SIZE} onClick={() => actions.setBatchSize(Math.min(COMFY_MAX_BATCH_SIZE, batchSize + 1))} title="增加张数">+</button>
                            </div>
                        </div>
                        <button
                            className={`rh-run-btn arch3-bento-run-btn ${state.submitting ? "running" : ""}`}
                            disabled={!connected || !state.workflowDetail || state.submitting}
                            onClick={() => actions.run(1)}
                        >
                            {state.submitting ? <span className="rh-run-btn-spinner" /> : <PlayIcon />}
                            {state.submitting ? "提交中..." : "立即运行"}
                        </button>
                        <div className="arch3-repeat-row" aria-label="并发提交次数">
                            {COMFY_RUN_REPEAT_OPTIONS.map((count) => (
                                <button
                                    key={count}
                                    type="button"
                                    className="arch3-repeat-chip"
                                    disabled={!connected || !state.workflowDetail || state.submitting}
                                    onClick={() => actions.run(count)}
                                >
                                    连跑 ×{count}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="arch3-status-strip">
                <div className="arch3-status-line" title={lowerStatusText}>
                    <span>{lowerStatusText}</span>
                    <span className="arch3-bento-meta-val">{connected ? "Comfy 在线" : "待连接"}</span>
                </div>
                <div className="rh-progress-bar"><div className="rh-progress-fill" style={{ width: `${running ? progress : 0}%` }} /></div>
            </div>

            {extraImageRows.length > 0 && (
                <div className="arch3-multiref-card">
                    <div className="arch3-multiref-grid">
                        {extraImageRows.map((row, index) => (
                            <RhImagePreviewField
                                key={row.key}
                                label={row.label ? `图${index + 2} · ${row.label}` : `图${index + 2}`}
                                pending={state.pendingUploads[row.key]}
                                busy={state.capturingImageKey === row.key}
                                onCapture={() => actions.captureImage(row, index + 1)}
                                onClear={() => actions.clearImage(row)}
                                minPreviewHeight={68}
                            />
                        ))}
                    </div>
                </div>
            )}

            <div className="rh-work-cards">
                <ComfyParamCard paramRows={state.paramRows} fieldValues={state.fieldValues} setField={actions.setField} />
                <ComfyQueueCard runs={state.queueRuns} onDismiss={actions.dismissQueueRun} onRetryPlace={actions.retryQueuePlace} onTruncate={actions.truncateQueueRun} />
            </div>
        </div>
    );
}

function ComfyParamCard({ paramRows, fieldValues, setField }) {
    const [open, setOpen] = useState(true);
    return (
        <div className={`xlrh-card rh-param-card ${!open ? "is-collapsed" : ""}`}>
            <div className="card-header" onClick={() => setOpen((v) => !v)}>
                <span className="header-title"><span className="title-icon"><IconComfySliders /></span><span>参数设置 {paramRows.length ? `(${paramRows.length})` : ""}</span></span>
                <div className={`collapse-arrow ${open ? "expanded" : "collapsed"}`}><span className="arrow-icon" /></div>
            </div>
            <div className={`card-content ${!open ? "collapsed" : ""}`}>
                <div className="rh-param-card-stack"><div className="rh-work-fields rh-param-fields">
                    {paramRows.length === 0 ? <p className="rh-field-empty">暂无可识别参数</p> : paramRows.map((row, index) => (
                        <React.Fragment key={row.key}>
                            <ComfyParamRow row={row} value={fieldValues[row.key]} onChange={(value) => setField(row.key, value)} />
                            {index < paramRows.length - 1 && <div className="rh-param-divider" />}
                        </React.Fragment>
                    ))}
                </div></div>
            </div>
        </div>
    );
}

async function copyTextToClipboard(text) {
    const value = String(text || "");
    if (!value) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return;
    }
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    if (!ok) throw new Error("copy failed");
}

function ComfyQueueCard({ runs, onDismiss, onRetryPlace, onTruncate }) {
    const [open, setOpen] = useState(true);
    const [showDetailList, setShowDetailList] = useState(true);
    const [copyState, setCopyState] = useState({ id: "", status: "" });
    return (
        <div className={`xlrh-card rh-queue-card ${!open ? "is-collapsed" : ""}`}>
            <div className="card-header" onClick={() => setOpen((v) => !v)}>
                <span className="header-title"><span className="title-icon"><IconComfyLayers /></span><span>实时胶片流与队列 {runs.length > 0 ? `(${runs.length})` : ""}</span></span>
                {runs.length > 0 && (
                    <button
                        type="button"
                        className="arch3-detail-toggle"
                        onClick={(e) => {
                            e.stopPropagation();
                            setOpen(true);
                            setShowDetailList((v) => !v);
                        }}
                    >
                        {showDetailList ? "收起明细" : "展开明细"}
                    </button>
                )}
                <div className={`collapse-arrow ${open ? "expanded" : "collapsed"}`}><span className="arrow-icon" /></div>
            </div>
            <div className={`card-content ${!open ? "collapsed" : ""}`}>
                <Arch3TaskFilmstrip
                    runs={runs}
                    defaultPlatform="comfy"
                    onRetryPlace={(_, id) => onRetryPlace(id)}
                    onDismiss={(_, id) => onDismiss(id)}
                />
                <div className={`rh-task-queue ${runs.length > 0 && !showDetailList ? "is-hidden" : ""}`}>
                    {runs.length === 0 ? <div className="rh-task-empty">暂无任务 · 点击上方「立即运行」开始执行</div> : runs.map((run) => {
                        const platform = taskRunPlatform(run, "comfy");
                        const isRhRun = platform === "runninghub";
                        const platformLabel = taskRunPlatformLabel(platform);
                        const snap = taskRunSnapshot(run);
                        const previewBase64 = taskRunPreviewBase64(run, platform);
                        const taskName = taskRunTitle(run, platform);
                        const timeStr = taskRunSubmitTime(run);
                        const elapsedStr = taskRunElapsedText(run);
                        const statusClass = taskRunStatusClass(run, { cancelledClass: "warning" });
                        const hasPendingPlace = run.status !== "running" && run.placeStatus === "pending";
                        const canTruncate = taskRunCanTruncate(run, platform);
                        const truncateReady = Number(run.readyImageCount || 0) > 0;
                        const uploadEstimate = run.uploadEstimate || snap?.uploadEstimate || "";
                        const errorList = Array.isArray(run.resultDetail?.errors) ? run.resultDetail.errors : [];
                        const detailLine = (run.status === "error" || run.status === "warning") ? String(errorList[0] || run.resultDetail?.message || run.message || "").trim() : "";
                        const statusText = run.status === "running" ? "运行中" : runStatusText(run);
                        const rawStageLine = detailLine || (run.stageText && run.stageText !== statusText ? String(run.stageText).trim() : "");
                        const stageLine = run.status === "error" || run.status === "warning"
                            ? taskQueueErrorText(rawStageLine)
                            : rawStageLine;
                        const batchLine = !isRhRun ? taskRunBatchText(run) : "";
                        const canCopyError = !isRhRun && (run.status === "error" || run.status === "warning") && rawStageLine;
                        const copyLabel = copyState.id === run.id && copyState.status ? copyState.status : "复制";
                        const handleCopyError = async (event) => {
                            event.stopPropagation();
                            try {
                                await copyTextToClipboard(rawStageLine);
                                setCopyState({ id: run.id, status: "已复制" });
                            } catch (_) {
                                setCopyState({ id: run.id, status: "失败" });
                            }
                            setTimeout(() => setCopyState((current) => current.id === run.id ? { id: "", status: "" } : current), 1200);
                        };
                        return (
                            <div key={run.id} className={`rh-task-item is-${statusClass}`}>
                                <TaskPreviewThumb src={previewBase64} title="查看任务大图" />
                                <div className="rh-task-status-wrapper"><div className={`rh-task-status ${statusClass}`} /></div>
                                <div className="rh-task-info">
                                    <div className="rh-task-name">{taskName}</div>
                                    <div className="rh-task-meta"><span className={`rh-task-platform-badge rh-task-platform-badge--${platform}`}>{platformLabel}</span><span className="rh-task-time">{timeStr} 提交</span><span className="rh-task-duration">{elapsedStr}</span></div>
                                    <div className="rh-task-progress">{statusText}{batchLine && <span className="rh-task-stage" title={batchLine}>{batchLine}</span>}{stageLine && <span className="rh-task-stage" title={rawStageLine || stageLine}>{stageLine}</span>}{uploadEstimate && <span className="rh-task-upload-estimate" title={uploadEstimate}>上传 {uploadEstimate}</span>}</div>
                                </div>
                                <div className="rh-task-actions">
                                    {canTruncate && <button className="rh-task-truncate" disabled={!truncateReady} onClick={(e) => { e.stopPropagation(); onTruncate(platform, run.id); }} title={truncateReady ? `提前截断并回传当前 ${run.readyImageCount} 张图片` : "等待首张图片完成"}>截断回图</button>}
                                    {canCopyError && <button className="rh-task-copy" onClick={handleCopyError} title={rawStageLine}>{copyLabel}</button>}
                                    {hasPendingPlace && <button className="rh-task-retry" onClick={(e) => { e.stopPropagation(); onRetryPlace(run.id); }} title="贴回图片">↻</button>}
                                    <button className="rh-task-close" onClick={(e) => { e.stopPropagation(); onDismiss(run.id); }} title="关闭任务">×</button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

export function ComfySettings({ props, workbenchId = RESULT_WORKBENCH_COMFY, extraTabs = [] }) {
    const {
        pushStatus,
        rhAutoReturnEnabled,
        setRhAutoReturnEnabled,
        concurrentReturnGroupEnabled,
        setConcurrentReturnGroupEnabled,
        uploadLongEdgeMax,
        setUploadLongEdgeMax,
        uploadImageFormat,
        setUploadImageFormat,
        themeColorStart,
        setThemeColorStart,
        themeColorEnd,
        setThemeColorEnd,
        opacity,
        setOpacity,
        blur,
        setBlur,
        customBgEnabled,
        setCustomBgEnabled,
        customBgImage,
        setCustomBgImage,
        customBgOpacity,
        setCustomBgOpacity,
        customBgBlur,
        setCustomBgBlur,
        themeMode,
        setThemeMode,
        textColor,
        setTextColor,
        soundFileOptions,
        successSoundFile,
        setSuccessSoundFile,
        failSoundFile,
        setFailSoundFile,
        soundMuted,
        setSoundMuted,
        onOpenSoundFolder,
        onRefreshSoundFiles,
    } = props;

    const tabs = [
        ...(Array.isArray(extraTabs) ? extraTabs : []),
        {
            id: "interaction",
            label: "交互缓存",
            icon: <IconSettingSliders />,
            content: (
                <SharedInteractionSettingsCard
                    pushStatus={pushStatus}
                    workbenchId={workbenchId}
                    rhAutoReturnEnabled={rhAutoReturnEnabled}
                    setRhAutoReturnEnabled={setRhAutoReturnEnabled}
                    concurrentReturnGroupEnabled={concurrentReturnGroupEnabled}
                    setConcurrentReturnGroupEnabled={setConcurrentReturnGroupEnabled}
                    uploadLongEdgeMax={uploadLongEdgeMax}
                    setUploadLongEdgeMax={setUploadLongEdgeMax}
                    uploadImageFormat={uploadImageFormat}
                    setUploadImageFormat={setUploadImageFormat}
                    soundMuted={soundMuted}
                    setSoundMuted={setSoundMuted}
                    soundFileOptions={soundFileOptions}
                    successSoundFile={successSoundFile}
                    setSuccessSoundFile={setSuccessSoundFile}
                    failSoundFile={failSoundFile}
                    setFailSoundFile={setFailSoundFile}
                    onOpenSoundFolder={onOpenSoundFolder}
                    onRefreshSoundFiles={onRefreshSoundFiles}
                />
            ),
        },
        {
            id: "personalization",
            label: "外观个性",
            icon: <IconSettingPalette />,
            content: (
                <SharedPersonalizationSettingsCard
                    themeMode={themeMode}
                    setThemeMode={setThemeMode}
                    themeColorStart={themeColorStart}
                    setThemeColorStart={setThemeColorStart}
                    themeColorEnd={themeColorEnd}
                    setThemeColorEnd={setThemeColorEnd}
                    opacity={opacity}
                    setOpacity={setOpacity}
                    blur={blur}
                    setBlur={setBlur}
                    customBgEnabled={customBgEnabled}
                    setCustomBgEnabled={setCustomBgEnabled}
                    customBgImage={customBgImage}
                    setCustomBgImage={setCustomBgImage}
                    customBgOpacity={customBgOpacity}
                    setCustomBgOpacity={setCustomBgOpacity}
                    customBgBlur={customBgBlur}
                    setCustomBgBlur={setCustomBgBlur}
                    textColor={textColor}
                    setTextColor={setTextColor}
                />
            ),
        },
    ];

    return (
        <div className="rh-settings-wrap settings-container comfy-settings-wrap">
            <Arch3SettingsTabs tabs={tabs} />
        </div>
    );
}

export function ComfyShell({
    activeProduct,
    onChangeProduct,
    sharedSettings,
    onRunsChange,
    sharedTaskRuns,
    onDismissSharedRun,
    onRetrySharedPlace,
    onTruncateSharedRun,
    onRegisterTaskActions,
}) {
    const { pushStatus } = sharedSettings;
    const { confirmCaptureSelection, warningDialog: squareSelectionWarningDialog } = useSquareSelectionWarning(pushStatus);
    const [currentPage, setCurrentPage] = useState("home");
    const [comfyBaseUrl, setComfyBaseUrl] = usePersistedState("comfy_base_url", "");
    const [comfyConnected, setComfyConnected] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const [connectError, setConnectError] = useState("");
    const [serverWorkflows, setServerWorkflows] = useState([]);
    const [objectInfo, setObjectInfo] = useState(null);
    const [selectedWorkflowId, setSelectedWorkflowId] = usePersistedState("comfy_selected_workflow_id", "");
    const [workflowDetail, setWorkflowDetail] = useState(null);
    const [workflowMessage, setWorkflowMessage] = useState("");
    const [fieldValues, setFieldValues] = usePersistedState("comfy_field_values", {});
    const [batchSizeRaw, setBatchSizeRaw] = usePersistedState("comfy_batch_size", 1);
    const batchSize = normalizeComfyBatchSize(batchSizeRaw);
    const setBatchSize = useCallback((value) => {
        setBatchSizeRaw((current) => normalizeComfyBatchSize(typeof value === "function" ? value(normalizeComfyBatchSize(current)) : value));
    }, [setBatchSizeRaw]);
    const [pendingUploads, setPendingUploads] = useState({});
    const [capturingImageKey, setCapturingImageKey] = useState("");
    const [runs, setRuns] = useState([]);
    const [submitting, setSubmitting] = useState(false);
    const submittingRef = useRef(false);
    const pendingUploadsRef = useRef(pendingUploads || {});
    const runAbortRefs = useRef({});
    const runCancelRefs = useRef({});
    const runReleaseRefs = useRef({});
    const cancelledPromptIdsRef = useRef(new Set());
    const autoPlaceQueueRef = useRef(Promise.resolve());
    const workflowLoadSeqRef = useRef(0);
    const selectedWorkflowIdRef = useRef(selectedWorkflowId || "");
    const loadingWorkflowIdRef = useRef("");
    const objectInfoRef = useRef(objectInfo);

    const workflowList = useMemo(() => serverWorkflows, [serverWorkflows]);
    const imageRows = useMemo(() => workflowDetail?.imageRows || [], [workflowDetail]);
    const paramRows = useMemo(() => workflowDetail?.paramRows || [], [workflowDetail]);
    const workflowUploadId = comfyWorkflowUploadId(workflowDetail, selectedWorkflowId);
    const activePendingUploads = useMemo(
        () => filterComfyUploadsForWorkflow(pendingUploads, workflowUploadId),
        [pendingUploads, workflowUploadId]
    );
    const hasRunningRuns = useMemo(() => runs.some((run) => run.status === "running"), [runs]);
    const taskRunsForQueue = Array.isArray(sharedTaskRuns) ? sharedTaskRuns : runs;

    const updateRun = useCallback((runId, patch) => {
        setRuns((prev) => prev.map((run) => (run.id === runId ? { ...run, ...patch } : run)));
    }, []);

    const cancelComfyPromptOnce = useCallback((targetBaseUrl, promptId) => {
        const id = String(promptId || "").trim();
        const dedupeKey = `${String(targetBaseUrl || "").trim()}::${id}`;
        if (!id || cancelledPromptIdsRef.current.has(dedupeKey)) return;
        cancelledPromptIdsRef.current.add(dedupeKey);
        if (cancelledPromptIdsRef.current.size > 500) {
            const first = cancelledPromptIdsRef.current.values().next().value;
            if (first !== undefined) cancelledPromptIdsRef.current.delete(first);
        }
        cancelComfyPrompt(targetBaseUrl, id).catch(() => {});
    }, []);

    useEffect(() => {
        pendingUploadsRef.current = pendingUploads || {};
    }, [pendingUploads]);

    useEffect(() => {
        if (activeProduct === "comfy") setCurrentPage("home");
    }, [activeProduct]);

    useEffect(() => {
        if (!hasRunningRuns) return undefined;
        const timer = setInterval(() => {
            setRuns((prev) => prev.map((run) => run.status === "running" ? { ...run, elapsedSec: elapsedSeconds(run.startTime) } : run));
        }, 500);
        return () => clearInterval(timer);
    }, [hasRunningRuns]);

    useEffect(() => {
        const prune = () => setRuns((prev) => pruneCompletedRhRuns(prev));
        prune();
        const timer = setInterval(prune, 15000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        if (typeof onRunsChange === "function") onRunsChange(runs);
    }, [runs, onRunsChange]);

    useEffect(() => {
        selectedWorkflowIdRef.current = selectedWorkflowId || "";
    }, [selectedWorkflowId]);

    useEffect(() => {
        objectInfoRef.current = objectInfo;
    }, [objectInfo]);

    const buildWorkflowDetail = useCallback((raw, item, values, objectInfoOverride = objectInfo) => {
        const parsed = parseComfyWorkflowJson(raw, item?.name, objectInfoOverride, values || {});
        const analyzed = analyzeComfyPrompt(parsed.prompt, objectInfoOverride, parsed.selectorRows);
        return { id: item?.id || "", name: parsed.name || item?.name, prompt: parsed.prompt, raw: parsed.raw, ...analyzed };
    }, [objectInfo]);

    const ensureWorkflowObjectInfo = useCallback(async (raw, currentInfo) => {
        const classTypes = extractComfyWorkflowClassTypes(raw);
        const missing = classTypes.filter((classType) => classType && !currentInfo?.[classType]);
        if (missing.length === 0) return currentInfo;
        setWorkflowMessage("正在读取 Comfy 节点...");
        const nextInfo = await fetchComfyObjectInfoForClasses(comfyBaseUrl, classTypes, currentInfo);
        objectInfoRef.current = nextInfo || null;
        setObjectInfo(objectInfoRef.current);
        return objectInfoRef.current;
    }, [comfyBaseUrl, setObjectInfo]);

    const loadWorkflowByItem = useCallback(async (item) => {
        const loadSeq = ++workflowLoadSeqRef.current;
        if (!item) {
            loadingWorkflowIdRef.current = "";
            setWorkflowDetail(null);
            setFieldValues({});
            return;
        }
        const itemId = item.id || "";
        loadingWorkflowIdRef.current = itemId;
        try {
            setWorkflowDetail(null);
            setFieldValues({});
            setWorkflowMessage("正在读取工作流...");
            const raw = await fetchComfyWorkflowJson(comfyBaseUrl, item.path, item.userId);
            if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== itemId) return;
            let detail;
            try {
                const nextObjectInfo = await ensureWorkflowObjectInfo(raw, objectInfoRef.current || objectInfo);
                if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== itemId) return;
                detail = buildWorkflowDetail(raw, item, {}, nextObjectInfo);
            } catch (error) {
                if (!isComfyWorkflowParseRetryable(error)) throw error;
                setWorkflowMessage("正在读取 Comfy 节点...");
                const classTypes = extractComfyWorkflowClassTypes(raw);
                const freshObjectInfo = classTypes.length
                    ? await fetchComfyObjectInfoForClasses(comfyBaseUrl, classTypes, null)
                    : null;
                if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== itemId) return;
                objectInfoRef.current = freshObjectInfo || null;
                setObjectInfo(objectInfoRef.current);
                detail = buildWorkflowDetail(raw, item, {}, objectInfoRef.current);
            }
            loadingWorkflowIdRef.current = "";
            setWorkflowDetail(detail);
            setFieldValues(initialComfyFieldValues(detail.paramRows));
            setWorkflowMessage(`已加载：${detail.name}`);
            pushStatus(`已加载 Comfy 工作流：${detail.name}`, 3000);
        } catch (error) {
            if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== itemId) return;
            loadingWorkflowIdRef.current = "";
            const msg = error?.message || String(error);
            setWorkflowDetail(null);
            setWorkflowMessage(msg);
            pushStatus(`读取工作流失败：${msg}`, 6000);
        }
    }, [buildWorkflowDetail, comfyBaseUrl, ensureWorkflowObjectInfo, objectInfo, pushStatus, setFieldValues]);

    const refreshCloudData = useCallback(async (baseUrlOverride) => {
        const targetBaseUrl = baseUrlOverride || comfyBaseUrl;
        if (!normalizeComfyBaseUrl(targetBaseUrl)) {
            setWorkflowMessage("请先填写 Comfy UI 地址");
            return null;
        }
        let nodeCount = Object.keys(objectInfoRef.current || {}).length;
        let nextObjectInfo = objectInfoRef.current || null;
        try {
            const res = await fetchComfyWorkflowList(targetBaseUrl);
            const workflows = res.workflows || [];
            setServerWorkflows(workflows);
            const nodeLine = nodeCount > 0 ? ` · 云端节点 ${nodeCount} 个` : "";
            setWorkflowMessage(res.ok ? `服务器工作流 ${workflows.length} 个${nodeLine}` : (res.message || `未读取到服务器工作流${nodeLine}`));
            if (!res.ok && res.message) pushStatus(`工作流列表读取失败：${res.message}`, 5000);
            return { objectInfo: nextObjectInfo, workflows };
        } catch (error) {
            setWorkflowMessage(nodeCount > 0 ? `未读取到服务器工作流 · 云端节点 ${nodeCount} 个` : "未读取到服务器工作流");
            pushStatus(`刷新工作流失败：${error?.message || error}`, 5000);
            return { objectInfo: nextObjectInfo, workflows: [] };
        }
    }, [comfyBaseUrl, pushStatus]);

    const refreshCloudDataAndDefaults = useCallback(async () => {
        const loadSeq = ++workflowLoadSeqRef.current;
        const targetId = selectedWorkflowId;
        const cloud = await refreshCloudData();
        if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== targetId) return;
        const baseUrl = normalizeComfyBaseUrl(comfyBaseUrl);
        if (!baseUrl || !targetId) return;
        const workflows = cloud?.workflows?.length ? cloud.workflows : workflowList;
        const item = workflows.find((w) => w.id === targetId) || workflowDetail;
        if (!item?.path) return;
        try {
            setWorkflowMessage("正在刷新工作流默认参数...");
            const raw = await fetchComfyWorkflowJson(baseUrl, item.path, item.userId);
            if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== targetId) return;
            const nextObjectInfo = await ensureWorkflowObjectInfo(raw, cloud?.objectInfo ?? objectInfoRef.current ?? objectInfo);
            if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== targetId) return;
            const detail = buildWorkflowDetail(raw, item, {}, nextObjectInfo);
            setWorkflowDetail(detail);
            setFieldValues(initialComfyFieldValues(detail.paramRows));
            setWorkflowMessage(`已刷新默认参数：${detail.name}`);
            pushStatus(`已刷新默认参数：${detail.name}`, 3000);
        } catch (error) {
            if (loadSeq !== workflowLoadSeqRef.current || selectedWorkflowIdRef.current !== targetId) return;
            const msg = error?.message || String(error);
            setWorkflowMessage(msg);
            pushStatus(`刷新默认参数失败：${msg}`, 6000);
        }
    }, [buildWorkflowDetail, comfyBaseUrl, ensureWorkflowObjectInfo, objectInfo, pushStatus, refreshCloudData, selectedWorkflowId, setFieldValues, workflowDetail, workflowList]);

    const connect = useCallback(async () => {
        setConnecting(true);
        setConnectError("");
        try {
            const res = await testComfyConnection(comfyBaseUrl);
            setComfyBaseUrl(res.baseUrl);
            setComfyConnected(true);
            pushStatus("Comfy UI 已连接", 3000);
            await refreshCloudData(res.baseUrl);
        } catch (error) {
            const msg = error?.message || String(error);
            setComfyConnected(false);
            setConnectError(`连接失败：${msg}`);
            pushStatus(`Comfy UI 连接失败：${msg}`, 6000);
        } finally {
            setConnecting(false);
        }
    }, [comfyBaseUrl, pushStatus, refreshCloudData, setComfyBaseUrl]);

    const selectWorkflow = useCallback((id) => {
        const nextId = id || "";
        selectedWorkflowIdRef.current = nextId;
        setSelectedWorkflowId(nextId);
        const item = workflowList.find((w) => w.id === id);
        void loadWorkflowByItem(item || null);
    }, [loadWorkflowByItem, setSelectedWorkflowId, workflowList]);

    useEffect(() => {
        if (!comfyConnected || !selectedWorkflowId || workflowDetail?.id === selectedWorkflowId) return;
        if (loadingWorkflowIdRef.current === selectedWorkflowId) return;
        const item = workflowList.find((w) => w.id === selectedWorkflowId);
        if (item) void loadWorkflowByItem(item);
    }, [comfyConnected, selectedWorkflowId, workflowList, workflowDetail?.id, loadWorkflowByItem]);

    useEffect(() => {
        if (!objectInfo || !workflowDetail?.raw) return;
        const detail = buildWorkflowDetail(workflowDetail.raw, workflowDetail, fieldValues);
        setWorkflowDetail((prev) => (prev?.id === workflowDetail.id ? detail : prev));
        setFieldValues((prev) => {
            const next = initialComfyFieldValues(detail.paramRows);
            for (const key of Object.keys(next)) {
                if (Object.prototype.hasOwnProperty.call(prev || {}, key)) next[key] = prev[key];
            }
            return next;
        });
    }, [buildWorkflowDetail, objectInfo, workflowDetail?.id, workflowDetail?.raw, setFieldValues]);

    const setField = useCallback((key, value) => {
        const row = paramRows.find((item) => item.key === key);
        const next = { ...fieldValues };
        if (row?.comfyControl === "RGTHREE_GROUP_TOGGLE" && /^(max one|always one)$/i.test(String(row.toggleRestriction || "").trim()) && value) {
            for (const item of paramRows) {
                if (item.nodeId === row.nodeId && item.comfyControl === "RGTHREE_GROUP_TOGGLE") next[item.key] = false;
            }
        }
        next[key] = value;
        if (workflowDetail?.raw && row?.comfyControl) {
            const detail = buildWorkflowDetail(workflowDetail.raw, workflowDetail, next);
            setWorkflowDetail(detail);
            setFieldValues({ ...initialComfyFieldValues(detail.paramRows), ...next });
            return;
        }
        setFieldValues(next);
    }, [buildWorkflowDetail, fieldValues, paramRows, setFieldValues, workflowDetail]);

    const saveCapture = useCallback((key, capture, prefix, placeContext = null) => {
        if (!workflowUploadId || (selectedWorkflowId && workflowDetail?.id !== selectedWorkflowId)) return false;
        const currentUploads = filterComfyUploadsForWorkflow(pendingUploadsRef.current, workflowUploadId);
        const record = scopedComfyUpload(
            uploadRecordFromCapture(capture, currentUploads[key], prefix, placeContext),
            workflowUploadId,
            workflowDetail?.name,
            key
        );
        if (!record) return false;
        const storageKey = comfyUploadStorageKey(workflowUploadId, key);
        setPendingUploads((prev) => {
            const next = { ...prev, [storageKey]: record };
            if (storageKey !== key) delete next[key];
            pendingUploadsRef.current = next;
            return next;
        });
        return true;
    }, [selectedWorkflowId, setPendingUploads, workflowDetail?.id, workflowDetail?.name, workflowUploadId]);

    const clearImageByKey = useCallback((key) => {
        const storageKey = comfyUploadStorageKey(workflowUploadId, key);
        setPendingUploads((prev) => {
            const next = { ...prev };
            delete next[storageKey];
            if (storageKey !== key) delete next[key];
            pendingUploadsRef.current = next;
            return next;
        });
    }, [setPendingUploads, workflowUploadId]);

    const captureImage = useCallback(async (row, index) => {
        const key = row.key || comfyRowKey(row.nodeId, row.fieldName);
        const label = `图${index + 1}`;
        const shouldCapture = await confirmCaptureSelection({ mode: "canvas", clearCapture: () => clearImageByKey(key) });
        if (!shouldCapture) return;
        setCapturingImageKey(key);
        try {
            pushStatus(`${label} 正在捕获图像...`, 0);
            const placeContext = await recordComfyPlaceContext();
            const capture = await doComfyFullCapture(sharedSettings.uploadLongEdgeMax, sharedSettings.uploadImageFormat);
            const frozenCapture = await materializeComfyCapture(capture);
            pushStatus(saveCapture(key, frozenCapture, "comfy-capture", placeContext) ? `${label} 捕获成功` : `${label} 捕获失败：未获取到图像`, 3000);
        } catch (error) {
            pushStatus(`${label} 捕获失败：${error?.message || error}`, 5000);
        } finally {
            setCapturingImageKey((current) => (current === key ? "" : current));
        }
    }, [clearImageByKey, confirmCaptureSelection, pushStatus, saveCapture, sharedSettings.uploadImageFormat, sharedSettings.uploadLongEdgeMax]);

    const clearImage = useCallback((row) => {
        const key = row.key || comfyRowKey(row.nodeId, row.fieldName);
        clearImageByKey(key);
    }, [clearImageByKey]);

    const enqueueAutoPlace = useCallback((savedFileNames, groupName, bounds, placeToken, docId, options = {}) => {
        const prev = autoPlaceQueueRef.current.catch(() => {});
        const next = prev.then(() => performAutoPlace(savedFileNames, groupName, bounds, placeToken, docId, { force: true, group: options.group !== false }));
        autoPlaceQueueRef.current = next.catch(() => {});
        return next;
    }, []);

    const run = useCallback(async (repeatCount = 1) => {
        if (submittingRef.current) return;
        const repeats = resolveComfyTotalRuns(repeatCount, batchSize);
        const baseUrl = normalizeComfyBaseUrl(comfyBaseUrl);
        if (!comfyConnected || !baseUrl) return pushStatus("请先连接 Comfy UI", 4000);
        if (!workflowDetail?.prompt) return pushStatus("请先选择工作流", 4000);
        if (selectedWorkflowId && workflowDetail.id && workflowDetail.id !== selectedWorkflowId) return pushStatus("工作流正在加载，请稍后再运行", 4000);
        const runWorkflowId = comfyWorkflowUploadId(workflowDetail, selectedWorkflowId);
        if (!runWorkflowId) return pushStatus("工作流正在加载，请稍后再运行", 4000);
        const runFieldValues = { ...fieldValues };
        const runObjectInfo = objectInfo;
        // Use the already-rendered detail so capture keys cannot change between load and submit.
        const runDetail = workflowDetail;
        if (String(runDetail?.id || "") !== String(runWorkflowId)) return pushStatus("工作流正在加载，请稍后再运行", 4000);
        const runImageRows = runDetail?.imageRows || imageRows;
        const runParamRows = runDetail?.paramRows || paramRows;
        const runName = runDetail.name || workflowDetail.name || "Comfy UI";
        const runPendingUploads = filterComfyUploadsForWorkflow(pendingUploadsRef.current, runWorkflowId);
        const missing = firstComfyImageMissing(runImageRows, runPendingUploads);
        if (missing) return pushStatus(missing, 4000);
        submittingRef.current = true;
        setSubmitting(true);
        let submitLockReleased = false;
        const releaseSubmitLock = () => {
            if (submitLockReleased) return;
            submitLockReleased = true;
            submittingRef.current = false;
            setSubmitting(false);
        };
        const runId = `comfy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const runClientId = `${COMFY_CLIENT_ID}-${runId}`;
        const startTime = Date.now();
        const abortController = typeof AbortController !== "undefined" ? new AbortController() : null;
        if (abortController) runAbortRefs.current[runId] = abortController;
        runCancelRefs.current[runId] = false;
        runReleaseRefs.current[runId] = releaseSubmitLock;
        let initialUploads = {};
        try {
            initialUploads = await freezeComfyUploadsForRun(runPendingUploads);
        } catch (error) {
            releaseSubmitLock();
            delete runAbortRefs.current[runId];
            delete runCancelRefs.current[runId];
            delete runReleaseRefs.current[runId];
            return pushStatus(`捕获图冻结失败：${error?.message || error}`, 6000);
        }
        const uploadsForRun = initialUploads;
        try {
            assertComfyRunUploads(runImageRows, uploadsForRun, runWorkflowId);
        } catch (error) {
            releaseSubmitLock();
            delete runAbortRefs.current[runId];
            delete runCancelRefs.current[runId];
            delete runReleaseRefs.current[runId];
            return pushStatus(error?.message || String(error), 6000);
        }
        const initialUploadEstimate = buildComfyUploadEstimate(runImageRows, uploadsForRun);
        setRuns((prev) => [...prev, { id: runId, status: "running", progress: 0, stageText: "准备中", startTime, elapsedSec: 0, baseUrl, workflowName: runName, pendingUploads: compactPendingUploadsForTaskPreview(uploadsForRun), uploadEstimate: initialUploadEstimate, batchTotal: repeats, batchImageTotal: repeats, batchDone: 0, batchIndex: 0, taskIds: [] }]);
        const queuedPromptIds = [];
        const savedAll = [];
        const pendingPlaceFileNames = [];
        const groupedAutoPlaceFileNames = [];
        let batchImageTotal = repeats;
        let hadPlaceFailure = false;
        const isCancelled = () => runCancelRefs.current[runId] === true || abortController?.signal?.aborted;
        const throwIfCancelled = () => {
            if (isCancelled()) throw new Error("已取消");
        };
        try {
            updateRun(runId, { stageText: "检查 Comfy 连接", progress: 2 });
            await ensureComfyReady(baseUrl);
            throwIfCancelled();
            let placeContext = null;
            if (!placeContext && runImageRows[0]) {
                const firstRow = runImageRows[0];
                const firstKey = firstRow.key || comfyRowKey(firstRow.nodeId, firstRow.fieldName);
                placeContext = comfyPlaceContextFromUpload(uploadsForRun[firstKey]);
            }
            if (!placeContext) placeContext = await recordComfyPlaceContext();
            throwIfCancelled();
            updateRun(runId, { stageText: "上传图片", progress: 15 });
            const token = getEffectiveResultFolderToken(RESULT_WORKBENCH_COMFY);
            let folder = null;
            if (token) {
                try { folder = await uxpFs.getEntryForPersistentToken(token); } catch (_) { folder = null; }
            }
            let placeToken = token;
            if (!folder) {
                folder = await getTempResultFolder();
                placeToken = folder?.token ?? null;
            }
            if (!folder || !placeToken) throw new Error("无法访问回图缓存");
            const inputSubfolder = `xlrh_${comfySafeRunSuffix(runId)}`;
            const uploadedByKeyForRun = {};
            const uploadDebugByKeyForRun = {};
            for (const row of runImageRows) {
                throwIfCancelled();
                const rowKey = row.key || comfyRowKey(row.nodeId, row.fieldName);
                const slot = uploadsForRun[rowKey];
                if (!slot?.base64 && !slot?.uploadSessionId) continue;
                uploadDebugByKeyForRun[rowKey] = { frozen: comfyUploadDebug(slot) };
                uploadedByKeyForRun[rowKey] = await uploadComfyImage(baseUrl, {
                    ...slot,
                    subfolder: inputSubfolder,
                    fileName: comfyRunFileName(slot.fileName, runId, rowKey),
                }, {
                    onRetry: ({ nextAttempt, maxAttempts }) => updateRun(runId, { stageText: `上传图片重试 ${nextAttempt}/${maxAttempts}`, progress: 15 }),
                });
                uploadDebugByKeyForRun[rowKey].uploaded = uploadedByKeyForRun[rowKey];
            }
            updateRun(runId, { stageText: repeats > 1 ? `并发提交 ${repeats} 个任务` : "提交工作流", progress: 32 });
            const promptItems = await Promise.all(Array.from({ length: repeats }, async (_, batchIndex) => {
                throwIfCancelled();
                const itemIndex = batchIndex + 1;
                const itemClientId = `${runClientId}-${itemIndex}`;
                const uploadedByKey = { ...uploadedByKeyForRun };
                const uploadDebugByKey = Object.fromEntries(Object.entries(uploadDebugByKeyForRun).map(([key, value]) => [key, { ...value }]));
                const prompt = buildComfyPromptForRun(runDetail.prompt, runImageRows, runParamRows, runFieldValues, uploadedByKey, runObjectInfo);
                const isolatedPrompt = isolateComfyOutputNames(
                    randomizeComfyPromptSeeds(prompt, runObjectInfo).prompt,
                    comfySafeRunSuffix(runId, itemIndex)
                );
                const promptForQueue = isolatedPrompt.prompt;
                const outputSuffix = isolatedPrompt.outputSuffix;
                const outputNodeIds = isolatedPrompt.outputNodeIds || [];
                if (!outputSuffix) throw new Error("当前 Comfy 工作流没有可隔离的图片输出节点，请使用 SaveImage/PreviewImage 或带图片输出的保存节点");
                return { itemIndex, clientId: itemClientId, prompt: promptForQueue, outputSuffix, outputNodeIds, inputDebug: comfyPromptImageInputDebug(promptForQueue), uploadDebugByKey };
            }));
            const queuedList = [];
            const submitResults = await Promise.all(promptItems.map((promptItem, batchIndex) => (async () => {
                throwIfCancelled();
                const queued = await queueComfyPrompt(baseUrl, promptItem.prompt, promptItem.clientId, null);
                const item = { ...promptItem, promptId: queued.prompt_id };
                queuedList[batchIndex] = item;
                queuedPromptIds.push(item.promptId);
                updateRun(runId, { taskId: queuedPromptIds[0], taskIds: queuedPromptIds.slice(), stageText: repeats > 1 ? `已提交 ${queuedPromptIds.length}/${repeats}` : "已提交", progress: Math.min(45, 32 + Math.round(queuedPromptIds.length * 13 / repeats)) });
            })().then(() => null, (error) => error)));
            const submitError = submitResults.find(Boolean);
            if (submitError) throw submitError;
            const submittedList = queuedList.filter(Boolean);
            releaseSubmitLock();
            updateRun(runId, { taskId: queuedPromptIds[0], taskIds: queuedPromptIds.slice(), batchIndex: submittedList.length, stageText: repeats > 1 ? `等待云端 0/${repeats}` : "等待云端", progress: 45 });

            let completedRuns = 0;
            let resultQueue = Promise.resolve();
            const itemFailures = [];
            const handleComfyResult = async ({ itemIndex, promptId, result, outputSuffix, inputDebug, uploadDebugByKey }) => {
                throwIfCancelled();
                completedRuns += 1;
                const ownedResult = filterComfyResultBySuffix(result, outputSuffix);
                if (outputSuffix && ownedResult.urls.length === 0) {
                    throw new Error(`Comfy 回图归属校验失败：任务 ${itemIndex}/${repeats} 没有拿到属于本次提交的图片`);
                }
                const resultUrls = ownedResult.urls || [];
                const resultImages = ownedResult.images || [];
                const resultRemoteUrls = ownedResult.remoteUrls || [];
                const resultCount = resultUrls.length;
                if (resultCount > 0) batchImageTotal = Math.max(batchImageTotal, resultCount * repeats);
                updateRun(runId, { batchImageTotal, stageText: repeats > 1 ? `保存回图 ${completedRuns}/${repeats}` : "保存回图", progress: Math.min(92, 68 + Math.round(completedRuns * 20 / repeats)) });
                const savedFileNames = [];
                for (let i = 0; i < resultUrls.length; i += 1) {
                    throwIfCancelled();
                    const image = resultImages[i] || null;
                    const saved = await saveImageWithBounds(folder, resultUrls[i], savedAll.length + i + 1, {
                        bounds: placeContext?.bounds ?? null,
                        docId: placeContext?.docId ?? null,
                        runningHubAppName: runName,
                        fileNameSuffix: comfyResultFileSuffix(runId, itemIndex, i + 1),
                        resultSidecar: {
                            platform: "comfy",
                            runId,
                            promptId,
                            itemIndex,
                            outputSuffix,
                            inputDebug,
                            uploadDebugByKey,
                            remoteUrl: resultRemoteUrls[i] || null,
                            output: image ? {
                                filename: image.filename || image.name || "",
                                type: image.type || "",
                                subfolder: image.subfolder || "",
                                nodeId: image.nodeId || "",
                                classType: image.classType || "",
                            } : null,
                        },
                    });
                    savedFileNames.push(saved.fileName);
                }
                throwIfCancelled();
                savedAll.push(...savedFileNames);
                if (savedAll.length > batchImageTotal) batchImageTotal = savedAll.length;
                notifyResultFilesChanged({ folderToken: placeToken });
                const autoReturnOn = readAutoReturnEnabled();
                const concurrentGroupOn = readConcurrentReturnGroupEnabled();
                const pendingForRun = pendingPlaceFileNames.concat(groupedAutoPlaceFileNames, savedFileNames);
                updateRun(runId, { batchDone: savedAll.length, batchImageTotal, placeSavedFileNames: pendingForRun, placeBounds: placeContext?.bounds ?? null, placeToken, placeDocId: placeContext?.docId ?? null, placeGroupName: `${runName} 生成`, placeGroupEnabled: repeats > 1 ? concurrentGroupOn : true });
                if (!autoReturnOn) {
                    pendingPlaceFileNames.push(...savedFileNames);
                    updateRun(runId, { placeStatus: "pending", placeSavedFileNames: pendingPlaceFileNames.slice() });
                    return;
                }
                if (!canAutoPlaceComfyResult(placeContext)) {
                    pendingPlaceFileNames.push(...savedFileNames);
                    updateRun(runId, { placeStatus: "pending", placeError: "未记录到回传位置", placeSavedFileNames: pendingPlaceFileNames.slice() });
                    return;
                }
                if (repeats > 1) {
                    groupedAutoPlaceFileNames.push(...savedFileNames);
                    updateRun(runId, { placeSavedFileNames: pendingPlaceFileNames.concat(groupedAutoPlaceFileNames) });
                    return;
                }
                try {
                    throwIfCancelled();
                    await enqueueAutoPlace(savedFileNames, `${runName} 生成`, placeContext?.bounds ?? null, placeToken, placeContext?.docId ?? null);
                    throwIfCancelled();
                    updateRun(runId, { placeStatus: pendingPlaceFileNames.length > 0 ? "pending" : "placed" });
                } catch (error) {
                    if (runCancelRefs.current[runId] === true || abortController?.signal?.aborted || String(error?.message || "") === "已取消") throw error;
                    const canRetry = error && typeof error === "object" && error.canRetry === true;
                    hadPlaceFailure = true;
                    if (canRetry) {
                        pendingPlaceFileNames.push(...savedFileNames);
                        updateRun(runId, { placeStatus: "pending", placeError: error.reason, placeSavedFileNames: pendingPlaceFileNames.slice() });
                    } else {
                        updateRun(runId, { placeStatus: pendingPlaceFileNames.length > 0 ? "pending" : "failed", placeError: error?.reason || error?.message || String(error) });
                    }
                }
            };
            const enqueueComfyResult = (payload) => {
                const next = resultQueue.catch(() => undefined).then(() => handleComfyResult(payload));
                resultQueue = next.catch(() => undefined);
                return next;
            };
            await Promise.all(submittedList.map(async ({ itemIndex, promptId, clientId, prompt: queuedPrompt, outputSuffix, outputNodeIds, inputDebug, uploadDebugByKey }) => {
                let reportedComfyProgress = false;
                try {
                    const result = await waitForComfyImages(baseUrl, promptId, {
                        clientId,
                        prompt: queuedPrompt,
                        outputSuffix,
                        outputNodeIds,
                        onProgress: () => {
                            if (reportedComfyProgress) return;
                            reportedComfyProgress = true;
                            updateRun(runId, { stageText: repeats > 1 ? `云端执行中 ${completedRuns}/${repeats}` : "执行中", progress: Math.min(88, 55 + Math.round(completedRuns * 24 / repeats)) });
                        },
                        onQueueStatus: ({ state }) => {
                            const label = state === "pending" ? "Comfy 排队中" : "Comfy 执行中";
                            const elapsedSec = Math.max(0, Math.floor(elapsedSeconds(startTime)));
                            const text = repeats > 1
                                ? `${label} ${completedRuns}/${repeats} · ${elapsedSec}s`
                                : `${label} · ${elapsedSec}s`;
                            updateRun(runId, { stageText: text, progress: Math.min(88, 55 + Math.round(completedRuns * 24 / repeats)) });
                        },
                        pollMs: 1500,
                        signal: abortController?.signal,
                    });
                    await enqueueComfyResult({ itemIndex, promptId, result, outputSuffix, inputDebug, uploadDebugByKey });
                } catch (error) {
                    if (abortController?.signal?.aborted || runCancelRefs.current[runId] === true) throw error;
                    itemFailures.push({ itemIndex, promptId, message: error?.message || String(error) });
                }
            }));
            throwIfCancelled();
            if (savedAll.length === 0 && itemFailures.length > 0) {
                throw new Error(itemFailures[0]?.message || "Comfy 批量任务全部失败");
            }
            const finalAutoReturnOn = readAutoReturnEnabled();
            const finalConcurrentGroupOn = readConcurrentReturnGroupEnabled();
            if (finalAutoReturnOn && repeats > 1 && groupedAutoPlaceFileNames.length > 0 && canAutoPlaceComfyResult(placeContext)) {
                throwIfCancelled();
                updateRun(runId, { stageText: "回传到 PS", progress: 95, placeSavedFileNames: pendingPlaceFileNames.concat(groupedAutoPlaceFileNames) });
                try {
                    await enqueueAutoPlace(groupedAutoPlaceFileNames.slice(), `${runName} 生成`, placeContext?.bounds ?? null, placeToken, placeContext?.docId ?? null, { group: finalConcurrentGroupOn });
                    throwIfCancelled();
                    groupedAutoPlaceFileNames.length = 0;
                    updateRun(runId, { placeStatus: pendingPlaceFileNames.length > 0 ? "pending" : "placed", placeSavedFileNames: pendingPlaceFileNames.slice() });
                } catch (error) {
                    if (runCancelRefs.current[runId] === true || abortController?.signal?.aborted || String(error?.message || "") === "已取消") throw error;
                    const canRetry = error && typeof error === "object" && error.canRetry === true;
                    hadPlaceFailure = true;
                    if (canRetry) {
                        pendingPlaceFileNames.push(...groupedAutoPlaceFileNames);
                        groupedAutoPlaceFileNames.length = 0;
                        updateRun(runId, { placeStatus: "pending", placeError: error.reason, placeSavedFileNames: pendingPlaceFileNames.slice() });
                    } else {
                        groupedAutoPlaceFileNames.length = 0;
                        updateRun(runId, { placeStatus: pendingPlaceFileNames.length > 0 ? "pending" : "failed", placeError: error?.reason || error?.message || String(error) });
                    }
                }
            }
            if (groupedAutoPlaceFileNames.length > 0) {
                pendingPlaceFileNames.push(...groupedAutoPlaceFileNames);
                groupedAutoPlaceFileNames.length = 0;
                updateRun(runId, { placeStatus: "pending", placeError: finalAutoReturnOn ? "未记录到回传位置" : "", placeSavedFileNames: pendingPlaceFileNames.slice() });
            }
            const placePatch = pendingPlaceFileNames.length > 0
                ? { placeStatus: "pending", placeSavedFileNames: pendingPlaceFileNames.slice(), placeBounds: placeContext?.bounds ?? null, placeToken, placeDocId: placeContext?.docId ?? null, placeGroupName: `${runName} 生成`, placeGroupEnabled: repeats > 1 ? finalConcurrentGroupOn : true }
                : { placeStatus: finalAutoReturnOn ? (hadPlaceFailure ? "failed" : "placed") : "pending" };
            throwIfCancelled();
            updateRun(runId, { status: "success", progress: 100, stageText: "已完成", completedAt: Date.now(), batchDone: savedAll.length, batchImageTotal, ...placePatch });
            pushStatus(finalAutoReturnOn
                ? `Comfy 已完成并保存 ${savedAll.length} 张${itemFailures.length > 0 ? `，${itemFailures.length} 个任务失败` : ""}`
                : `Comfy 已完成，自动回传已关闭${itemFailures.length > 0 ? `，${itemFailures.length} 个任务失败` : ""}`, 6000);
            playSound({ fileName: readSuccessSoundFile(sharedSettings.successSoundFile) });
        } catch (error) {
            const msg = error?.message || String(error);
            const cancelled = runCancelRefs.current[runId] === true;
            abortController?.abort?.();
            if (queuedPromptIds.length > 0) {
                queuedPromptIds.forEach((promptId) => cancelComfyPromptOnce(baseUrl, promptId));
            }
            updateRun(runId, { status: cancelled ? "cancelled" : "error", progress: 100, stageText: msg, completedAt: Date.now() });
            if (cancelled) pushStatus("Comfy 任务已取消", 3000);
            else {
                playSoundFail({ fileName: readFailSoundFile(sharedSettings.failSoundFile) });
                pushStatus(`Comfy 运行失败：${msg}`, 7000);
            }
        } finally {
            delete runAbortRefs.current[runId];
            delete runCancelRefs.current[runId];
            delete runReleaseRefs.current[runId];
            releaseSubmitLock();
        }
    }, [comfyBaseUrl, comfyConnected, selectedWorkflowId, workflowDetail, imageRows, workflowUploadId, pushStatus, updateRun, sharedSettings.successSoundFile, sharedSettings.failSoundFile, paramRows, fieldValues, objectInfo, enqueueAutoPlace, batchSize, cancelComfyPromptOnce]);

    const dismissRun = useCallback((id) => {
        const runItem = runs.find((run) => run.id === id);
        if (runItem?.status === "running") runCancelRefs.current[id] = true;
        runAbortRefs.current[id]?.abort?.();
        runReleaseRefs.current[id]?.();
        delete runAbortRefs.current[id];
        delete runReleaseRefs.current[id];
        if (runItem?.status === "running") {
            const ids = Array.from(new Set([...(Array.isArray(runItem.taskIds) ? runItem.taskIds : []), runItem.taskId].filter(Boolean)));
            ids.forEach((taskId) => cancelComfyPromptOnce(runItem?.baseUrl || comfyBaseUrl, taskId));
            pushStatus("Comfy 取消请求已发送", 3000);
        }
        setRuns((prev) => prev.filter((run) => run.id !== id));
    }, [cancelComfyPromptOnce, comfyBaseUrl, pushStatus, runs]);
    const retryingPlaceIdsRef = useRef(new Set());
    const retryPlace = useCallback(async (id) => {
        if (retryingPlaceIdsRef.current.has(id)) return;
        const runItem = runs.find((run) => run.id === id);
        if (!runItem || runItem.status === "running" || runItem.placeStatus !== "pending" || !runItem?.placeSavedFileNames || !runItem.placeToken) return;
        retryingPlaceIdsRef.current.add(id);
        try {
            pushStatus("正在重试贴回图片...", 3000);
            await enqueueAutoPlace(runItem.placeSavedFileNames, runItem.placeGroupName || "Comfy UI 生成", runItem.placeBounds, runItem.placeToken, runItem.placeDocId, { group: runItem.placeGroupEnabled !== false });
            updateRun(id, { placeStatus: "placed", placeError: null });
            pushStatus("贴回成功", 3000);
        } catch (error) {
            updateRun(id, { placeError: error?.reason || error?.message || String(error) });
            pushStatus(`贴回失败：${error?.reason || error?.message || error}`, 5000);
        } finally {
            retryingPlaceIdsRef.current.delete(id);
        }
    }, [enqueueAutoPlace, pushStatus, runs, updateRun]);

    useEffect(() => {
        if (typeof onRegisterTaskActions !== "function") return undefined;
        return onRegisterTaskActions({ dismiss: dismissRun, retryPlace });
    }, [dismissRun, onRegisterTaskActions, retryPlace]);

    const dismissQueueRun = useCallback((platformOrRunId, maybeRunId) => {
        const runId = maybeRunId ?? platformOrRunId;
        const platform = maybeRunId ? platformOrRunId : (taskRunsForQueue.find((run) => run.id === runId)?.platform || "comfy");
        if (onDismissSharedRun) onDismissSharedRun(platform, runId);
        else dismissRun(runId);
    }, [dismissRun, onDismissSharedRun, taskRunsForQueue]);

    const retryQueuePlace = useCallback((platformOrRunId, maybeRunId) => {
        const runId = maybeRunId ?? platformOrRunId;
        const platform = maybeRunId ? platformOrRunId : (taskRunsForQueue.find((run) => run.id === runId)?.platform || "comfy");
        if (onRetrySharedPlace) onRetrySharedPlace(platform, runId);
        else retryPlace(runId);
    }, [onRetrySharedPlace, retryPlace, taskRunsForQueue]);

    const truncateQueueRun = useCallback((platformOrRunId, maybeRunId) => {
        const runId = maybeRunId ?? platformOrRunId;
        const platform = maybeRunId ? platformOrRunId : (taskRunsForQueue.find((run) => run.id === runId)?.platform || "comfy");
        onTruncateSharedRun?.(platform, runId);
    }, [onTruncateSharedRun, taskRunsForQueue]);

    const state = { comfyBaseUrl, setComfyBaseUrl, comfyConnected, connecting, connectError, workflowList, workflowMessage, selectedWorkflowId, workflowDetail, imageRows, paramRows, fieldValues, batchSize, pendingUploads: activePendingUploads, capturingImageKey, runs, queueRuns: taskRunsForQueue, submitting };
    const actions = { setComfyBaseUrl, connect, selectWorkflow, run, setField, setBatchSize, captureImage, clearImage, dismissRun, retryPlace, dismissQueueRun, retryQueuePlace, truncateQueueRun };
    const isHome = currentPage === "home";

    return (
        <>
            {squareSelectionWarningDialog}
            <ComfyTopBar isSettingsOpen={!isHome} onToggleView={() => setCurrentPage((p) => p === "home" ? "settings" : "home")} onRefresh={refreshCloudDataAndDefaults} />
            <div style={{ flex: 1, minHeight: 0, overflow: "visible", display: isHome ? "flex" : "none", flexDirection: "column", background: "transparent" }}>
                <ComfyHome state={state} actions={actions} />
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: "visible", display: isHome ? "none" : "block", background: "transparent" }}>
                <ComfySettings props={sharedSettings} />
            </div>
        </>
    );
}
