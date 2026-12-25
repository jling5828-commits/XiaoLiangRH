import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { core, app } from "photoshop";
import { usePersistedState } from "../hooks/usePersistedState.js";
import { isInWebView, photoshop, xiaoliangRhPeekUploadSessionRawBase64, xiaoliangRhReleaseUploadSession } from "../bridge/uxpBridge.js";
import { captureAll, computeRhPlaceContextBoundsSync } from "../components/ImageUpload/captureUtils.js";
import { useSquareSelectionWarning } from "../components/ImageUpload/SquareSelectionWarning.jsx";
import { CustomSelect } from "../components/CustomSelect.jsx";
import { TaskPreviewThumb } from "../components/shared/TaskPreviewLightbox.jsx";
import { taskRunBatchText, taskRunCanTruncate, taskRunElapsedText, taskRunPlatform, taskRunPlatformLabel, taskRunPreviewBase64, taskRunStatusClass, taskRunSubmitTime, taskRunTitle } from "../components/shared/taskRunDisplay.js";
import { taskQueueErrorText } from "../components/shared/taskErrorMessage.js";
import { SettingsCard } from "../components/settings/SettingsCard.jsx";
import { IconSettingKey, IconSettingSpark } from "../components/settings/Arch3SettingsTabs.jsx";
import { RhImagePreviewField } from "../runninghub/ui/RhImagePreviewField.jsx";
import { IconExternalLink, RhSecureKeyField } from "../runninghub/ui/RhApiKeySettingsBlock.jsx";
import { normalizeRhImageLongEdgeMax } from "../runninghub/rhImageLongEdge.js";
import { RH_PS_CAPTURE_JPEG_QUALITY, base64ByteLength, normalizeRhUploadImageFormat, rhCaptureFileName, stripBase64FromDataUrl } from "../runninghub/ui/xlrhRhWorkPanelLogic.js";
import { RESULT_WORKBENCH_BANANA, getEffectiveResultFolderToken } from "../utils/resultFolderTokens.js";
import { getTempResultFolder, saveImageWithBounds } from "../utils/imageSaver.js";
import { performAutoPlace } from "../utils/autoPlace.js";
import { notifyResultFilesChanged } from "../utils/resultFilesSync.js";
import { safeOpenExternal } from "../utils/safeOpenExternal.js";
import { logRuntimeEvent } from "../utils/runtimeLogger.js";
import { playSound, playSoundFail } from "../utils/playSound.js";
import {
    readAutoReturnEnabled,
    readConcurrentReturnGroupEnabled,
    readFailSoundFile,
    readSuccessSoundFile,
} from "../utils/sharedInteractionSettings.js";
import { compactPendingUploadsForTaskPreview, pruneCompletedRhRuns } from "../runninghub/hooks/xlrhRunQueueRecords.js";
import { ComfySettings } from "../comfy/ComfyShell.jsx";
import { BANANA_AJI_ENDPOINTS, BANANA_GRS_ENDPOINT, BANANA_THIRD_PROTOCOL_ARK, BANANA_THIRD_PROTOCOL_GEMINI, BANANA_THIRD_PROTOCOL_OPENAI, cancelGoogleGeminiBatchJob, fetchBananaBalance, fetchBananaModels, fetchBananaPricing, isGoogleGeminiBatchEligible, normalizeBananaBaseUrl, normalizeBananaThirdModelOptions, probeBananaProvider, resolveBananaRunConfig, resolveBananaThirdInterface, runBananaImage, runGoogleGeminiBatchImage } from "./bananaApi.js";
import { fetchBananaLlmModels, startBananaLlmCompletion, testBananaLlm } from "./bananaLlm.js";
import { listBananaPromptGuides, openBananaPromptGuideFolder, readBananaPromptGuide, replaceBananaPromptGuide } from "./bananaPromptGuides.js";
const {
    bananaEffectiveThirdProtocol,
    bananaThirdNativeSizeCapability,
    bananaThirdProviderWebsiteUrl,
    GOOGLE_GEMINI_API_BASE_URL,
    GOOGLE_GEMINI_CONSOLE_URL,
    isGoogleGeminiApiProvider,
    isGoogleImagenModel,
    isTencentTokenHubImageModel,
    isTencentTokenHubImageProvider,
} = require("./bananaThirdProviderRules.js");
const { tencentTokenHubAcceptsReferenceImages } = require("./bananaTencentTokenHub.js");
const { bananaGrsNativeSizeCapability } = require("./bananaGrsRequest.js");
const { mergeBananaAjiModelCatalog } = require("./bananaModelCatalog.js");
const { createBananaConcurrentResultGate } = require("./bananaConcurrentResults.js");
const { bananaLlmCredentialFingerprint, buildPromptOptimizationInput } = require("./bananaLlmRules.js");
const {
    bananaBalanceDisplayState,
    bananaBalanceFailureRecord,
    bananaProviderScopeKey,
    formatBananaCurrencyAmount,
    isBananaBalanceUnsupportedError,
    migrateBananaProviderScopeEntry,
} = require("./bananaBalanceState.js");
const {
    mergeBananaRecipeStripItems,
    normalizeBananaRecipes,
    removeBananaRecipe,
    upsertBananaRecipe,
} = require("./bananaRecipeRules.js");
import { DEFAULT_BANANA_PROMPT_PRESET_FILES } from "./defaultBananaPromptPresetBundle.js";
import "../components/WorkPanel/WorkPanel.css";
import "../components/ImageUpload/ImageUpload.css";
import "../runninghub/ui/RhWorkPanel.css";
import "../comfy/ComfyShell.css";
import "./BananaShell.css";

const uxpStorage = require("uxp").storage;
const uxpFs = uxpStorage.localFileSystem;
const uxpFormats = uxpStorage.formats;
const AJI = "aji";
const GRS = "grs";
const THIRD = "third";
const THIRD_PROVIDER_CLEAR_OPTION = "__banana_third_provider_clear__";
const THIRD_PROVIDER_HOME_OPTION_PREFIX = "__banana_third_provider_home__:";
const BANANA_PRESET_FOLDER = "banana_presets";
const BANANA_DEFAULT_PRESETS_APPLIED_KEY = "banana_prompt_default_presets_applied_v1";
const BANANA_AJI_CONTACT_QQ = "770466704";
const BANANA_GRS_API_KEY_URL = "https://grsai.com/zh/dashboard/api-keys";
const BANANA_ARK_CONSOLE_URL = "https://console.volcengine.com/";
const BANANA_NVIDIA_API_URL = "https://integrate.api.nvidia.com";
const BANANA_NVIDIA_CONSOLE_URL = "https://build.nvidia.com/explore/discover";
const BANANA_TENCENT_TOKENHUB_API_URL = "https://tokenhub.tencentmaas.com/v1";
const BANANA_TENCENT_TOKENHUB_CONSOLE_URL = "https://console.cloud.tencent.com/tokenhub";
const BANANA_GOOGLE_GEMINI_API_URL = GOOGLE_GEMINI_API_BASE_URL;
const BANANA_GOOGLE_GEMINI_CONSOLE_URL = GOOGLE_GEMINI_CONSOLE_URL;
const PROVIDER_LABELS = Object.freeze({ [AJI]: "AJI", [GRS]: "GRS", [THIRD]: "第三方" });
const BALANCE_UNSET = "-";
const BANANA_PARAM_MENU_Z_INDEX = 100020;
const BANANA_PROMPT_MENU_Z_INDEX = 100030;
const BANANA_PROMPT_HISTORY_LIMIT = 50;
const BANANA_PROMPT_IMAGE_LIMIT = 4;
const BANANA_MAIN_IMAGE_SLOT = "main";
const BANANA_REF_IMAGE_SLOTS = Object.freeze([
    { key: "image2", label: "图二" },
    { key: "image3", label: "图三" },
    { key: "image4", label: "图四" },
]);

function bananaHomeThirdProviderOption(id) {
    const value = String(id || "").trim();
    return value ? `${THIRD_PROVIDER_HOME_OPTION_PREFIX}${value}` : "";
}

function bananaHomeThirdProviderId(option) {
    const value = String(option || "");
    return value.startsWith(THIRD_PROVIDER_HOME_OPTION_PREFIX)
        ? value.slice(THIRD_PROVIDER_HOME_OPTION_PREFIX.length)
        : "";
}

const BANANA_DEFAULT_THIRD_ARK_PROVIDER = Object.freeze({
    id: "banana_third_volcengine_ark",
    name: "火山方舟豆包",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    apiKey: "",
});
const BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER = Object.freeze({
    id: "banana_third_nvidia_nim",
    name: "英伟达 NVIDIA",
    baseUrl: BANANA_NVIDIA_API_URL,
    apiKey: "",
});
const BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER = Object.freeze({
    id: "banana_third_tencent_tokenhub",
    name: "腾讯云 TokenHub",
    baseUrl: BANANA_TENCENT_TOKENHUB_API_URL,
    apiKey: "",
});
const BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER = Object.freeze({
    id: "banana_third_google_gemini",
    name: "Google Gemini 官方",
    baseUrl: BANANA_GOOGLE_GEMINI_API_URL,
    apiKey: "",
});
const BANANA_DEFAULT_GOOGLE_GEMINI_MODEL_STARS = Object.freeze([
    "gemini-3.1-flash-image-preview",
    "gemini-3-pro-image-preview",
    "gemini-2.5-flash-image",
]);
const BANANA_DEFAULT_GOOGLE_GEMINI_LLM_MODEL_STARS = Object.freeze([
    "gemini-3.1-pro-preview",
    "gemini-3-flash-preview",
    "gemini-2.5-pro",
    "gemini-2.5-flash",
]);
const BANANA_DEFAULT_NVIDIA_LLM_MODEL_STARS = Object.freeze([
    "qwen/qwen3.5-397b-a17b",
    "moonshotai/kimi-k2.6",
    "nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    "deepseek-ai/deepseek-v4-pro",
    "z-ai/glm-5.2",
    "mistralai/mistral-large-3-675b-instruct-2512",
    "minimaxai/minimax-m3",
    "meta/llama-4-maverick-17b-128e-instruct",
    "google/gemma-4-31b-it",
    "google/gemma-3-27b-it",
    "microsoft/phi-4-multimodal-instruct",
    "openai/gpt-oss-120b",
    "stepfun-ai/step-3.7-flash",
]);
const BANANA_DEFAULT_AJI_MODEL_STARS = Object.freeze([
    "ajbanana2",
    "ajbanana3",
    "banana-pro",
    "banana-pro-d",
    "gpt-image-2",
]);
const BANANA_DEFAULT_ARK_MODEL_STARS = Object.freeze([
    "doubao-seedream-4-5-251128",
    "doubao-seedream-5-0-260128",
]);
const BANANA_DEFAULT_THIRD_ARK_MODEL_KEY = `${THIRD}:${BANANA_DEFAULT_THIRD_ARK_PROVIDER.id}`;
const BANANA_DEFAULT_THIRD_NVIDIA_MODEL_KEY = `${THIRD}:${BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.id}`;
const BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_MODEL_KEY = `${THIRD}:${BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.id}`;
const BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_MODEL_KEY = `${THIRD}:${BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.id}`;

const BANANA_AJI_MODEL_PRICES = Object.freeze({
    "ajbanana2": 0.1,
    "ajbanana2-1k": 0.1,
    "ajbanana2-2k": 0.1,
    "ajbanana2-4k": 0.1,
    "ajbanana3": 0.17,
    "ajbanana3-1k": 0.15,
    "ajbanana3-2k": 0.16,
    "ajbanana3-4k": 0.18,
    "banana-2.1": 0.08,
    "banana-2.1-1k": 0.08,
    "banana-2.1-2k": 0.08,
    "banana-2.1-4k": 0.08,
    "banana-pro": 0.183,
    "banana-pro-1k": 0.183,
    "banana-pro-2k": 0.1952,
    "banana-pro-4k": 0.2196,
    "banana-pro-a": 0.1,
    "banana-pro-a-1k": 0.06,
    "banana-pro-a-2k": 0.08,
    "banana-pro-a-4k": 0.1,
    "banana-pro-d": 0.1,
    "banana-pro-d-1k": 0.1,
    "banana-pro-d-2k": 0.1,
    "banana-pro-d-4k": 0.1,
    "gemini-2.5-flash-image": 0.04,
    "gemini-3-pro-image-preview": 0.18,
    "gemini-3-pro-image-preview-1k": 0.15,
    "gemini-3-pro-image-preview-2k": 0.16,
    "gemini-3-pro-image-preview-4k": 0.18,
    "gemini-3.1-flash-image-preview": 0.1,
    "gemini-3.1-flash-image-preview-1k": 0.1,
    "gemini-3.1-flash-image-preview-2k": 0.1,
    "gemini-3.1-flash-image-preview-4k": 0.1,
    "gemini-3.1-flash-lite-image": 0.06,
    "gemini-nano-banana-2.1": 0.08,
    "gemini-nano-banana-2.1-1k": 0.08,
    "gemini-nano-banana-2.1-2k": 0.08,
    "gemini-nano-banana-2.1-4k": 0.08,
    "gpt-image-2": 0.1,
    "w-gpt-image-2": 0.0854,
    "gpt-image-2.5-flare": 0.1,
    "w-gpt-gpt-image-2.5-flare": 0.122,
    "gpt-image-2.5-sunburst": 0.1,
    "w-gpt-image-2.5-sunburst": 0.1098,
    "nano-banana-2": 0.1,
    "nano-banana-2-1k": 0.1,
    "nano-banana-2-2k": 0.1,
    "nano-banana-2-4k": 0.1,
    "wjbanana2": 0.122,
    "wjbanana2-1k": 0.122,
    "wjbanana2-2k": 0.122,
    "wjbanana2-4k": 0.122,
});

// Credits come from the provider's public model list (checked 2026-12-08).
// New model IDs must be added here verbatim, otherwise the model card hides the
// per-run price and falls back to the generic credits label.
const BANANA_GRS_MODEL_CREDITS = Object.freeze({
    "gpt-image-2.6": 600,
    "gpt-image-2.6-sunburst": 2800,
    "gpt-image-2.6-flare": 2600,
    "gpt-image-2.5": 600,
    "gpt-image-2.5-sunburst": 2800,
    "gpt-image-2.5-flare": 2600,
    "nano-banana-2.1": 1200,
    "gpt-image-2-vip": 2600,
    "gpt-image-2": 600,
    "nano-banana-pro": 1800,
    "nano-banana-2-lite": 440,
    "nano-banana-2": 1200,
    "nano-banana-pro-vt": 1800,
    "nano-banana-fast": 440,
    "nano-banana-pro-cl": 10000,
    "nano-banana-2-cl": 6000,
    "nano-banana-2-2k-cl": 9000,
    "nano-banana-2-4k-cl": 13000,
    "nano-banana-pro-4k-vip": 18000,
    "nano-banana-pro-vip": 10000,
});

const GRS_CNY_PER_CREDIT = 10 / 100000;
const BANANA_MODEL_SIZE_ORDER = Object.freeze(["1K", "2K", "4K"]);

function bananaSizeKey(size) {
    const value = String(size || "").trim().toUpperCase();
    return value === "1K" || value === "2K" || value === "4K" ? value : "";
}

function bananaModelSuffixSize(model) {
    const match = String(model || "").match(/-(1k|2k|4k)(?:-.+)?$/i);
    return match ? match[1].toUpperCase() : "";
}

function bananaSplitModelSize(model) {
    const value = String(model || "").trim();
    const match = value.match(/^(.*?)-(1k|2k|4k)(-.+)?$/i);
    if (!match || !match[1]) return { model: value, base: value, size: "", sized: false };
    return { model: value, base: `${match[1]}${match[3] || ""}`, size: match[2].toUpperCase(), sized: true };
}

function bananaModelBaseId(model) {
    return bananaSplitModelSize(model).base;
}

function bananaProviderModelOptions(provider, rawModels, protocol) {
    return normalizeBananaThirdModelOptions(rawModels, provider === THIRD ? protocol : "");
}

function bananaThirdUsableModels(rawModels, protocol) {
    // The API already filters native Ark catalogs. The last selected model's
    // protocol must not hide other image families from a mixed proxy catalog.
    return normalizeBananaThirdModelOptions(rawModels, protocol === BANANA_THIRD_PROTOCOL_ARK ? "" : protocol);
}

function bananaModelGroups(rawModels) {
    const map = new Map();
    for (const item of Array.isArray(rawModels) ? rawModels : []) {
        const split = bananaSplitModelSize(item);
        if (!split.base) continue;
        const key = split.base.toLowerCase();
        const group = map.get(key) || { base: split.base, baseModel: "", sizes: {} };
        if (!split.sized) {
            group.base = split.model;
            group.baseModel = split.model;
        } else if (!group.sizes[split.size]) {
            group.sizes[split.size] = split.model;
        }
        map.set(key, group);
    }
    return [...map.values()];
}

function bananaModelGroup(rawModels, model) {
    const key = bananaModelBaseId(model).toLowerCase();
    return bananaModelGroups(rawModels).find((group) => group.base.toLowerCase() === key);
}

function bananaNativeSizeCapability(provider, baseUrl, protocol, model) {
    if (provider === GRS) return bananaGrsNativeSizeCapability(model);
    if (provider !== THIRD) return { options: [], nativeOnly: false };
    return bananaThirdNativeSizeCapability({ baseUrl, protocol, model });
}

function bananaDisplayModelOptions(rawModels) {
    return bananaModelGroups(rawModels).map((group) => group.base);
}

function bananaSizeOptionsForModel(rawModels, model, nativeSizes = [], nativeSizesOnly = false) {
    if (nativeSizesOnly && nativeSizes.length) return [...nativeSizes];
    const group = bananaModelGroup(rawModels, model);
    const suffixSizes = BANANA_MODEL_SIZE_ORDER.filter((size) => !!group?.sizes[size]);
    const mergedSizes = [...suffixSizes, ...nativeSizes.filter((size) => !suffixSizes.includes(size))];
    const sizes = mergedSizes.every((size) => BANANA_MODEL_SIZE_ORDER.includes(size))
        ? BANANA_MODEL_SIZE_ORDER.filter((size) => mergedSizes.includes(size))
        : mergedSizes;
    if (!group) return sizes.length ? ["auto", ...sizes] : ["auto"];
    if (group.baseModel) return sizes.length ? ["auto", ...sizes] : ["auto"];
    return sizes.length ? sizes : ["auto"];
}

function bananaResolveModelForSize(rawModels, model, size) {
    const group = bananaModelGroup(rawModels, model);
    if (!group) return String(model || "").trim();
    const sizeKey = bananaSizeKey(size);
    if (sizeKey && group.sizes[sizeKey]) return group.sizes[sizeKey];
    if (String(size || "").toLowerCase() === "auto" && group.baseModel) return group.baseModel;
    return group.baseModel || group.sizes[BANANA_MODEL_SIZE_ORDER.find((item) => group.sizes[item])] || group.base;
}

function formatUsdPerRun(value) {
    if (value == null || value === "") return "";
    const price = Number(value);
    return Number.isFinite(price) ? `$${price.toFixed(3)} / \u6b21` : "";
}

function formatCnyFromCredits(credits) {
    const points = Number(credits);
    if (!Number.isFinite(points)) return "";
    const amount = (points * GRS_CNY_PER_CREDIT).toFixed(4).replace(/\.?0+$/, "");
    return `\u00a5${amount}`;
}

function formatGrsCreditsBalance(credits) {
    const points = Number(credits);
    if (!Number.isFinite(points)) return "";
    return `${points.toLocaleString("zh-CN", { maximumFractionDigits: 4 })}\u79ef\u5206\uff08${formatCnyFromCredits(points)}\uff09`;
}

function normalizePriceMap(prices) {
    const result = {};
    for (const [key, value] of Object.entries(prices || {})) {
        const price = Number(value);
        if (key && Number.isFinite(price)) result[String(key).toLowerCase()] = price;
    }
    return result;
}

function bananaLookupPositivePrice(prices, model, size) {
    const base = bananaModelBaseId(model).toLowerCase();
    const suffixSize = bananaModelSuffixSize(model);
    const selectedSize = bananaSizeKey(size);
    const exactSize = suffixSize || selectedSize;
    const candidates = [
        String(model || "").trim().toLowerCase(),
        exactSize ? `${base}-${exactSize.toLowerCase()}` : "",
        base,
    ].filter(Boolean);
    for (const key of candidates) {
        const value = Number(prices[key]);
        if (Number.isFinite(value) && value > 0) return value;
    }
    return null;
}

function bananaAjiPrice(providerPrices, model, size) {
    const prices = { ...BANANA_AJI_MODEL_PRICES, ...normalizePriceMap(providerPrices) };
    return bananaLookupPositivePrice(prices, model, size);
}

function bananaThirdPrice(providerPrices, model, size) {
    const prices = normalizePriceMap(providerPrices);
    return bananaLookupPositivePrice(prices, model, size);
}

function bananaModelPriceText(provider, model, size, providerPrices) {
    if (provider === AJI) return formatUsdPerRun(bananaAjiPrice(providerPrices, model, size));
    if (provider === GRS) {
        const credits = BANANA_GRS_MODEL_CREDITS[String(model || "").toLowerCase()];
        return credits ? `${credits}\u79ef\u5206 ${formatCnyFromCredits(credits)} / \u6b21` : "\u79ef\u5206\u8ba1\u8d39";
    }
    if (provider === THIRD) return formatUsdPerRun(bananaThirdPrice(providerPrices, model, size));
    return "";
}

function normalizeModelStarList(list) {
    return [...new Set((Array.isArray(list) ? list : []).map((item) => String(item || "").trim().toLowerCase()).filter(Boolean))];
}

function sortModelsByStars(models, stars) {
    const options = Array.isArray(models) ? models : [];
    const starList = normalizeModelStarList(stars);
    const rank = new Map(starList.map((item, index) => [item, index]));
    return [...options].sort((a, b) => {
        const aRank = rank.has(String(a || "").toLowerCase()) ? rank.get(String(a || "").toLowerCase()) : Number.POSITIVE_INFINITY;
        const bRank = rank.has(String(b || "").toLowerCase()) ? rank.get(String(b || "").toLowerCase()) : Number.POSITIVE_INFINITY;
        if (aRank !== bRank) return aRank - bRank;
        return options.indexOf(a) - options.indexOf(b);
    });
}

function toggleModelStarList(list, model) {
    const key = String(model || "").trim().toLowerCase();
    if (!key) return normalizeModelStarList(list);
    const current = normalizeModelStarList(list);
    return current.includes(key) ? current.filter((item) => item !== key) : [key, ...current];
}

function bananaThirdStoredModels(models, modelKey) {
    return Array.isArray(models) ? models : [];
}
const IconRefresh = ({ className = "" }) => (
    <svg className={className} width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <polyline points="23 4 23 10 17 10" />
        <polyline points="1 20 1 14 7 14" />
        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
);

const IconSettings = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
    </svg>
);

const IconBack = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M19 12H5" /><polyline points="12 19 5 12 12 5" />
    </svg>
);

const IconHelp = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="10" />
        <path d="M9.1 9a3 3 0 1 1 4.9 2.3c-.9.7-1.5 1.2-1.5 2.2" />
        <path d="M12 17h.01" />
    </svg>
);

const PlayIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <polygon points="5 3 19 12 5 21 5 3" />
    </svg>
);

function normalizePlaceContext(value) {
    const bounds = value?.bounds;
    return bounds && value?.docId != null && ["left", "top", "right", "bottom"].every((key) => Number.isFinite(bounds[key])) ? { docId: value.docId, bounds } : null;
}

async function captureBananaImage(longEdgeMax, uploadImageFormat) {
    const options = {
        longEdgeMax: normalizeRhImageLongEdgeMax(longEdgeMax),
        uploadEncodeFormat: normalizeRhUploadImageFormat(uploadImageFormat),
        jpegQuality: RH_PS_CAPTURE_JPEG_QUALITY,
        requireSelection: false,
        hostPreviewFromUpload: true,
    };
    if (isInWebView()) return captureAll("canvas", { ...options, __retainUploadSession: true });
    let capture;
    await core.executeAsModal(async (context) => {
        const docId = app.activeDocument?.id;
        if (!docId) throw new Error("请先打开 Photoshop 文档");
        const historyId = await context.hostControl.suspendHistory({ documentID: docId, name: "Banana capture" });
        try { capture = await captureAll("canvas", options); }
        finally { await context.hostControl.resumeHistory(historyId); }
    }, { commandName: "Banana 捕获" });
    return capture;
}

async function recordPlaceContext() {
    if (isInWebView()) {
        try { return normalizePlaceContext(await photoshop.commands.recordRhRunPlaceContext("canvas")); }
        catch (_) { return null; }
    }
    const box = { value: null };
    try {
        await core.executeAsModal(async () => { box.value = computeRhPlaceContextBoundsSync("canvas"); }, { commandName: "Banana 记录回图选区" });
    } catch (_) {}
    return normalizePlaceContext(box.value);
}

function uploadFromCapture(capture, previous) {
    const base64 = stripBase64FromDataUrl(capture?.uploadBase64 || "");
    const uploadSessionId = String(capture?.uploadSessionId || "").trim();
    if (!base64 && !uploadSessionId) return null;
    const mimeType = capture.mimeType || previous?.mimeType || "image/png";
    const bounds = capture?.bounds;
    const aspectRatio = bounds && bounds.right > bounds.left && bounds.bottom > bounds.top ? (bounds.right - bounds.left) / (bounds.bottom - bounds.top) : previous?.aspectRatio;
    return {
        fileName: rhCaptureFileName("banana", mimeType),
        mimeType,
        base64,
        uploadSessionId,
        previewBase64: capture.previewBase64 || previous?.previewBase64 || "",
        uploadByteLength: capture.uploadByteLength || base64ByteLength(base64),
        uploadWidth: capture.uploadWidth,
        uploadHeight: capture.uploadHeight,
        aspectRatio,
        docId: capture?.docId ?? previous?.docId ?? null,
        bounds: capture?.bounds ?? previous?.bounds ?? null,
    };
}

async function materializeUploadRecord(uploadRecord, options = {}) {
    if (!uploadRecord?.uploadSessionId) return uploadRecord;
    const { release = true } = options;
    try {
        const res = await xiaoliangRhPeekUploadSessionRawBase64(uploadRecord.uploadSessionId);
        if (!res?.ok || !res.rawBase64) throw new Error(res?.message || "读取图片会话失败");
        const base64 = String(res.rawBase64 || "");
        return {
            ...uploadRecord,
            base64,
            uploadSessionId: "",
            uploadByteLength: uploadRecord.uploadByteLength || base64ByteLength(base64),
        };
    } finally {
        if (release) {
            await xiaoliangRhReleaseUploadSession(uploadRecord.uploadSessionId).catch(() => {});
        }
    }
}

function releaseUploadRecord(uploadRecord) {
    const sessionId = String(uploadRecord?.uploadSessionId || "").trim();
    if (sessionId) xiaoliangRhReleaseUploadSession(sessionId).catch(() => {});
}

function hasBananaUpload(uploadRecord) {
    return !!(uploadRecord?.base64 || uploadRecord?.uploadSessionId || uploadRecord?.previewBase64 || uploadRecord?.fileName);
}

function bananaSlotLabel(slotKey) {
    if (slotKey === BANANA_MAIN_IMAGE_SLOT) return "图一";
    return BANANA_REF_IMAGE_SLOTS.find((slot) => slot.key === slotKey)?.label || "图像";
}

function bananaImageEntries(mainUpload, refUploads, multiImageMode) {
    const entries = [{ key: BANANA_MAIN_IMAGE_SLOT, record: mainUpload }].filter((entry) => hasBananaUpload(entry.record));
    if (!multiImageMode) return entries;
    for (const slot of BANANA_REF_IMAGE_SLOTS) {
        const record = refUploads?.[slot.key];
        if (hasBananaUpload(record)) entries.push({ key: slot.key, record });
    }
    return entries;
}

function bananaPromptWithImageLabels(prompt, entries, multiImageMode) {
    const text = String(prompt || "");
    if (!multiImageMode || !entries?.length) return text;
    const labels = entries.map((entry, index) => `第${index + 1}张图片是${bananaSlotLabel(entry.key)}`).join("；");
    return `${text.trim()}\n\n图片顺序说明：${labels}。用户提到图一、图二、图三、图四时，按上述对应关系理解。`.trim();
}

function formatRunStatus(run) {
    if (run.status === "success") return run.failedCount ? `完成 ${run.doneCount}/${run.total}，失败 ${run.failedCount}` : "已完成";
    if (run.status === "cancelled") return "已取消";
    if (run.status === "warning") return "待确认";
    if (run.status === "error") return "失败";
    return "运行中";
}

function elapsedSeconds(startTime) {
    return startTime ? (Date.now() - startTime) / 1000 : 0;
}

function formatBananaBalance(provider, value) {
    const display = bananaBalanceDisplayState(value);
    if (display.text) return display.text;
    const numeric = Number(display.amount);
    if (!Number.isFinite(numeric)) return BALANCE_UNSET;
    if (provider === GRS) return formatGrsCreditsBalance(numeric);
    if (display.currency) return formatBananaCurrencyAmount(numeric, display.currency, display.symbol);
    const usd = numeric > 10000 ? numeric / 500000 : numeric;
    return `$${usd.toFixed(4)}`;
}

function providerEndpointLabel(provider, endpoint) {
    if (endpoint?.label) return endpoint.label;
    if (provider === GRS) return "自动 GRS";
    if (provider === THIRD) return "第三方";
    return "自动 AJI";
}

function bananaThirdProtocolLabel(protocol) {
    if (protocol === BANANA_THIRD_PROTOCOL_ARK) return "Ark\u534f\u8bae";
    if (protocol === BANANA_THIRD_PROTOCOL_OPENAI) return "OpenAI协议";
    if (protocol === BANANA_THIRD_PROTOCOL_GEMINI) return "Gemini协议";
    return "自动识别";
}

function thirdProviderName(baseUrl) {
    try { return new URL(resolveBananaThirdInterface(baseUrl).baseUrl).host; }
    catch (_) { return String(baseUrl || "第三方").trim() || "第三方"; }
}

function thirdProviderRootUrl(value) {
    try { return new URL(normalizeBananaBaseUrl(value)).origin; }
    catch (_) { return normalizeBananaBaseUrl(value); }
}

function thirdProviderEditableUrl(value) {
    const normalized = normalizeBananaBaseUrl(value);
    if (!normalized) return String(value || "").trim();
    const info = resolveBananaThirdInterface(normalized);
    if (
        info.protocol === BANANA_THIRD_PROTOCOL_GEMINI
        && info.baseUrl
        && !isGoogleGeminiApiProvider(info.baseUrl)
    ) {
        return `${info.baseUrl.replace(/\/+$/, "")}/v1beta`;
    }
    return info.baseUrl || normalized || String(value || "").trim();
}

function thirdProviderExternalUrl(baseUrl, providerId) {
    const root = thirdProviderRootUrl(baseUrl);
    if (providerId === BANANA_DEFAULT_THIRD_ARK_PROVIDER.id || root === thirdProviderRootUrl(BANANA_DEFAULT_THIRD_ARK_PROVIDER.baseUrl)) {
        return BANANA_ARK_CONSOLE_URL;
    }
    if (providerId === BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.id || root === thirdProviderRootUrl(BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.baseUrl)) {
        return BANANA_NVIDIA_CONSOLE_URL;
    }
    if (providerId === BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.id || root === thirdProviderRootUrl(BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.baseUrl)) {
        return BANANA_TENCENT_TOKENHUB_CONSOLE_URL;
    }
    if (providerId === BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.id || root === thirdProviderRootUrl(BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.baseUrl)) {
        return BANANA_GOOGLE_GEMINI_CONSOLE_URL;
    }
    return bananaThirdProviderWebsiteUrl(root) || root;
}

function thirdProviderDisplayName(item) {
    const name = String(item?.name || "").trim();
    const address = thirdProviderExternalUrl(item?.baseUrl, item?.id) || thirdProviderName(item?.baseUrl);
    if (name) return address ? `${name}（${address}）` : name;
    return address;
}

function normalizeThirdProviderList(list) {
    return (Array.isArray(list) ? list : [])
        .map((item) => ({
            id: String(item?.id || "").trim(),
            name: String(item?.name || "").trim(),
            baseUrl: thirdProviderEditableUrl(item?.baseUrl),
            apiKey: String(item?.apiKey || "").trim(),
        }))
        .filter((item) => item.id && item.baseUrl);
}

function sameThirdProviderList(left, right) {
    const a = normalizeThirdProviderList(left);
    const b = normalizeThirdProviderList(right);
    return a.length === b.length && a.every((item, index) => (
        item.id === b[index].id
        && item.name === b[index].name
        && item.baseUrl === b[index].baseUrl
        && item.apiKey === b[index].apiKey
    ));
}

function hasDefaultThirdArkProvider(items) {
    const arkRoot = thirdProviderRootUrl(BANANA_DEFAULT_THIRD_ARK_PROVIDER.baseUrl);
    return normalizeThirdProviderList(items).some((item) => item.id === BANANA_DEFAULT_THIRD_ARK_PROVIDER.id || thirdProviderRootUrl(item.baseUrl) === arkRoot);
}

function shouldNormalizeDefaultThirdArkProviderName(item) {
    if (!item) return false;
    if (item.id === BANANA_DEFAULT_THIRD_ARK_PROVIDER.id) return true;
    if (thirdProviderRootUrl(item.baseUrl) !== thirdProviderRootUrl(BANANA_DEFAULT_THIRD_ARK_PROVIDER.baseUrl)) return false;
    const name = String(item.name || "").trim();
    return !name || name === "火山方舟";
}

const REMOVED_THIRD_PROVIDER_DOMAINS = Object.freeze([
    "bananarouter.com",
    "zexapi.com",
]);

function isRemovedThirdProvider(item) {
    const rawUrl = String(item?.baseUrl || "").trim().toLowerCase();
    const name = String(item?.name || "").trim().toLowerCase();
    if (name.includes("bananarouter") || name.includes("章鱼哥")) return true;
    if (!rawUrl) return false;
    try {
        const host = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`).hostname.toLowerCase();
        return REMOVED_THIRD_PROVIDER_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
    } catch (_) {
        return REMOVED_THIRD_PROVIDER_DOMAINS.some((domain) => rawUrl.includes(domain));
    }
}

function stripRemovedThirdProviders(items) {
    const list = normalizeThirdProviderList(items);
    const filtered = list.filter((item) => !isRemovedThirdProvider(item));
    return filtered.length === list.length ? items : filtered;
}

function withDefaultThirdArkProvider(items) {
    const list = stripRemovedThirdProviders(items);
    const normalized = normalizeThirdProviderList(list).map((item) => (
        shouldNormalizeDefaultThirdArkProviderName(item)
            ? { ...item, name: BANANA_DEFAULT_THIRD_ARK_PROVIDER.name }
            : item
    ));
    if (hasDefaultThirdArkProvider(list)) {
        return sameThirdProviderList(items, normalized) ? items : normalized;
    }
    return [...normalized, BANANA_DEFAULT_THIRD_ARK_PROVIDER];
}

function withDefaultThirdArkProtocol(current) {
    const source = current && typeof current === "object" ? current : {};
    return source[BANANA_DEFAULT_THIRD_ARK_MODEL_KEY]
        ? current
        : { ...source, [BANANA_DEFAULT_THIRD_ARK_MODEL_KEY]: BANANA_THIRD_PROTOCOL_ARK };
}

function hasDefaultThirdNvidiaProvider(items) {
    const nvidiaRoot = thirdProviderRootUrl(BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.baseUrl);
    return normalizeThirdProviderList(items).some((item) => (
        item.id === BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.id
        || thirdProviderRootUrl(item.baseUrl) === nvidiaRoot
    ));
}

function shouldNormalizeDefaultThirdNvidiaProviderName(item) {
    if (!item) return false;
    if (item.id === BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.id) return true;
    if (thirdProviderRootUrl(item.baseUrl) !== thirdProviderRootUrl(BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.baseUrl)) return false;
    const name = String(item.name || "").trim();
    return !name || name === "NVIDIA" || name === "英伟达";
}

function withDefaultThirdNvidiaProvider(items) {
    const list = normalizeThirdProviderList(items);
    const normalized = list.map((item) => (
        shouldNormalizeDefaultThirdNvidiaProviderName(item)
            ? { ...item, name: BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.name }
            : item
    ));
    if (hasDefaultThirdNvidiaProvider(list)) {
        return sameThirdProviderList(items, normalized) ? items : normalized;
    }
    return [...normalized, BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER];
}

function withDefaultThirdNvidiaProtocol(current) {
    const source = current && typeof current === "object" ? current : {};
    return source[BANANA_DEFAULT_THIRD_NVIDIA_MODEL_KEY]
        ? current
        : { ...source, [BANANA_DEFAULT_THIRD_NVIDIA_MODEL_KEY]: BANANA_THIRD_PROTOCOL_OPENAI };
}

function hasDefaultThirdTencentTokenHubProvider(items) {
    const tokenHubRoot = thirdProviderRootUrl(BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.baseUrl);
    return normalizeThirdProviderList(items).some((item) => (
        item.id === BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.id
        || thirdProviderRootUrl(item.baseUrl) === tokenHubRoot
    ));
}

function withDefaultThirdTencentTokenHubProvider(items) {
    const list = normalizeThirdProviderList(items);
    if (hasDefaultThirdTencentTokenHubProvider(list)) return items;
    return [...list, BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER];
}

function withDefaultThirdTencentTokenHubProtocol(current) {
    const source = current && typeof current === "object" ? current : {};
    return source[BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_MODEL_KEY]
        ? current
        : { ...source, [BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_MODEL_KEY]: BANANA_THIRD_PROTOCOL_OPENAI };
}

function hasDefaultThirdGoogleGeminiProvider(items) {
    const geminiRoot = thirdProviderRootUrl(BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.baseUrl);
    return normalizeThirdProviderList(items).some((item) => (
        item.id === BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.id
        || thirdProviderRootUrl(item.baseUrl) === geminiRoot
    ));
}

function withDefaultThirdGoogleGeminiProvider(items) {
    const list = normalizeThirdProviderList(items);
    if (hasDefaultThirdGoogleGeminiProvider(list)) return items;
    return [...list, BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER];
}

function withDefaultThirdGoogleGeminiProtocol(current) {
    const source = current && typeof current === "object" ? current : {};
    return source[BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_MODEL_KEY]
        ? current
        : { ...source, [BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_MODEL_KEY]: BANANA_THIRD_PROTOCOL_GEMINI };
}

const BANANA_DISMISSED_DEFAULT_THIRD_PROVIDERS_KEY = "banana_dismissed_default_third_providers_v1";
const BANANA_DEFAULT_THIRD_PROVIDER_IDS = Object.freeze([
    BANANA_DEFAULT_THIRD_ARK_PROVIDER.id,
    BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.id,
    BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.id,
    BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.id,
]);

function readDismissedDefaultThirdProviderIds() {
    try {
        const parsed = JSON.parse(localStorage.getItem(BANANA_DISMISSED_DEFAULT_THIRD_PROVIDERS_KEY) || "[]");
        return new Set(Array.isArray(parsed) ? parsed.map((id) => String(id || "").trim()).filter(Boolean) : []);
    } catch (_) {
        return new Set();
    }
}

function addDismissedDefaultThirdProviderId(id) {
    const cleanId = String(id || "").trim();
    if (!BANANA_DEFAULT_THIRD_PROVIDER_IDS.includes(cleanId)) return;
    try {
        const next = readDismissedDefaultThirdProviderIds();
        next.add(cleanId);
        localStorage.setItem(BANANA_DISMISSED_DEFAULT_THIRD_PROVIDERS_KEY, JSON.stringify([...next]));
    } catch (_) {}
}

function safeBananaPresetFileName(value) {
    return (String(value || "").trim() || "preset").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 48);
}

function normalizeBananaPreset(value, fileName) {
    if (!value || typeof value !== "object") return null;
    const name = String(value.name || value.title || "").trim();
    const prompt = String(value.prompt || value.content || "").trim();
    if (!prompt) return null;
    const id = String(value.id || "").trim() || `banana_prompt_${safeBananaPresetFileName(fileName).replace(/\.json$/i, "")}`;
    return { id, name, prompt, updatedAt: Number(value.updatedAt || 0), fileName };
}

function normalizePromptHistory(list) {
    return (Array.isArray(list) ? list : [])
        .map((item) => String(item || "").trim())
        .filter(Boolean)
        .slice(0, BANANA_PROMPT_HISTORY_LIMIT);
}

function addPromptHistoryItem(list, prompt) {
    const text = String(prompt || "").trim();
    if (!text) return normalizePromptHistory(list);
    return [text, ...normalizePromptHistory(list).filter((item) => item !== text)].slice(0, BANANA_PROMPT_HISTORY_LIMIT);
}

function removePromptHistoryItem(list, prompt) {
    const text = String(prompt || "").trim();
    return normalizePromptHistory(list).filter((item) => item !== text);
}

function promptHistoryLabel(prompt, maxLength = 112) {
    const text = String(prompt || "").replace(/\s+/g, " ").trim();
    return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function promptPresetLabel(preset) {
    return String(preset?.name || "").trim() || promptHistoryLabel(preset?.prompt, 56) || "未命名预设";
}

function sortPromptPresetsByStars(presets, stars) {
    const items = Array.isArray(presets) ? presets : [];
    const starList = normalizeModelStarList(stars);
    const rank = new Map(starList.map((id, index) => [id, index]));
    return [...items].sort((a, b) => {
        const aRank = rank.has(String(a?.id || "").toLowerCase()) ? rank.get(String(a.id).toLowerCase()) : Number.POSITIVE_INFINITY;
        const bRank = rank.has(String(b?.id || "").toLowerCase()) ? rank.get(String(b.id).toLowerCase()) : Number.POSITIVE_INFINITY;
        if (aRank !== bRank) return aRank - bRank;
        return items.indexOf(a) - items.indexOf(b);
    });
}

async function getBananaPresetFolder() {
    const dataFolder = await uxpFs.getDataFolder();
    try {
        const existing = await dataFolder.getEntry(BANANA_PRESET_FOLDER);
        if (existing?.isFile === false) return existing;
    } catch (_) {}
    return dataFolder.createFolder(BANANA_PRESET_FOLDER);
}

function hasBananaDefaultPresetsApplied() {
    try {
        return localStorage.getItem(BANANA_DEFAULT_PRESETS_APPLIED_KEY) === "1";
    } catch (_) {
        return false;
    }
}

function markBananaDefaultPresetsApplied() {
    try {
        localStorage.setItem(BANANA_DEFAULT_PRESETS_APPLIED_KEY, "1");
    } catch (_) {}
}

const BANANA_LEGACY_PRESET_RENAMES = Object.freeze([
    { legacyFileName: "去副乳.json", presetId: "xl_prompt_underarm_side_bulge_retouch" },
]);

async function migrateLegacyBananaDefaultPresets(folder, existing) {
    const renamedIds = new Set();
    for (const { legacyFileName, presetId } of BANANA_LEGACY_PRESET_RENAMES) {
        if (!existing.has(legacyFileName)) continue;
        try {
            const legacyEntry = await folder.getEntry(legacyFileName);
            const raw = JSON.parse(await legacyEntry.read({ format: uxpFormats.utf8 }));
            if (String(raw?.id || "").trim() === presetId) {
                await legacyEntry.delete();
                existing.delete(legacyFileName);
                renamedIds.add(presetId);
            }
        } catch (_) {}
    }
    return renamedIds;
}

async function restoreMissingBananaDefaultPresets(targetFolder, onlyPresetIds = null) {
    const folder = targetFolder || await getBananaPresetFolder();
    const entries = await folder.getEntries();
    const existing = new Set((entries || []).filter((entry) => entry?.isFile !== false).map((entry) => String(entry.name || "")));
    let restored = 0;

    const renamedIds = await migrateLegacyBananaDefaultPresets(folder, existing);
    const allowedIds = onlyPresetIds ? new Set([...onlyPresetIds, ...renamedIds]) : null;
    if (allowedIds && !allowedIds.size) return 0;

    for (const item of DEFAULT_BANANA_PROMPT_PRESET_FILES) {
        const fileName = String(item?.fileName || "").trim();
        if (!fileName || existing.has(fileName)) continue;
        const preset = normalizeBananaPreset(item.preset, fileName);
        if (!preset) continue;
        if (allowedIds && !allowedIds.has(preset.id)) continue;
        const file = await folder.createFile(fileName, { overwrite: false });
        await file.write(JSON.stringify(preset, null, 2), { format: uxpFormats.utf8 });
        existing.add(fileName);
        restored += 1;
    }

    return restored;
}

async function ensureBananaDefaultPromptPresets(folder) {
    if (hasBananaDefaultPresetsApplied()) {
        return restoreMissingBananaDefaultPresets(folder, new Set());
    }
    const restored = await restoreMissingBananaDefaultPresets(folder);
    markBananaDefaultPresetsApplied();
    return restored;
}

async function loadBananaPromptPresets() {
    const folder = await getBananaPresetFolder();
    await ensureBananaDefaultPromptPresets(folder);
    const entries = (await folder.getEntries()).sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "zh-Hans-CN"));
    const out = [];
    for (const entry of entries || []) {
        if (entry?.isFile === false || !/\.json$/i.test(entry?.name || "")) continue;
        try {
            const preset = normalizeBananaPreset(JSON.parse(await entry.read({ format: uxpFormats.utf8 })), entry.name);
            if (preset) out.push(preset);
        } catch (_) {}
    }
    return out.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

async function resolveUniquePresetFileName(folder, baseName, suffixId, selfId) {
    const fallbackName = `${baseName}.json`;
    const entries = await folder.getEntries().catch(() => []);
    const conflict = (entries || []).find((entry) => entry?.isFile !== false && String(entry?.name || "").toLowerCase() === fallbackName.toLowerCase());
    if (!conflict) return fallbackName;
    try {
        const existing = JSON.parse(await conflict.read({ format: uxpFormats.utf8 }));
        if (Boolean(existing?.id) && existing.id === selfId) return conflict.name || fallbackName;
    } catch (_) {}
    return `${baseName}_${suffixId}.json`;
}

async function saveBananaPromptPresetFile(preset) {
    const folder = await getBananaPresetFolder();
    const baseName = safeBananaPresetFileName(preset.name || preset.id);
    const fileName = preset.fileName || await resolveUniquePresetFileName(folder, baseName, safeBananaPresetFileName(preset.id), preset.id);
    const file = await folder.createFile(fileName, { overwrite: true });
    await file.write(JSON.stringify(preset, null, 2), { format: uxpFormats.utf8 });
}

async function deleteBananaPromptPresetFile(preset) {
    const folder = await getBananaPresetFolder();
    const fileName = preset?.fileName || `${safeBananaPresetFileName(preset?.name || preset?.id)}.json`;
    const file = await folder.getEntry(fileName);
    if (file?.isFile !== false) await file.delete();
}

function BananaLatencyToast({ result }) {
    if (!result) return null;
    const label = result.latencyMs != null ? `${Math.max(0, Math.round(result.latencyMs))}ms` : "失败";
    return <div key={result.id} className={`banana-latency-toast ${result.ok ? "is-ok" : "is-bad"}`} title={result.label || ""}>{label}</div>;
}

function bananaLlmTestDisplay(testing, result) {
    if (testing) return { className: "is-testing", text: "测试中…", message: "" };
    if (result?.ok) return { className: "is-ok", text: `可用 · ${Math.max(0, Math.round(result.latencyMs || 0))}ms`, message: "" };
    if (result) return { className: "is-bad", text: "不可用", message: String(result.message || "语言模型测试失败") };
    return null;
}

function Stepper({ label, value, min, max, onChange, suffix = "" }) {
    const next = (delta) => onChange(Math.max(min, Math.min(max, Number(value || min) + delta)));
    return (
        <div className="banana-stepper">
            <span className="banana-stepper-label">{label}</span>
            <div className="banana-stepper-control">
                <button type="button" onClick={() => next(-1)} disabled={value <= min} title={`减少${label}`}>−</button>
                <span>{value}{suffix}</span>
                <button type="button" onClick={() => next(1)} disabled={value >= max} title={`增加${label}`}>+</button>
            </div>
        </div>
    );
}

function bananaParamMenuStyle(anchor) {
    if (!anchor || typeof window === "undefined") return null;
    const rect = anchor.getBoundingClientRect();
    const panelRect = anchor.closest?.(".banana-home")?.getBoundingClientRect?.() || rect;
    const margin = 8;
    const width = Math.max(240, Math.min(window.innerWidth - margin * 2, Math.max(rect.width, panelRect.width - 16)));
    const left = Math.max(margin, Math.min(panelRect.left + 8, window.innerWidth - width - margin));
    const maxHeight = Math.max(160, Math.min(360, window.innerHeight - rect.bottom - margin));
    return {
        position: "fixed",
        left,
        top: rect.bottom + 4,
        width,
        maxHeight,
        zIndex: BANANA_PARAM_MENU_Z_INDEX,
    };
}

const IconBentoCamera = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
        <circle cx="12" cy="13" r="4" />
    </svg>
);

const IconBentoSparkle = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
    </svg>
);

const IconBentoLayers = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="12 2 2 7 12 12 22 7 12 2" />
        <polyline points="2 17 12 22 22 17" />
        <polyline points="2 12 12 17 22 12" />
    </svg>
);

function bananaPromptMenuStyle(anchor) {
    if (!anchor || typeof window === "undefined") return null;
    const rect = anchor.getBoundingClientRect();
    const panelRect = anchor.closest?.(".banana-prompt-card")?.getBoundingClientRect?.()
        || anchor.closest?.(".banana-home")?.getBoundingClientRect?.()
        || rect;
    const margin = 8;
    const gap = 6;
    const viewportLeft = margin;
    const viewportRight = window.innerWidth - margin;
    const left = Math.max(viewportLeft, panelRect.left);
    const right = Math.min(viewportRight, panelRect.right);
    const width = Math.max(220, right - left);
    const below = window.innerHeight - rect.bottom - margin - gap;
    const above = rect.top - margin - gap;
    const openUp = below < 170 && above > below;
    const style = {
        position: "fixed",
        left,
        width,
        maxHeight: Math.max(150, Math.min(310, openUp ? above : below)),
        zIndex: BANANA_PROMPT_MENU_Z_INDEX,
    };
    if (openUp) style.bottom = Math.max(margin, window.innerHeight - rect.top + gap);
    else style.top = rect.bottom + gap;
    return style;
}

function bananaPromptPresetButtonStyle(anchor) {
    if (!anchor) return null;
    const rect = anchor.getBoundingClientRect();
    return {
        position: "fixed",
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        zIndex: BANANA_PROMPT_MENU_Z_INDEX,
    };
}

function BananaTopBar({ balance, loading, onRefresh, isSettingsOpen, onToggleView }) {
    const [helpOpen, setHelpOpen] = useState(false);
    return (
        <>
            <div className="rh-balance-bar comfy-topbar banana-balance-bar">
                <div className="rh-balance-content comfy-topbar-left">
                    <img src="icons/eye.png" className="rh-balance-icon" alt="" />
                    <div className="rh-balance-info"><span className="rh-balance-item">余额 <span className="rh-balance-value">{loading ? "查询中" : balance ?? "-"}</span></span></div>
                </div>
                <div className="rh-balance-bar-right">
                    <button type="button" className="icon-btn" disabled={loading} onClick={onRefresh} title="查询余额并刷新模型"><IconRefresh className={loading ? "rh-spinning" : ""} /></button>
                    <button type="button" className="icon-btn rh-help-btn" onClick={() => setHelpOpen(true)} title="使用说明"><IconHelp /></button>
                    <button type="button" className="icon-btn" onClick={onToggleView} title={isSettingsOpen ? "返回主页" : "打开设置"}>{isSettingsOpen ? <IconBack /> : <IconSettings />}</button>
                </div>
            </div>
            {helpOpen && <div className="xl-popup-overlay" onClick={() => setHelpOpen(false)}><div className="xl-popup-dialog rh-help-dialog" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
                <div className="xl-popup-icon rh-help-icon">?</div>
                <div className="xl-popup-title">Banana 使用说明</div>
                <div className="xl-popup-body rh-help-body"><p>插件可在 Photoshop 内快捷调用 Banana 生图模型。</p><ol className="rh-help-list"><li>在设置填写 AJI 或 GRS API Key，并查询余额刷新模型。</li><li>选择供应商、模型、分辨率和并发，填写提示词。</li><li>点击捕获图像，点击开始运行，等待回图。</li></ol></div>
                <div className="xl-popup-actions"><button type="button" className="xl-btn xl-btn-primary" onClick={() => setHelpOpen(false)}>知道了</button></div>
            </div></div>}
        </>
    );
}

function BananaQueueCard({ runs, onDismiss, onRetryPlace, onTruncate }) {
    const [open, setOpen] = useState(true);
    const [showDetailList, setShowDetailList] = useState(true);
    return <div className={`xlrh-card rh-queue-card banana-filmstrip-card ${open ? "" : "is-collapsed"}`}>
        <div className="card-header" onClick={() => setOpen((value) => !value)}>
            <span className="header-title">
                <span className="title-icon"><IconBentoLayers /></span>
                <span>实时胶片流与队列 {runs.length ? `(${runs.length})` : ""}</span>
            </span>
            {runs.length > 0 && (
                <button
                    type="button"
                    className={`banana-prompt-preset-btn banana-queue-detail-toggle ${showDetailList ? "is-open" : ""}`}
                    onClick={(event) => {
                        event.stopPropagation();
                        setOpen(true);
                        setShowDetailList((value) => !value);
                    }}
                    title={showDetailList ? "仅显示胶片流" : "展开任务明细"}
                >
                    {showDetailList ? "收起明细" : "展开明细"}
                </button>
            )}
            <div className={`collapse-arrow ${open ? "expanded" : "collapsed"}`}><span className="arrow-icon" /></div>
        </div>
        <div className={`card-content ${open ? "" : "collapsed"}`}>
            {runs.length > 0 && (
                <div className="banana-filmstrip" role="list" aria-label="实时胶片流">
                    {runs.map((run) => {
                        const platform = taskRunPlatform(run, "banana");
                        const own = platform === "banana";
                        const name = taskRunTitle(run, platform, { providerLabels: PROVIDER_LABELS });
                        const previewSrc = taskRunPreviewBase64(run, platform, { mainOnly: platform === "banana" });
                        const isRunning = run.status === "running";
                        const pending = !isRunning && run.placeStatus === "pending";
                        const placeFailed = run.placeStatus === "failed";
                        const isCancelled = run.status === "cancelled";
                        const isWarning = run.status === "warning";
                        const isError = run.status === "error";
                        const isSuccess = run.status === "success";
                        const pct = Math.max(0, Math.min(100, Math.round(Number(run.progress) || 0)));
                        const time = taskRunSubmitTime(run);
                        return (
                            <div key={`film_${run.id}`} className={`banana-film-item ${isRunning ? "is-running" : (isError || placeFailed) ? "is-error" : "is-done"}`} role="listitem" title={name}>
                                <div className="banana-film-thumb-wrap">
                                    {previewSrc ? (
                                        <TaskPreviewThumb src={previewSrc} title={`放大查看 · ${name}`} />
                                    ) : (
                                        <div className="banana-film-placeholder">{isRunning ? `${pct}%` : (isError || placeFailed) ? "!" : "图"}</div>
                                    )}
                                    {isRunning && (
                                        <div className="banana-film-running-overlay">
                                            <span>{pct > 0 ? `${pct}%` : "执行中"}</span>
                                        </div>
                                    )}
                                    {!isRunning && pending && (
                                        <button
                                            type="button"
                                            className="banana-film-badge is-action"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                onRetryPlace?.(run.platform || "banana", run.id);
                                            }}
                                            title="贴回 Photoshop 图层"
                                        >
                                            贴回 PS
                                        </button>
                                    )}
                                    {!isRunning && !pending && placeFailed && (
                                        <span className="banana-film-badge is-err">贴回失败</span>
                                    )}
                                    {!isRunning && !pending && !placeFailed && isCancelled && (
                                        <span className="banana-film-badge is-cancelled">已取消</span>
                                    )}
                                    {!isRunning && !pending && !placeFailed && isWarning && (
                                        <span className="banana-film-badge is-err">待确认</span>
                                    )}
                                    {!isRunning && !pending && !placeFailed && isSuccess && (
                                        <span className="banana-film-badge is-ok">已入图</span>
                                    )}
                                    {!isRunning && !pending && !placeFailed && isError && (
                                        <span className="banana-film-badge is-err">失败</span>
                                    )}
                                    <button
                                        type="button"
                                        className="banana-film-close"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            onDismiss?.(run.platform || "banana", run.id);
                                        }}
                                        title="关闭任务"
                                    >
                                        ×
                                    </button>
                                </div>
                                <div className="banana-film-caption">{isRunning ? (run.elapsedSec ? `${Math.floor(Number(run.elapsedSec) || 0)}s` : "运行中") : time}</div>
                            </div>
                        );
                    })}
                </div>
            )}
            <div className={`rh-task-queue ${runs.length > 0 && !showDetailList ? "is-hidden" : ""}`}>
            {!runs.length ? <div className="rh-task-empty">暂无任务 · 点击上方「立即生成」开始出图</div> : runs.map((run) => {
                const platform = taskRunPlatform(run, "banana");
                const own = platform === "banana";
                const platformLabel = taskRunPlatformLabel(platform);
                const name = taskRunTitle(run, platform, { providerLabels: PROVIDER_LABELS });
                const pending = run.status !== "running" && run.placeStatus === "pending";
                const canTruncate = taskRunCanTruncate(run, platform);
                const truncateReady = Number(run.readyImageCount || 0) > 0;
                const time = taskRunSubmitTime(run);
                const duration = taskRunElapsedText(run);
                const batch = taskRunBatchText(run);
                const rawErrFromDetail = Array.isArray(run.resultDetail?.errors) && run.resultDetail.errors[0]
                    ? run.resultDetail.errors[0]
                    : (run.resultDetail?.message || run.message || "");
                const rawStageLine = run.status === "error" || run.status === "warning"
                    ? String(rawErrFromDetail || run.stageText || "").trim()
                    : String(run.stageText || "").trim();
                const stageLine = run.status === "error" || run.status === "warning"
                    ? taskQueueErrorText(rawStageLine)
                    : rawStageLine;
                return <div key={run.id} className={`rh-task-item is-${taskRunStatusClass(run, { cancelledClass: "warning" })}`}>
                    <TaskPreviewThumb src={taskRunPreviewBase64(run, platform, { mainOnly: platform === "banana" })} title="查看任务大图" />
                    <div className="rh-task-status-wrapper"><div className={`rh-task-status ${taskRunStatusClass(run, { cancelledClass: "warning" })}`} /></div>
                    <div className="rh-task-info"><div className="rh-task-name">{name}</div><div className="rh-task-meta"><span className={`rh-task-platform-badge rh-task-platform-badge--${platform}`}>{platformLabel}</span><span className="rh-task-time">{time} 提交</span><span className="rh-task-duration">{duration}</span></div><div className="rh-task-progress">{formatRunStatus(run)}{batch && <span className="rh-task-stage" title={batch}>{batch}</span>}{stageLine && <span className="rh-task-stage" title={rawStageLine || stageLine}>{stageLine}</span>}</div></div>
                    <div className="rh-task-actions">{canTruncate && <button type="button" className="rh-task-truncate" disabled={!truncateReady} onClick={(event) => { event.stopPropagation(); onTruncate?.(platform, run.id); }} title={truncateReady ? `提前截断并回传当前 ${run.readyImageCount} 张图片` : "等待首张图片完成"}>截断回图</button>}{pending && <button type="button" className="rh-task-retry" onClick={() => onRetryPlace?.(run.platform || "banana", run.id)} title="贴回图片">↗</button>}<button type="button" className="rh-task-close" onClick={() => onDismiss?.(run.platform || "banana", run.id)} title="关闭任务">×</button></div>
                </div>;
            })}
        </div></div>
    </div>;
}

function BananaPromptPresetMenu({ presets, starredPresetIds, onAdd, onSelect, onToggleStar, onDelete }) {
    const starList = normalizeModelStarList(starredPresetIds);
    const items = sortPromptPresetsByStars(presets, starList);
    return (
        <div className="banana-prompt-preset-menu" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
            <button type="button" className="banana-prompt-preset-add" onClick={onAdd}>
                <span className="banana-prompt-preset-add-icon">+</span>
                <span className="banana-prompt-preset-add-text">添加预设</span>
            </button>
            <div className="banana-prompt-preset-list">
                {!items.length ? (
                    <div className="banana-prompt-preset-empty">暂无提示词预设</div>
                ) : items.map((item) => (
                    <div key={item.id} className="banana-prompt-preset-item">
                        <button
                            type="button"
                            className={`banana-prompt-preset-star ${starList.includes(String(item.id || "").toLowerCase()) ? "is-starred" : ""}`}
                            title={starList.includes(String(item.id || "").toLowerCase()) ? "取消置顶" : "置顶预设"}
                            onClick={() => onToggleStar(item.id)}
                        >
                            ★
                        </button>
                        <button type="button" className="banana-prompt-preset-select" onClick={() => onSelect(item)} title={item.prompt || item.name}>
                            {promptPresetLabel(item)}
                        </button>
                        <button
                            type="button"
                            className="banana-prompt-preset-delete"
                            title="删除预设"
                            onClick={() => onDelete(item.id)}
                        >
                            ×
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
}

function BananaPromptHistoryMenu({ history, onSelect, onDelete, onClear }) {
    const items = normalizePromptHistory(history);
    return (
        <div className="banana-prompt-preset-menu banana-prompt-history-menu" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
            {items.length > 0 && typeof onClear === "function" && (
                <div className="banana-prompt-history-head">
                    <span className="banana-prompt-history-count">历史提示词 ({items.length})</span>
                    <button
                        type="button"
                        className="banana-prompt-history-clear-btn"
                        title="一键清空历史提示词"
                        aria-label="一键清空历史提示词"
                        onClick={onClear}
                    >
                        一键清空
                    </button>
                </div>
            )}
            <div className="banana-prompt-history-scroll">
                <div className={`banana-prompt-preset-list banana-prompt-history-list ${!items.length ? "is-empty" : ""}`}>
                    {!items.length ? (
                        <div className="banana-prompt-preset-empty">暂无历史提示词</div>
                    ) : items.map((item, index) => (
                        <div key={`${index}_${item}`} className="banana-prompt-preset-item banana-prompt-history-item">
                            <button
                                type="button"
                                className="banana-prompt-preset-delete"
                                title="删除历史提示词"
                                aria-label="删除历史提示词"
                                onClick={() => onDelete(item)}
                            >
                                ×
                            </button>
                            <button type="button" className="banana-prompt-preset-select" onClick={() => onSelect(item)} title={item}>
                                {promptHistoryLabel(item)}
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function BananaHome({ state, actions, active = true }) {
    const [paramsOpen, setParamsOpen] = useState(false);
    const [paramMenuStyle, setParamMenuStyle] = useState(null);
    const [captureOpen, setCaptureOpen] = useState(true);
    const [promptOpen, setPromptOpen] = useState(true);
    const [promptPresetOpen, setPromptPresetOpen] = useState(false);
    const [promptHistoryOpen, setPromptHistoryOpen] = useState(false);
    const [promptPresetMenuStyle, setPromptPresetMenuStyle] = useState(null);
    const [promptHistoryMenuStyle, setPromptHistoryMenuStyle] = useState(null);
    const [promptPresetButtonStyle, setPromptPresetButtonStyle] = useState(null);
    const [promptHistoryButtonStyle, setPromptHistoryButtonStyle] = useState(null);
    const [promptPresetDialogStep, setPromptPresetDialogStep] = useState("");
    const [promptPresetDraft, setPromptPresetDraft] = useState("");
    const [promptPresetNameDraft, setPromptPresetNameDraft] = useState("");
    const [recipeDialogOpen, setRecipeDialogOpen] = useState(false);
    const [recipeNameDraft, setRecipeNameDraft] = useState("");
    const [activeRecipeId, setActiveRecipeId] = useState("");
    const [promptGuideChoices, setPromptGuideChoices] = useState([]);
    const [promptSubmitDialogOpen, setPromptSubmitDialogOpen] = useState(false);
    const promptLlmState = bananaLlmTestDisplay(state.llmTesting, state.llmTestResult);
    const promptImages = Array.isArray(state.promptImages) ? state.promptImages : [];
    const paramsRef = useRef(null);
    const paramsMenuRef = useRef(null);
    const promptPresetBtnRef = useRef(null);
    const promptPresetMenuRef = useRef(null);
    const promptHistoryBtnRef = useRef(null);
    const promptHistoryMenuRef = useRef(null);
    const promptTextareaRef = useRef(null);
    const homeProviderOptions = [
        AJI,
        GRS,
        ...state.thirdProviderOptions
            .filter((id) => id !== THIRD_PROVIDER_CLEAR_OPTION)
            .map(bananaHomeThirdProviderOption),
        THIRD_PROVIDER_CLEAR_OPTION,
    ];
    const hasSelectedHomeThirdProvider = state.provider === THIRD && state.thirdProviderOptions.includes(state.thirdProviderId);
    const homeProviderValue = hasSelectedHomeThirdProvider ? bananaHomeThirdProviderOption(state.thirdProviderId) : state.provider === THIRD ? "" : state.provider;
    const homeProviderDisplayValue = hasSelectedHomeThirdProvider
        ? state.thirdProviderLabel
        : state.provider === THIRD ? "选择供应商" : (PROVIDER_LABELS[state.provider] || "");
    const getHomeProviderLabel = (option) => {
        if (option === AJI || option === GRS) return PROVIDER_LABELS[option];
        const id = bananaHomeThirdProviderId(option);
        return actions.getThirdProviderLabel(id || option);
    };
    const getHomeProviderContent = (option) => {
        if (option === AJI || option === GRS) return <span className="banana-third-provider-name">{PROVIDER_LABELS[option]}</span>;
        const id = bananaHomeThirdProviderId(option);
        return actions.getThirdProviderContent(id || option);
    };
    const selectHomeProvider = (option) => {
        if (option === AJI || option === GRS) {
            actions.setProvider(option);
            return;
        }
        const id = option === THIRD_PROVIDER_CLEAR_OPTION ? option : bananaHomeThirdProviderId(option);
        if (!id) return;
        if (id === THIRD_PROVIDER_CLEAR_OPTION) setParamsOpen(false);
        actions.selectThirdProvider(id);
    };
    const scrollPromptToStart = useCallback(() => {
        const reset = () => {
            if (!promptTextareaRef.current) return;
            promptTextareaRef.current.scrollTop = 0;
            promptTextareaRef.current.scrollLeft = 0;
        };
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(reset);
        else setTimeout(reset, 0);
    }, []);
    const modelKey = state.activeModelKey || state.provider;
    const models = state.provider === THIRD
        ? bananaThirdStoredModels(state.models[modelKey], modelKey)
        : (state.models[modelKey] || state.models[state.provider] || []);
    const rawActiveModel = state.modelByProvider[modelKey] || (state.provider === THIRD ? "" : state.modelByProvider[state.provider]) || "";
    const activeModel = bananaModelBaseId(rawActiveModel);
    const rawModelOptions = models;
    const providerPrices = state.modelPrices?.[modelKey] || (state.provider === THIRD ? {} : state.modelPrices?.[state.provider]) || {};
    const rawProviderModelOptions = state.provider === THIRD
        ? bananaThirdUsableModels(rawModelOptions, state.activeThirdProtocol || BANANA_THIRD_PROTOCOL_OPENAI)
        : bananaProviderModelOptions(state.provider, rawModelOptions, state.activeThirdProtocol || BANANA_THIRD_PROTOCOL_OPENAI);
    const normalizedModelOptions = bananaDisplayModelOptions(rawProviderModelOptions);
    const modelStars = normalizeModelStarList(state.modelStars?.[modelKey] || (state.provider === THIRD ? [] : state.modelStars?.[state.provider]) || []);
    const modelOptions = sortModelsByStars(normalizedModelOptions, modelStars);
    const displayModel = modelOptions.includes(activeModel) ? activeModel : modelOptions[0] || "";
    const displayProtocol = bananaEffectiveThirdProtocol(state.activeThirdProtocol, displayModel);
    const nativeSizeCapability = bananaNativeSizeCapability(state.provider, state.thirdBaseUrl, displayProtocol, displayModel);
    const sizeOptions = bananaSizeOptionsForModel(rawProviderModelOptions, displayModel, nativeSizeCapability.options, nativeSizeCapability.nativeOnly);
    const displaySize = sizeOptions.includes(state.size) ? state.size : sizeOptions[0];
    const selectedModelForSize = bananaResolveModelForSize(rawProviderModelOptions, displayModel, displaySize);
    const selectedModelPrice = bananaModelPriceText(state.provider, selectedModelForSize, displaySize, providerPrices);
    const renderModelOption = useCallback((item) => {
        const itemModelForSize = bananaResolveModelForSize(rawProviderModelOptions, item, displaySize);
        const price = bananaModelPriceText(state.provider, itemModelForSize, displaySize, providerPrices);
        const starred = modelStars.includes(String(item || "").toLowerCase());
        return (
            <span className="banana-model-option">
                <button
                    type="button"
                    className={`banana-model-star ${starred ? "is-starred" : ""}`}
                    title={starred ? "取消置顶" : "置顶模型"}
                    onMouseDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                    }}
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        actions.toggleModelStar(modelKey, item);
                    }}
                >
                    ★
                </button>
                <span className="banana-model-option-name">{item}</span>
                {price ? <small>{price}</small> : null}
            </span>
        );
    }, [actions, displaySize, modelKey, modelStars, providerPrices, rawProviderModelOptions, state.provider]);
    const modelOptionTitle = useCallback((item) => {
        const itemModelForSize = bananaResolveModelForSize(rawProviderModelOptions, item, displaySize);
        const price = bananaModelPriceText(state.provider, itemModelForSize, displaySize, providerPrices);
        return price ? `${item} · ${price}` : item;
    }, [displaySize, providerPrices, rawProviderModelOptions, state.provider]);
    const modelSelectKey = `${state.provider}:${modelKey}:${state.activeThirdProtocol || ""}:${rawProviderModelOptions.join("\u001f")}`;
    const paramTriggerValue = homeProviderDisplayValue;
    useLayoutEffect(() => {
        if (active) return;
        setParamsOpen(false);
        setPromptPresetOpen(false);
        setPromptHistoryOpen(false);
        setPromptPresetDialogStep("");
        setPromptSubmitDialogOpen(false);
        setPromptGuideChoices([]);
        setRecipeDialogOpen(false);
    }, [active]);
    useEffect(() => {
        if (!paramsOpen) return undefined;
        const onMouseDown = (event) => {
            const target = event.target;
            if (paramsRef.current?.contains(target)) return;
            if (paramsMenuRef.current?.contains(target)) return;
            if (target?.closest?.(".xlrh-param-select-menu")) return;
            setParamsOpen(false);
        };
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [paramsOpen]);
    useEffect(() => {
        if (!promptPresetOpen && !promptHistoryOpen) return undefined;
        const onMouseDown = (event) => {
            const target = event.target;
            if (promptPresetBtnRef.current?.contains(target)) return;
            if (promptPresetMenuRef.current?.contains(target)) return;
            if (promptHistoryBtnRef.current?.contains(target)) return;
            if (promptHistoryMenuRef.current?.contains(target)) return;
            setPromptPresetOpen(false);
            setPromptHistoryOpen(false);
        };
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [promptPresetOpen, promptHistoryOpen]);
    const refreshParamMenuStyle = useCallback(() => {
        setParamMenuStyle(bananaParamMenuStyle(paramsRef.current));
    }, []);
    const refreshPromptPresetMenuStyle = useCallback(() => {
        setPromptPresetMenuStyle(bananaPromptMenuStyle(promptPresetBtnRef.current));
        setPromptPresetButtonStyle(bananaPromptPresetButtonStyle(promptPresetBtnRef.current));
    }, []);
    const refreshPromptHistoryMenuStyle = useCallback(() => {
        setPromptHistoryMenuStyle(bananaPromptMenuStyle(promptHistoryBtnRef.current));
        setPromptHistoryButtonStyle(bananaPromptPresetButtonStyle(promptHistoryBtnRef.current));
    }, []);
    useLayoutEffect(() => {
        if (!paramsOpen) {
            setParamMenuStyle(null);
            return undefined;
        }
        refreshParamMenuStyle();
        window.addEventListener("scroll", refreshParamMenuStyle, true);
        window.addEventListener("resize", refreshParamMenuStyle);
        return () => {
            window.removeEventListener("scroll", refreshParamMenuStyle, true);
            window.removeEventListener("resize", refreshParamMenuStyle);
        };
    }, [paramsOpen, refreshParamMenuStyle]);
    useLayoutEffect(() => {
        if (!promptPresetOpen) {
            setPromptPresetMenuStyle(null);
            setPromptPresetButtonStyle(null);
            return undefined;
        }
        refreshPromptPresetMenuStyle();
        window.addEventListener("scroll", refreshPromptPresetMenuStyle, true);
        window.addEventListener("resize", refreshPromptPresetMenuStyle);
        return () => {
            window.removeEventListener("scroll", refreshPromptPresetMenuStyle, true);
            window.removeEventListener("resize", refreshPromptPresetMenuStyle);
        };
    }, [promptPresetOpen, refreshPromptPresetMenuStyle]);
    useLayoutEffect(() => {
        if (!promptHistoryOpen) {
            setPromptHistoryMenuStyle(null);
            setPromptHistoryButtonStyle(null);
            return undefined;
        }
        refreshPromptHistoryMenuStyle();
        window.addEventListener("scroll", refreshPromptHistoryMenuStyle, true);
        window.addEventListener("resize", refreshPromptHistoryMenuStyle);
        return () => {
            window.removeEventListener("scroll", refreshPromptHistoryMenuStyle, true);
            window.removeEventListener("resize", refreshPromptHistoryMenuStyle);
        };
    }, [promptHistoryOpen, refreshPromptHistoryMenuStyle]);
    const openPromptPresetDialog = useCallback(() => {
        setPromptPresetOpen(false);
        setPromptHistoryOpen(false);
        setPromptPresetDraft("");
        setPromptPresetNameDraft("");
        setPromptPresetDialogStep("prompt");
    }, []);
    const closePromptPresetDialog = useCallback(() => {
        setPromptPresetDialogStep("");
        setPromptPresetDraft("");
        setPromptPresetNameDraft("");
    }, []);
    const confirmPromptPresetDraft = useCallback(() => {
        if (!String(promptPresetDraft || "").trim()) {
            actions.pushStatus?.("请填写提示词", 2500);
            return;
        }
        setPromptPresetDialogStep("name");
    }, [actions.pushStatus, promptPresetDraft]);
    const commitPromptPreset = useCallback(async (name) => {
        const saved = await actions.savePromptPreset(name, promptPresetDraft);
        if (saved) closePromptPresetDialog();
    }, [actions.savePromptPreset, closePromptPresetDialog, promptPresetDraft]);
    const optimizePromptWithGuideRef = useRef(actions.optimizePromptWithGuide);
    optimizePromptWithGuideRef.current = actions.optimizePromptWithGuide;
    const beginPromptOptimization = useCallback(async () => {
        const guides = await actions.getPromptOptimizationGuides();
        if (guides.length === 1) {
            const optimized = await optimizePromptWithGuideRef.current(guides[0]);
            if (optimized) scrollPromptToStart();
            return;
        }
        if (guides.length > 1) setPromptGuideChoices(guides);
    }, [actions.getPromptOptimizationGuides, scrollPromptToStart]);
    const choosePromptGuide = useCallback(async (guide) => {
        setPromptGuideChoices([]);
        const optimized = await optimizePromptWithGuideRef.current(guide);
        if (optimized) scrollPromptToStart();
    }, [scrollPromptToStart]);
    const requestRun = useCallback(() => {
        if (promptImages.length) {
            setPromptSubmitDialogOpen(true);
            return;
        }
        actions.run();
    }, [actions.run, promptImages.length]);
    const continueRunWithoutPromptImage = useCallback(() => {
        actions.clearPromptImage();
        setPromptSubmitDialogOpen(false);
        actions.run();
    }, [actions.clearPromptImage, actions.run]);
    const showGeminiBatchToggle = state.provider === THIRD
        && isGoogleGeminiApiProvider(state.thirdBaseUrl)
        && !isGoogleImagenModel(displayModel);
    const paramsMenu = (
        <div ref={paramsMenuRef} className="banana-param-menu banana-param-menu--portal" style={paramMenuStyle}>
            <div className="banana-controls">
                <CustomSelect label="供应商" value={homeProviderValue} compareValue={homeProviderValue} displayValue={homeProviderDisplayValue} options={homeProviderOptions} getItemLabel={getHomeProviderLabel} getItemContent={getHomeProviderContent} onChange={selectHomeProvider} dropdownPlacement="down" useDropdownPortal />
                <CustomSelect key={modelSelectKey} label="模型" value={displayModel} displayValue={displayModel || "请刷新模型"} options={modelOptions} onChange={actions.setModel} getItemContent={renderModelOption} getItemTitle={modelOptionTitle} suffix={selectedModelPrice ? <span className="banana-model-price-inline">{selectedModelPrice}</span> : null} controlClassName="banana-model-select" portalDropdownClassName="banana-model-select-menu" dropdownPlacement="down" useDropdownPortal />
                <CustomSelect label="分辨率" value={displaySize} displayValue={displaySize} options={sizeOptions} onChange={actions.setSize} dropdownPlacement="down" useDropdownPortal />
                <Stepper label="并发" value={state.concurrency} min={1} max={8} onChange={actions.setConcurrency} />
                <Stepper label="超时" value={state.timeoutSec} min={60} max={1800} onChange={actions.setTimeoutSec} suffix="s" />
                {showGeminiBatchToggle && (
                    <div className="banana-stepper banana-batch-toggle" title="Google Gemini 官方 Batch 异步模式：费用半价，后台队列排队（通常几分钟至数小时）">
                        <span className="banana-stepper-label">Batch</span>
                        <div className="banana-batch-switch" role="group" aria-label="Gemini Batch 异步模式">
                            <button
                                type="button"
                                className={`banana-batch-switch-btn ${!state.geminiBatchMode ? "is-active" : ""}`}
                                aria-pressed={!state.geminiBatchMode}
                                onClick={() => actions.setGeminiBatchMode(false)}
                            >
                                实时
                            </button>
                            <button
                                type="button"
                                className={`banana-batch-switch-btn ${state.geminiBatchMode ? "is-active is-batch" : ""}`}
                                aria-pressed={!!state.geminiBatchMode}
                                onClick={() => actions.setGeminiBatchMode(true)}
                            >
                                异步半价
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
    const promptPresetMenu = (
        <div ref={promptPresetMenuRef} className="banana-prompt-preset-menu-portal" style={promptPresetMenuStyle}>
            <BananaPromptPresetMenu
                presets={state.promptPresets}
                starredPresetIds={state.promptPresetStars}
                onAdd={openPromptPresetDialog}
                onSelect={(item) => {
                    actions.setPrompt(item.prompt || "");
                    setPromptPresetOpen(false);
                }}
                onToggleStar={actions.togglePromptPresetStar}
                onDelete={actions.deletePromptPreset}
            />
        </div>
    );
    const promptHistoryMenu = (
        <div ref={promptHistoryMenuRef} className="banana-prompt-preset-menu-portal" style={promptHistoryMenuStyle}>
            <BananaPromptHistoryMenu
                history={state.promptHistory}
                onSelect={(item) => {
                    actions.setPrompt(item || "");
                    setPromptHistoryOpen(false);
                }}
                onDelete={actions.deletePromptHistory}
                onClear={actions.clearPromptHistory}
            />
        </div>
    );
    const promptPresetDialog = promptPresetDialogStep && typeof document !== "undefined" && document.body
        ? createPortal(
            <div className="xl-popup-overlay banana-prompt-preset-overlay" onClick={closePromptPresetDialog}>
                {promptPresetDialogStep === "prompt" ? (
                    <div className="xl-popup-dialog banana-prompt-add-dialog" role="dialog" aria-modal="true" aria-label="添加提示词" onClick={(event) => event.stopPropagation()}>
                        <div className="xl-popup-title">添加提示词</div>
                        <div className="xl-popup-body">
                            <textarea
                                className="banana-prompt-dialog-textarea"
                                value={promptPresetDraft}
                                onChange={(event) => setPromptPresetDraft(event.target.value)}
                                placeholder="输入提示词"
                                autoFocus
                            />
                        </div>
                        <div className="xl-popup-actions">
                            <button type="button" className="xl-btn xl-btn-primary" disabled={!String(promptPresetDraft || "").trim()} onClick={confirmPromptPresetDraft}>确定</button>
                        </div>
                    </div>
                ) : (
                    <div className="xl-popup-dialog banana-prompt-name-dialog" role="dialog" aria-modal="true" aria-label="提示词命名" onClick={(event) => event.stopPropagation()}>
                        <div className="xl-popup-title">提示词命名</div>
                        <div className="xl-popup-body">
                            <div className="xl-input-wrapper">
                                <input className="xl-input-field banana-prompt-name-input" type="text" value={promptPresetNameDraft} onChange={(event) => setPromptPresetNameDraft(event.target.value)} placeholder="输入预设名称" autoFocus />
                            </div>
                        </div>
                        <div className="xl-popup-actions">
                            <button type="button" className="xl-btn xl-btn-primary" disabled={!String(promptPresetNameDraft || "").trim()} onClick={() => commitPromptPreset(promptPresetNameDraft)}>确定</button>
                            <button type="button" className="xl-btn xl-btn-secondary" onClick={() => commitPromptPreset("")}>默认</button>
                        </div>
                    </div>
                )}
            </div>,
            document.body
        )
        : null;
    const promptGuideDialog = promptGuideChoices.length && typeof document !== "undefined" && document.body
        ? createPortal(
            <div className="xl-popup-overlay banana-prompt-guide-overlay" onClick={() => setPromptGuideChoices([])}>
                <div className="xl-popup-dialog banana-prompt-guide-dialog" role="dialog" aria-modal="true" aria-label="选择提示词规范" onClick={(event) => event.stopPropagation()}>
                    <div className="xl-popup-title">选择提示词规范</div>
                    <div className="xl-popup-body banana-prompt-guide-list">
                        {promptGuideChoices.map((guide) => (
                            <button key={guide.name} type="button" className="banana-prompt-guide-option" title={guide.name} onClick={() => choosePromptGuide(guide)}>{guide.name}</button>
                        ))}
                    </div>
                    <div className="xl-popup-actions"><button type="button" className="xl-btn xl-btn-secondary" onClick={() => setPromptGuideChoices([])}>取消</button></div>
                </div>
            </div>,
            document.body
        )
        : null;
    const promptImageSubmitDialog = promptSubmitDialogOpen && typeof document !== "undefined" && document.body
        ? createPortal(
            <div className="xl-popup-overlay banana-prompt-image-submit-overlay" onClick={() => setPromptSubmitDialogOpen(false)}>
                <div className="xl-popup-dialog banana-prompt-image-submit-dialog" role="dialog" aria-modal="true" aria-label="删除提示词参考图片" onClick={(event) => event.stopPropagation()}>
                    <div className="xl-popup-title">提示词中还有参考图片</div>
                    <div className="xl-popup-body">生成任务不会使用这些提示词参考图片。</div>
                    <div className="xl-popup-actions">
                        <button type="button" className="xl-btn xl-btn-primary" onClick={continueRunWithoutPromptImage}>删除图片并继续</button>
                        <button type="button" className="xl-btn xl-btn-secondary" onClick={() => setPromptSubmitDialogOpen(false)}>取消</button>
                    </div>
                </div>
            </div>,
            document.body
        )
        : null;
    const recipeStripItems = mergeBananaRecipeStripItems(state.recipes, state.promptPresets, state.promptPresetStars);
    const openRecipeDialog = useCallback(() => {
        setRecipeNameDraft("");
        setRecipeDialogOpen(true);
    }, []);
    const closeRecipeDialog = useCallback(() => {
        setRecipeDialogOpen(false);
        setRecipeNameDraft("");
    }, []);
    const commitRecipe = useCallback(() => {
        const saved = actions.saveRecipe?.({
            name: recipeNameDraft,
            provider: state.provider,
            thirdProviderId: state.thirdProviderId,
            model: displayModel,
            size: displaySize,
            concurrency: state.concurrency,
            geminiBatchMode: state.geminiBatchMode,
            prompt: state.prompt,
        });
        if (saved) closeRecipeDialog();
    }, [actions, closeRecipeDialog, displayModel, displaySize, recipeNameDraft, state.concurrency, state.geminiBatchMode, state.prompt, state.provider, state.thirdProviderId]);
    const handleSelectRecipeItem = useCallback((item) => {
        if (!item) return;
        setActiveRecipeId(item.id);
        actions.applyRecipe?.(item);
    }, [actions]);
    const recipeDialog = recipeDialogOpen && typeof document !== "undefined" && document.body
        ? createPortal(
            <div className="xl-popup-overlay banana-recipe-overlay" onClick={closeRecipeDialog}>
                <div className="xl-popup-dialog banana-recipe-dialog" role="dialog" aria-modal="true" aria-label="保存当前快捷配方" onClick={(event) => event.stopPropagation()}>
                    <div className="xl-popup-title">保存快捷配方</div>
                    <div className="xl-popup-subtitle">同时保存当前供应商、模型、分辨率、并发、Batch 模式与提示词</div>
                    <div className="xl-popup-body">
                        <div className="xl-input-wrapper">
                            <input
                                className="xl-input-field"
                                type="text"
                                value={recipeNameDraft}
                                onChange={(event) => setRecipeNameDraft(event.target.value)}
                                placeholder="配方名称（如：人像精修 2K）"
                                autoFocus
                            />
                        </div>
                    </div>
                    <div className="xl-popup-actions">
                        <button type="button" className="xl-btn xl-btn-secondary" onClick={closeRecipeDialog}>取消</button>
                        <button type="button" className="xl-btn xl-btn-primary" onClick={commitRecipe}>保存配方</button>
                    </div>
                </div>
            </div>,
            document.body
        )
        : null;
    const runCtaSuffix = [
        displaySize && displaySize !== "auto" ? displaySize : "",
        Number(state.concurrency) > 1 ? `×${state.concurrency}` : "",
        showGeminiBatchToggle && state.geminiBatchMode ? "半价" : "",
    ].filter(Boolean).join(" · ");
    return <div className="banana-home banana-arch3">
        {promptPresetDialog}
        {promptGuideDialog}
        {promptImageSubmitDialog}
        {recipeDialog}

        {/* Asymmetric Bento Grid (Left Visual Capture + Right Quick Spec Tiles) */}
        <div className="banana-bento-grid">
            <div className="banana-bento-tile banana-bento-capture-tile">
                <div className="banana-bento-tile-head">
                    <span className="banana-bento-tile-label"><IconBentoCamera /><span>{state.multiImageMode ? "主图 / 多图" : "主图选区"}</span></span>
                    <button
                        type="button"
                        className={`banana-prompt-preset-btn banana-multi-image-btn ${state.multiImageMode ? "is-open" : ""}`}
                        title="切换单图/多图参考模式"
                        aria-label="多图模式"
                        onClick={(event) => {
                            event.stopPropagation();
                            actions.setMultiImageMode(!state.multiImageMode);
                        }}
                    >
                        {state.multiImageMode ? "多图 ✓" : "+多图"}
                    </button>
                </div>
                <div className="banana-bento-capture-body">
                    <RhImagePreviewField
                        label={state.multiImageMode ? "图一" : "主图"}
                        pending={state.pendingUpload}
                        busy={state.multiImageMode ? state.capturing === BANANA_MAIN_IMAGE_SLOT : !!state.capturing}
                        onCapture={() => (state.multiImageMode ? actions.capture(BANANA_MAIN_IMAGE_SLOT) : actions.capture())}
                        onClear={() => (state.multiImageMode ? actions.clearCapture(BANANA_MAIN_IMAGE_SLOT) : actions.clearCapture())}
                        minPreviewHeight={112}
                    />
                </div>
            </div>

            <div className="banana-bento-spec-stack">
                <div className="banana-bento-tile banana-bento-model-tile">
                    <div ref={paramsRef} className={"banana-param-dropdown banana-bento-param-dropdown" + (paramsOpen ? " is-open" : "")}>
                        <button type="button" className="banana-param-trigger" onClick={() => setParamsOpen((value) => !value)} aria-expanded={paramsOpen} title={`点击展开完整参数设置（含供应商、模型、超时）\n当前：${paramTriggerValue}`}>
                            <span className="banana-param-trigger-content">
                                <span className="banana-param-trigger-label">参数</span>
                                <span className="banana-param-trigger-value" title={paramTriggerValue}>{paramTriggerValue}</span>
                                <span className={"banana-param-trigger-caret" + (paramsOpen ? " is-open" : "")} />
                            </span>
                        </button>
                        <BananaLatencyToast result={state.probeResult} />
                        {paramsOpen && paramMenuStyle && typeof document !== "undefined" && document.body
                            ? createPortal(paramsMenu, document.body)
                            : null}
                    </div>
                    <button type="button" className="banana-bento-model-readout" onClick={() => setParamsOpen(true)} title={displayModel ? `${displayModel}${selectedModelPrice ? ` · ${selectedModelPrice}` : ""}` : "点击选择或刷新模型"}>
                        <span className="banana-bento-model-name">{displayModel || "点击刷新模型"}</span>
                        {selectedModelPrice ? <span className="banana-bento-price-tag">{selectedModelPrice}</span> : null}
                    </button>
                    {sizeOptions.length > 4 || sizeOptions.some((sz) => String(sz || "").length > 5) ? (
                        <div className="banana-bento-size-select">
                            <CustomSelect
                                controlClassName="banana-bento-size-select-box"
                                label="分辨率"
                                value={displaySize}
                                displayValue={displaySize || sizeOptions[0] || "auto"}
                                options={sizeOptions}
                                onChange={actions.setSize}
                                dropdownPlacement="down"
                                useDropdownPortal
                            />
                        </div>
                    ) : (
                        <div className="banana-bento-size-chips" role="group" aria-label="快捷分辨率">
                            {sizeOptions.map((sz) => (
                                <button
                                    key={sz}
                                    type="button"
                                    className={`banana-bento-chip ${displaySize === sz ? "is-active" : ""}`}
                                    onClick={() => actions.setSize(sz)}
                                >
                                    {sz}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                <div className="banana-bento-tile banana-bento-runspec-tile">
                    <div className="banana-bento-conc-row">
                        <div className="banana-bento-conc-meta">
                            <span className="banana-bento-sub-label">并发 &amp; 计费</span>
                            <span className="banana-bento-conc-value">×{state.concurrency}{selectedModelPrice ? ` · ${selectedModelPrice}` : ` · ${state.timeoutSec}s`}</span>
                        </div>
                        <div className="banana-bento-mini-stepper">
                            <button type="button" disabled={state.concurrency <= 1} onClick={() => actions.setConcurrency(Math.max(1, Number(state.concurrency || 1) - 1))} title="减少并发">−</button>
                            <button type="button" disabled={state.concurrency >= 8} onClick={() => actions.setConcurrency(Math.min(8, Number(state.concurrency || 1) + 1))} title="增加并发">+</button>
                        </div>
                    </div>
                    {showGeminiBatchToggle ? (
                        <div className="banana-bento-batch-row" role="group" aria-label="Gemini Batch 异步模式">
                            <button
                                type="button"
                                className={`banana-bento-chip ${!state.geminiBatchMode ? "is-active" : ""}`}
                                aria-pressed={!state.geminiBatchMode}
                                onClick={() => actions.setGeminiBatchMode(false)}
                            >
                                实时
                            </button>
                            <button
                                type="button"
                                className={`banana-bento-chip is-batch ${state.geminiBatchMode ? "is-active" : ""}`}
                                aria-pressed={!!state.geminiBatchMode}
                                onClick={() => actions.setGeminiBatchMode(true)}
                            >
                                异步半价
                            </button>
                        </div>
                    ) : (
                        <button type="button" className="banana-bento-route-pill" onClick={() => setParamsOpen(true)} title={`当前线路：${state.endpointLabel}（点击调整超时等高级参数）`}>
                            <span className="banana-bento-route-dot" />
                            <span className="banana-bento-route-text">{state.endpointLabel || "就绪"}</span>
                        </button>
                    )}
                </div>
            </div>
        </div>

        {/* Expanded Multi-Image Reference Slots when multiImageMode is active */}
        {state.multiImageMode && (
            <div className="banana-bento-multiref-card">
                <div className="banana-multi-ref-row">
                    {BANANA_REF_IMAGE_SLOTS.map((slot) => (
                        <RhImagePreviewField
                            key={slot.key}
                            label={slot.label}
                            pending={state.multiUploads?.[slot.key]}
                            busy={state.capturing === slot.key}
                            onCapture={() => actions.capture(slot.key)}
                            onClear={() => actions.clearCapture(slot.key)}
                            minPreviewHeight={68}
                        />
                    ))}
                </div>
            </div>
        )}

        {/* 3. Prompt Card + Split Action Bar (AI Polish + Primary Generate CTA) */}
        <div className={`xlrh-card banana-prompt-card ${promptOpen ? "" : "is-collapsed"}`}>
            <div className="card-header" onClick={() => setPromptOpen((value) => !value)}>
                <span className="header-title"><span className="title-icon"><IconBentoSparkle /></span><span>提示词</span></span>
                <button
                    ref={promptHistoryBtnRef}
                    type="button"
                    className={`banana-prompt-preset-btn ${promptHistoryOpen ? "is-open" : ""}`}
                    title="历史提示词"
                    aria-label="历史提示词"
                    onClick={(event) => {
                        event.stopPropagation();
                        setPromptPresetOpen(false);
                        setPromptHistoryOpen((value) => !value);
                    }}
                >
                    历史
                </button>
                <button
                    ref={promptPresetBtnRef}
                    type="button"
                    className={`banana-prompt-preset-btn ${promptPresetOpen ? "is-open" : ""}`}
                    title="提示词预设"
                    aria-label="提示词预设"
                    onClick={(event) => {
                        event.stopPropagation();
                        setPromptHistoryOpen(false);
                        setPromptPresetOpen((value) => !value);
                    }}
                >
                    预设
                </button>
                <div className={`collapse-arrow ${promptOpen ? "expanded" : "collapsed"}`}><span className="arrow-icon" /></div>
            </div>
            {promptPresetOpen && promptPresetMenuStyle && typeof document !== "undefined" && document.body
                ? createPortal(promptPresetMenu, document.body)
                : null}
            {promptHistoryOpen && promptHistoryMenuStyle && typeof document !== "undefined" && document.body
                ? createPortal(promptHistoryMenu, document.body)
                : null}
            {promptPresetOpen && promptPresetButtonStyle && typeof document !== "undefined" && document.body
                ? createPortal(
                    <button
                        type="button"
                        className="banana-prompt-preset-btn banana-prompt-preset-btn--portal is-open"
                        style={promptPresetButtonStyle}
                        tabIndex={-1}
                        aria-hidden="true"
                    >
                        预设
                    </button>,
                    document.body
                )
                : null}
            {promptHistoryOpen && promptHistoryButtonStyle && typeof document !== "undefined" && document.body
                ? createPortal(
                    <button
                        type="button"
                        className="banana-prompt-preset-btn banana-prompt-preset-btn--portal is-open"
                        style={promptHistoryButtonStyle}
                        tabIndex={-1}
                        aria-hidden="true"
                    >
                        历史
                    </button>,
                    document.body
                )
                : null}
            <div className={`card-content banana-prompt-content ${promptOpen ? "" : "collapsed"}`}>
                <div className={`banana-prompt-editor ${promptImages.length ? "has-image" : ""}`} onPaste={actions.pastePromptImage}>
                    {promptImages.length ? (
                        <div className={`banana-prompt-image-list ${promptImages.length === 1 ? "is-single" : ""}`}>
                            {promptImages.map((image, index) => (
                                <div key={`${index}_${image.name || "clipboard"}`} className="banana-prompt-image-preview">
                                    <img src={image.dataUrl} alt={`提示词参考图 ${index + 1}`} />
                                    <button type="button" title={`删除提示词参考图 ${index + 1}`} aria-label={`删除提示词参考图 ${index + 1}`} onClick={() => actions.clearPromptImage(index)}>×</button>
                                </div>
                            ))}
                        </div>
                    ) : null}
                    <textarea ref={promptTextareaRef} className="banana-prompt-textarea" value={state.prompt} onChange={(event) => actions.setPrompt(event.target.value)} disabled={!!state.promptOptimization} placeholder="可粘贴图片并输入文本进行优化和润色" />
                </div>
                {promptLlmState ? (
                    <div className={`banana-llm-test-state banana-prompt-llm-state ${promptLlmState.className}`} title={promptLlmState.message || promptLlmState.text}>
                        <span>{promptLlmState.text}</span>
                        {promptLlmState.message ? <span className="banana-prompt-llm-message">{promptLlmState.message}</span> : null}
                    </div>
                ) : null}
                <div className="banana-bento-action-row">
                    <button
                        type="button"
                        className="banana-prompt-preset-btn banana-prompt-optimize-btn"
                        title="优化提示词"
                        aria-label="优化提示词"
                        onClick={(event) => {
                            event.stopPropagation();
                            setPromptOpen(true);
                            setPromptPresetOpen(false);
                            setPromptHistoryOpen(false);
                            beginPromptOptimization();
                        }}
                    >
                        <IconBentoSparkle />
                        <span>AI 润色</span>
                    </button>
                    <button type="button" className={`rh-run-btn banana-bento-run-btn ${state.submitting ? "running" : ""}`} disabled={state.submitting} onClick={requestRun}>
                        {state.submitting ? <span className="rh-run-btn-spinner" /> : <PlayIcon />}
                        <span>{state.submitting ? "正在提交..." : (runCtaSuffix ? `立即生成 · ${runCtaSuffix}` : "立即生成")}</span>
                    </button>
                </div>
                <div className="rh-upload-status-bar banana-status-bar">
                    <div className="rh-status-text banana-status-line" title={`${state.statusText || "就绪"} 当前线路：${state.endpointLabel}`}>
                        <span>{state.statusText || "就绪"}</span>
                        <span className="banana-status-route">线路：{state.endpointLabel}</span>
                    </div>
                    <div className="rh-progress-bar"><div className="rh-progress-fill" style={{ width: `${state.progress}%` }} /></div>
                </div>
            </div>
            {state.promptOptimization ? (
                <div className="banana-prompt-optimization-mask" role="status" aria-live="polite">
                    <span className="banana-prompt-optimization-spinner" aria-hidden="true" />
                    <span className="banana-prompt-optimization-title">优化中…</span>
                    {promptLlmState?.className === "is-ok" ? <span className="banana-prompt-optimization-llm">LLM {promptLlmState.text}</span> : null}
                    <span className="banana-prompt-optimization-guide" title={state.promptOptimization.guideName}>正在使用：{state.promptOptimization.guideName}</span>
                    <button type="button" className="banana-prompt-optimization-cancel" onClick={actions.cancelPromptOptimization}>取消优化</button>
                </div>
            ) : null}
        </div>

        {/* 4. Architecture 3 Unified Filmstrip + Full Task Queue */}
        <BananaQueueCard runs={state.queueRuns} onDismiss={actions.dismiss} onRetryPlace={actions.retryPlace} onTruncate={actions.truncate} />
    </div>;
}

function BananaAccountSettings({ state, actions }) {
    const selectedProvider = state.provider;
    const [expandedContactQq, setExpandedContactQq] = useState(null);
    const [nameDialogOpen, setNameDialogOpen] = useState(false);
    const [nameDraft, setNameDraft] = useState("");
    const stopNestedButtonEvent = useCallback((event) => {
        event?.stopPropagation?.();
    }, []);
    const openThirdNameDialog = useCallback((event) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        const baseUrl = String(state.thirdBaseUrl || "").trim();
        if (!baseUrl) {
            actions.pushStatus?.("请先填写第三方地址", 2500);
            return;
        }
        setNameDraft("");
        setNameDialogOpen(true);
    }, [actions.pushStatus, state.thirdBaseUrl]);
    const closeThirdNameDialog = useCallback(() => {
        setNameDialogOpen(false);
        setNameDraft("");
    }, []);
    const commitThirdProvider = useCallback((name) => {
        const saved = actions.saveThirdProvider(name);
        if (saved) closeThirdNameDialog();
    }, [actions, closeThirdNameDialog]);
    const handleOpenKeyPage = useCallback(async (event, item) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        if (!item?.keyUrl) return;
        const opened = await safeOpenExternal(item.keyUrl, { pushStatus: actions.pushStatus });
        if (opened && typeof actions.pushStatus === "function") actions.pushStatus(`已打开 ${item.label} API Key 页面`, 3000);
    }, [actions.pushStatus]);
    const handleOpenBaseUrl = useCallback(async (event) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        if (!state.thirdBaseUrl) return;
        const target = thirdProviderExternalUrl(state.thirdBaseUrl, state.thirdProviderId);
        await safeOpenExternal(target, { pushStatus: actions.pushStatus });
    }, [actions.pushStatus, state.thirdBaseUrl, state.thirdProviderId]);
    const handleContactQq = useCallback((event, item) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        if (!item?.contactQq) return;
        setExpandedContactQq((current) => current === item.contactQq ? null : item.contactQq);
    }, []);
    const handleCopyContactQq = useCallback(async (event, qq) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        try {
            await navigator.clipboard.writeText(qq);
            actions.pushStatus?.(`已复制 AJI 联系 QQ：${qq}`, 3000);
        } catch (error) {
            actions.pushStatus?.(`AJI 联系 QQ：${qq}`, 5000);
        }
    }, [actions.pushStatus]);
    const providers = [
        {
            id: AJI,
            label: "AJI",
            title: "AJI API Key",
            value: state.ajiApiKey,
            placeholder: "填写 AJI API Key",
            route: BANANA_AJI_ENDPOINTS.map((item) => item.replace(/^https?:\/\//, "")).join(" / "),
            setValue: actions.setAjiApiKey,
            contactQq: BANANA_AJI_CONTACT_QQ,
        },
        {
            id: GRS,
            label: "GRS",
            title: "GRS API Key",
            value: state.grsApiKey,
            placeholder: "填写 GRS API Key",
            route: BANANA_GRS_ENDPOINT.replace(/^https?:\/\//, "").replace(/\/$/, ""),
            setValue: actions.setGrsApiKey,
            keyUrl: BANANA_GRS_API_KEY_URL,
        },
        {
            id: THIRD,
            label: "第三方",
            title: "第三方 API Key",
            value: state.thirdApiKey,
            placeholder: "填写第三方 API Key",
            route: state.thirdDisplayAddress || state.thirdInterfaceAddress || "未填写",
            setValue: actions.setThirdApiKey,
            customBaseUrl: true,
            baseUrlLink: true,
        },
    ];
    const nameDialog = nameDialogOpen ? (
        <div className="xl-popup-overlay" onClick={closeThirdNameDialog}>
            <div className="xl-popup-dialog banana-third-name-dialog" role="dialog" aria-modal="true" aria-label="命名第三方配置" onClick={(event) => event.stopPropagation()}>
                <div className="xl-popup-title">命名第三方配置</div>
                <div className="xl-popup-subtitle">输入名称后保存；不命名则显示地址</div>
                <div className="xl-popup-body">
                    <div className="xl-input-wrapper">
                        <input className="xl-input-field banana-third-name-input" type="text" value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} placeholder="配置名称（可选）" autoFocus />
                    </div>
                </div>
                <div className="xl-popup-actions">
                    <button type="button" className="xl-btn xl-btn-secondary" onClick={closeThirdNameDialog}>取消</button>
                    <button type="button" className="xl-btn xl-btn-primary" onClick={() => commitThirdProvider(nameDraft)}>确定</button>
                    <button type="button" className="xl-btn xl-btn-secondary" onClick={() => commitThirdProvider("")}>默认</button>
                </div>
            </div>
        </div>
    ) : null;
    return <>
    {nameDialog}
    <SettingsCard cardClass="rh-config-card banana-account-card" icon={<IconSettingKey />} title="账户管理" defaultOpen>
        <div className="rh-config-content banana-account-stack">
            <BananaLatencyToast result={state.probeResult} />
            <div className="rh-config-row1"><label className="rh-config-label">供应商</label></div>
            <div className="rh-key-mode-switch" role="tablist" aria-label="Banana 供应商">
                <button type="button" className={`rh-key-mode-btn ${selectedProvider === AJI ? "is-active" : ""}`} onClick={() => actions.setProvider(AJI)} role="tab" aria-selected={selectedProvider === AJI}>AJI</button>
                <button type="button" className={`rh-key-mode-btn ${selectedProvider === GRS ? "is-active" : ""}`} onClick={() => actions.setProvider(GRS)} role="tab" aria-selected={selectedProvider === GRS}>GRS</button>
                <button type="button" className={`rh-key-mode-btn ${selectedProvider === THIRD ? "is-active" : ""}`} onClick={() => actions.setProvider(THIRD)} role="tab" aria-selected={selectedProvider === THIRD}>第三方</button>
            </div>
            <div className="rh-config-row1"><label className="rh-config-label">API Key</label></div>
            <div className="rh-key-field-list">
                {providers.map((item) => {
                    const active = state.provider === item.id;
                    return <div key={item.id} className={`rh-key-field-card banana-key-card ${active ? "is-active" : ""}`} onClick={() => actions.setProvider(item.id)}>
                        <div className="rh-key-field-head">
                            <div className="rh-key-field-title-wrap">
                                <span className="rh-key-field-title">{item.title}</span>
                                {item.keyUrl && <button
                                    type="button"
                                    className="rh-key-field-link-btn"
                                    onPointerDown={stopNestedButtonEvent}
                                    onMouseDown={stopNestedButtonEvent}
                                    onTouchStart={stopNestedButtonEvent}
                                    onClick={(event) => handleOpenKeyPage(event, item)}
                                    title={`打开${item.label} API Key 页面`}
                                    aria-label={`打开${item.label} API Key 页面`}
                                >
                                    <span className="rh-key-field-link-text">跳转</span>
                                    <IconExternalLink />
                                </button>}
                                {item.baseUrlLink && <button
                                    type="button"
                                    className="rh-key-field-link-btn"
                                    onPointerDown={stopNestedButtonEvent}
                                    onMouseDown={stopNestedButtonEvent}
                                    onTouchStart={stopNestedButtonEvent}
                                    onClick={handleOpenBaseUrl}
                                    title="打开第三方地址"
                                    aria-label="打开第三方地址"
                                >
                                    <span className="rh-key-field-link-text">跳转</span>
                                    <IconExternalLink />
                                </button>}
                                {item.keyUrl && <span className="banana-vpn-note">需VPN</span>}
                                {item.contactQq && <button
                                    type="button"
                                    className="rh-key-field-link-btn"
                                    onPointerDown={stopNestedButtonEvent}
                                    onMouseDown={stopNestedButtonEvent}
                                    onTouchStart={stopNestedButtonEvent}
                                    onClick={(event) => handleContactQq(event, item)}
                                    title={`联系 QQ${item.contactQq}`}
                                    aria-label={`联系 QQ${item.contactQq}`}
                                >
                                    <span className="rh-key-field-link-text">联系 QQ</span>
                                </button>}
                            </div>
                            {active && <span className="rh-key-field-badge">当前使用</span>}
                        </div>
                        {item.customBaseUrl && <div className="banana-third-config-select">
                            <CustomSelect
                                label="配置"
                                value={state.thirdProviderId}
                                displayValue={state.thirdProviderLabel}
                                options={state.thirdProviderOptions}
                                onChange={actions.selectThirdProvider}
                                getItemLabel={actions.getThirdProviderLabel}
                                getItemContent={actions.getThirdProviderContent}
                                canDeleteItem={actions.canDeleteThirdProvider}
                                onDeleteItem={actions.deleteThirdProvider}
                                deleteItemLabel="×"
                                dropdownPlacement="down"
                                useDropdownPortal
                            />
                        </div>}
                        {item.customBaseUrl && <div className="banana-third-url-row">
                            <input
                                className="rh-settings-input banana-third-url-input"
                                type="text"
                                value={state.thirdBaseUrl}
                                onChange={(event) => actions.setThirdBaseUrl(event.target.value)}
                                onBlur={(event) => {
                                    const normalized = thirdProviderEditableUrl(event.target.value);
                                    if (normalized && normalized !== event.target.value) actions.setThirdBaseUrl(normalized);
                                }}
                                placeholder="填写第三方真实接口地址"
                            />
                        </div>}
                        <RhSecureKeyField value={item.value} onValueChange={item.setValue} placeholder={item.placeholder} />
                        {item.contactQq && expandedContactQq === item.contactQq && <div className="banana-contact-qq-panel" onClick={stopNestedButtonEvent}>
                            <span className="banana-contact-qq-label">联系 QQ</span>
                            <button type="button" className="banana-contact-qq-number" onClick={(event) => handleCopyContactQq(event, item.contactQq)}>{item.contactQq}</button>
                            <span className="banana-contact-qq-hint">点击号码复制</span>
                        </div>}
                        <div className="banana-fixed-route">{item.customBaseUrl ? "识别接口：" : "固定地址："}{item.route}</div>
                        {item.customBaseUrl && <button type="button" className="rh-settings-test-btn banana-third-save-btn" onClick={openThirdNameDialog}>保存第三方配置</button>}
                    </div>;
                })}
            </div>
            <button type="button" className="rh-settings-test-btn rh-account-refresh banana-query-btn" disabled={state.refreshing} onClick={actions.refresh}>{state.refreshing ? "查询中" : "查询余额并刷新模型"}</button>
        </div>
    </SettingsCard>
    </>;
}

function BananaLlmSettings({ state, actions }) {
    const llmModelStars = normalizeModelStarList(state.llmModelStars?.[state.llmProviderScope]);
    const modelOptions = sortModelsByStars(Array.isArray(state.llmModels) ? state.llmModels.map((item) => item.id) : [], llmModelStars);
    const testState = bananaLlmTestDisplay(state.llmTesting, state.llmTestResult);
    const guideNames = (Array.isArray(state.promptGuides) ? state.promptGuides : []).map((item) => item.name);
    const renderLlmModelOption = useCallback((item) => {
        const starred = llmModelStars.includes(String(item || "").toLowerCase());
        return (
            <span className="banana-model-option">
                <button
                    type="button"
                    className={`banana-model-star ${starred ? "is-starred" : ""}`}
                    title={starred ? "取消置顶" : "置顶模型"}
                    onMouseDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                    }}
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        actions.toggleLlmModelStar(state.llmProviderScope, item);
                    }}
                >
                    ★
                </button>
                <span className="banana-model-option-name">{item}</span>
            </span>
        );
    }, [actions, llmModelStars, state.llmProviderScope]);

    return (
        <SettingsCard cardClass="rh-config-card banana-llm-card" icon={<IconSettingSpark />} title="LLM" defaultOpen>
            <div className="rh-config-content banana-llm-stack">
                <BananaLatencyToast result={state.llmProbeResult} />
                <div className="rh-config-row1"><label className="rh-config-label">选择供应商</label></div>
                <CustomSelect
                    label="供应商"
                    value={state.llmProviderScope}
                    displayValue={state.llmProviderLabel}
                    options={state.llmProviderOptions}
                    onChange={actions.setLlmProviderScope}
                    getItemLabel={actions.getLlmProviderLabel}
                    dropdownPlacement="down"
                    useDropdownPortal
                />
                <div className="rh-config-row1"><label className="rh-config-label">选择大语言模型</label></div>
                <div className="banana-llm-model-row">
                    <div className="banana-llm-model-select-wrap">
                        <CustomSelect
                            label="模型"
                            value={state.llmModel}
                            displayValue={state.llmModelsLoading ? "读取模型中…" : state.llmModel || "暂无语言模型"}
                            options={modelOptions}
                            onChange={actions.setLlmModel}
                            getItemContent={renderLlmModelOption}
                            disabled={state.llmModelsLoading || !modelOptions.length}
                            dropdownPlacement="down"
                            useDropdownPortal
                        />
                    </div>
                    <button type="button" className="icon-btn banana-llm-model-refresh" title="刷新语言模型" aria-label="刷新语言模型" disabled={state.llmModelsLoading} onClick={actions.refreshLlmModels}>
                        <IconRefresh className={state.llmModelsLoading ? "rh-spinning" : ""} />
                    </button>
                </div>
                {state.llmModelStatus ? <div className="banana-llm-model-status" title={state.llmModelStatus}>{state.llmModelStatus}</div> : null}
                <div className="banana-llm-test-row">
                    <button type="button" className="rh-settings-test-btn rh-account-refresh banana-llm-test-btn" disabled={state.llmTesting || state.llmModelsLoading || !state.llmModel} onClick={actions.testLlm}>
                        {state.llmTesting ? "测试中…" : "测试语言模型"}
                    </button>
                    {testState ? <span className={`banana-llm-test-state ${testState.className}`} title={state.llmTestResult?.message || ""}>{testState.text}</span> : null}
                </div>
                <div className="rh-config-row1 banana-llm-guide-head">
                    <label className="rh-config-label">提示词规范</label>
                    <span className="banana-llm-guide-count">{guideNames.length} 个</span>
                </div>
                {guideNames.length ? <div className="banana-llm-guide-names" title={guideNames.join("\n")}>{guideNames.join("、")}</div> : null}
                <div className="banana-llm-guide-actions">
                    <button type="button" className="rh-settings-test-btn" disabled={state.promptGuideReplacing} onClick={actions.replacePromptGuide}>{state.promptGuideReplacing ? "替换中…" : "替换提示词规范文件"}</button>
                    <button type="button" className="rh-settings-test-btn" onClick={actions.openPromptGuideFolder}>打开提示词规范文件夹</button>
                </div>
            </div>
        </SettingsCard>
    );
}

export function BananaShell({ activeProduct = "banana", onChangeProduct, sharedSettings, onRunsChange, sharedTaskRuns, onDismissSharedRun, onRetrySharedPlace, onTruncateSharedRun, onRegisterTaskActions }) {
    const { pushStatus } = sharedSettings;
    const [page, setPage] = useState("home");
    const [provider, setProvider] = usePersistedState("banana_provider", AJI);
    const [ajiApiKey, setAjiApiKey] = usePersistedState("banana_aji_api_key", "");
    const [grsApiKey, setGrsApiKey] = usePersistedState("banana_grs_api_key", "");
    const [thirdBaseUrl, setThirdBaseUrl] = usePersistedState("banana_third_base_url", "");
    const [thirdApiKey, setThirdApiKey] = usePersistedState("banana_third_api_key", "");
    const [thirdProviderId, setThirdProviderId] = usePersistedState("banana_third_provider_id", "");
    const [thirdProviders, setThirdProviders] = usePersistedState("banana_third_providers", []);
    const [models, setModels] = usePersistedState("banana_models", { [AJI]: [], [GRS]: [], [THIRD]: [] });
    const [modelPrices, setModelPrices] = usePersistedState("banana_model_prices", { [AJI]: {}, [GRS]: {}, [THIRD]: {} });
    const [modelStars, setModelStars] = usePersistedState("banana_model_stars", {
        [AJI]: BANANA_DEFAULT_AJI_MODEL_STARS,
        "third:banana_third_volcengine_ark": BANANA_DEFAULT_ARK_MODEL_STARS,
        [BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_MODEL_KEY]: BANANA_DEFAULT_GOOGLE_GEMINI_MODEL_STARS,
    });
    const [modelByProvider, setModelByProvider] = usePersistedState("banana_model_by_provider", { [AJI]: "", [GRS]: "", [THIRD]: "" });
    const [size, setSize] = usePersistedState("banana_size", "2K");
    const [concurrency, setConcurrency] = usePersistedState("banana_concurrency", 1);
    const [timeoutSec, setTimeoutSec] = usePersistedState("banana_timeout_sec", 600);
    const [geminiBatchMode, setGeminiBatchMode] = usePersistedState("banana_gemini_batch_mode", false);
    const [recipes, setRecipes] = usePersistedState("banana_recipes_v1", []);
    const [prompt, setPrompt] = useState("");
    const [promptImages, setPromptImages] = useState([]);
    const [promptPresets, setPromptPresets] = useState([]);
    const [promptPresetStars, setPromptPresetStars] = usePersistedState("banana_prompt_preset_stars", []);
    const [promptHistory, setPromptHistory] = usePersistedState("banana_prompt_history", []);
    const [llmProviderScope, setLlmProviderScope] = usePersistedState("banana_llm_provider_scope", AJI);
    const [llmModelsByProvider, setLlmModelsByProvider] = usePersistedState("banana_llm_models_by_provider", {});
    const [llmModelByProvider, setLlmModelByProvider] = usePersistedState("banana_llm_model_by_provider", {});
    const [llmModelStars, setLlmModelStars] = usePersistedState("banana_llm_model_stars", {
        [BANANA_DEFAULT_THIRD_NVIDIA_MODEL_KEY]: BANANA_DEFAULT_NVIDIA_LLM_MODEL_STARS,
        [BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_MODEL_KEY]: BANANA_DEFAULT_GOOGLE_GEMINI_LLM_MODEL_STARS,
    });
    const [llmModelsLoading, setLlmModelsLoading] = useState(false);
    const [llmModelStatus, setLlmModelStatus] = useState("");
    const [llmTesting, setLlmTesting] = useState(false);
    const [llmTestResult, setLlmTestResult] = useState(null);
    const [llmProbeResult, setLlmProbeResult] = useState(null);
    const [promptGuides, setPromptGuides] = useState([]);
    const [promptGuideReplacing, setPromptGuideReplacing] = useState(false);
    const [promptOptimization, setPromptOptimization] = useState(null);
    const [pendingUpload, setPendingUpload] = useState(null);
    const [multiImageMode, setMultiImageMode] = usePersistedState("banana_multi_image_mode", false);
    const [multiUploads, setMultiUploads] = useState({});
    const [balanceByProvider, setBalanceByProvider] = usePersistedState("banana_balance_by_provider", { [AJI]: null, [GRS]: null, [THIRD]: null });
    const [runs, setRuns] = useState([]);
    const [capturing, setCapturing] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [statusText, setStatusText] = useState("");
    const [activeEndpointByProvider, setActiveEndpointByProvider] = usePersistedState("banana_active_endpoint_by_provider", { [AJI]: "", [GRS]: "", [THIRD]: "" });
    const [activeProtocolByProvider, setActiveProtocolByProvider] = usePersistedState("banana_active_protocol_by_provider", { [THIRD]: "" });
    const [probeResult, setProbeResult] = useState(null);
    const cancelRefs = useRef({});
    const runReleaseRefs = useRef({});
    const truncateRefs = useRef({});
    const batchJobsRefs = useRef({});
    const llmModelLoadSeqRef = useRef(0);
    const llmTestSeqRef = useRef(0);
    const llmTestPromiseRef = useRef(null);
    const refreshSeqRef = useRef(0);
    const thirdRefreshSeqRef = useRef(0);
    const pendingThirdRefreshScopeRef = useRef("");
    const defaultsBootstrappedRef = useRef(false);
    const thirdProvidersRef = useRef(thirdProviders);
    thirdProvidersRef.current = thirdProviders;
    const promptRef = useRef(prompt);
    promptRef.current = prompt;
    const promptImagesRef = useRef(promptImages);
    promptImagesRef.current = promptImages;
    const promptOptimizationRef = useRef(null);
    const submitBusyRef = useRef(null);
    const autoPlaceQueueRef = useRef(Promise.resolve());
    const { confirmCaptureSelection, warningDialog } = useSquareSelectionWarning(pushStatus);
    const isHome = page === "home";
    const config = useMemo(() => ({
        provider,
        baseUrl: provider === GRS ? BANANA_GRS_ENDPOINT : provider === THIRD ? thirdBaseUrl : BANANA_AJI_ENDPOINTS[0],
        apiKey: provider === GRS ? grsApiKey : provider === THIRD ? thirdApiKey : ajiApiKey,
    }), [provider, ajiApiKey, grsApiKey, thirdApiKey, thirdBaseUrl]);
    const thirdInterface = useMemo(() => resolveBananaThirdInterface(thirdBaseUrl), [thirdBaseUrl]);
    const normalizedThirdProviders = useMemo(() => normalizeThirdProviderList(thirdProviders), [thirdProviders]);
    const thirdProviderOptions = useMemo(() => [THIRD_PROVIDER_CLEAR_OPTION, ...normalizedThirdProviders.map((item) => item.id)], [normalizedThirdProviders]);
    const thirdProviderLabelById = useMemo(() => Object.fromEntries(normalizedThirdProviders.map((item) => [item.id, thirdProviderDisplayName(item)])), [normalizedThirdProviders]);
    const thirdProviderLabel = thirdProviderLabelById[thirdProviderId] || "第三方配置";
    const llmProviders = useMemo(() => {
        const activeAjiEndpoint = String(activeEndpointByProvider?.[AJI] || "").trim();
        const ajiPreferredBaseUrl = BANANA_AJI_ENDPOINTS.find((url) => activeAjiEndpoint && url.includes(activeAjiEndpoint.replace(/^https?:\/\//i, "").replace(/\/.*$/, "")))
            || "";
        const builtIn = [
            { scope: AJI, label: "AJI", provider: AJI, baseUrl: BANANA_AJI_ENDPOINTS[0], preferredBaseUrl: ajiPreferredBaseUrl, apiKey: ajiApiKey, protocol: "" },
            { scope: GRS, label: "GRS", provider: GRS, baseUrl: BANANA_GRS_ENDPOINT, apiKey: grsApiKey, protocol: "" },
        ];
        const thirdItems = normalizedThirdProviders.map((item) => {
            const selected = item.id === thirdProviderId;
            const baseUrl = selected ? thirdBaseUrl : item.baseUrl;
            const scope = bananaProviderScopeKey(THIRD, item.id, baseUrl);
            return {
                scope,
                label: thirdProviderDisplayName({ ...item, baseUrl }),
                provider: THIRD,
                baseUrl,
                apiKey: selected ? thirdApiKey : item.apiKey,
                protocol: activeProtocolByProvider[scope] || resolveBananaThirdInterface(baseUrl).protocol || "",
            };
        });
        return [...builtIn, ...thirdItems];
    }, [activeEndpointByProvider, activeProtocolByProvider, ajiApiKey, grsApiKey, normalizedThirdProviders, thirdApiKey, thirdBaseUrl, thirdProviderId]);
    const llmProviderOptions = useMemo(() => llmProviders.map((item) => item.scope), [llmProviders]);
    const selectedLlmProvider = llmProviders.find((item) => item.scope === llmProviderScope) || llmProviders[0];
    const llmConfig = selectedLlmProvider || { scope: AJI, label: "AJI", provider: AJI, baseUrl: BANANA_AJI_ENDPOINTS[0], apiKey: "", protocol: "" };
    const llmCredentialFingerprint = bananaLlmCredentialFingerprint(llmConfig.scope, llmConfig.baseUrl, llmConfig.apiKey);
    const llmCacheEntry = llmModelsByProvider?.[llmConfig.scope];
    const llmModels = llmCacheEntry?.fingerprint === llmCredentialFingerprint && Array.isArray(llmCacheEntry?.items) ? llmCacheEntry.items : [];
    const storedLlmModel = String(llmModelByProvider?.[llmConfig.scope] || "").trim();
    const llmModel = llmModels.some((item) => item.id === storedLlmModel) ? storedLlmModel : llmModels[0]?.id || "";
    const selectedLlmModel = llmModels.find((item) => item.id === llmModel) || null;
    const llmSelectionSignature = selectedLlmModel
        ? `${llmCredentialFingerprint}|${selectedLlmModel.id}|${selectedLlmModel.protocol}|${selectedLlmModel.completionUrl}`
        : "";
    const effectiveLlmTestResult = llmTestResult?.signature === llmSelectionSignature ? llmTestResult : null;
    const llmReady = effectiveLlmTestResult?.ok === true;
    const activeModelKey = bananaProviderScopeKey(provider, thirdProviderId, thirdBaseUrl);
    const currentThirdModel = provider === THIRD ? (modelByProvider[activeModelKey] || modelByProvider[THIRD] || "") : "";
    const currentThirdProtocol = provider === THIRD
        ? bananaEffectiveThirdProtocol(
            activeProtocolByProvider[activeModelKey] || thirdInterface.protocol,
            bananaResolveModelForSize(models[activeModelKey] || [], currentThirdModel, size) || currentThirdModel
        )
        : "";
    const thirdCredentialRef = useRef(`${thirdProviderId}|${thirdProviderRootUrl(thirdBaseUrl)}|${String(thirdApiKey || "").trim()}`);
    const normalizedPromptPresets = useMemo(() => (Array.isArray(promptPresets) ? promptPresets : []).filter((item) => item?.id && item?.prompt), [promptPresets]);
    const updateRun = useCallback((id, patch) => setRuns((items) => items.map((item) => {
        if (item.id !== id) return item;
        const nextStatus = patch?.status ?? item.status;
        const nextElapsed = nextStatus === "running"
            ? elapsedSeconds(item.startTime)
            : (patch?.elapsedSec ?? item.elapsedSec ?? elapsedSeconds(item.startTime));
        return { ...item, ...patch, elapsedSec: nextElapsed };
    })), []);
    const showLlmProbeResult = useCallback((result) => {
        const id = Date.now();
        setLlmProbeResult({ ...result, id });
        setTimeout(() => setLlmProbeResult((current) => current?.id === id ? null : current), 1900);
    }, []);
    const refreshPromptGuides = useCallback(async () => {
        const items = await listBananaPromptGuides();
        setPromptGuides(items);
        return items;
    }, []);
    const refreshLlmModels = useCallback(async () => {
        const loadId = ++llmModelLoadSeqRef.current;
        if (!String(llmConfig.apiKey || "").trim()) {
            setLlmModelsLoading(false);
            setLlmModelStatus("请先在账户管理中填写 API Key");
            return [];
        }
        setLlmModelsLoading(true);
        setLlmModelStatus("读取模型中…");
        setLlmTestResult(null);
        try {
            const items = await fetchBananaLlmModels(llmConfig);
            if (llmModelLoadSeqRef.current !== loadId) return [];
            setLlmModelsByProvider((current) => ({
                ...(current || {}),
                [llmConfig.scope]: { fingerprint: llmCredentialFingerprint, items, fetchedAt: Date.now() },
            }));
            setLlmModelByProvider((current) => {
                const selected = String(current?.[llmConfig.scope] || "").trim();
                const nextModel = items.some((item) => item.id === selected) ? selected : items[0]?.id || "";
                return { ...(current || {}), [llmConfig.scope]: nextModel };
            });
            if (llmModelLoadSeqRef.current === loadId) setLlmModelStatus(items.length ? `已读取 ${items.length} 个语言模型` : "该供应商没有可识别的语言模型");
            return items;
        } catch (error) {
            if (llmModelLoadSeqRef.current === loadId) setLlmModelStatus(`语言模型读取失败：${error?.message || error}`);
            return [];
        } finally {
            if (llmModelLoadSeqRef.current === loadId) setLlmModelsLoading(false);
        }
    }, [llmConfig, llmCredentialFingerprint, setLlmModelByProvider, setLlmModelsByProvider]);

    useEffect(() => {
        if (!llmProviderOptions.includes(llmProviderScope)) setLlmProviderScope(AJI);
    }, [llmProviderOptions, llmProviderScope, setLlmProviderScope]);
    useEffect(() => {
        if (llmModel && storedLlmModel !== llmModel) {
            setLlmModelByProvider((current) => ({ ...(current || {}), [llmConfig.scope]: llmModel }));
        }
    }, [llmConfig.scope, llmModel, setLlmModelByProvider, storedLlmModel]);
    useEffect(() => {
        llmModelLoadSeqRef.current += 1;
        setLlmModelsLoading(false);
    }, [llmCredentialFingerprint]);
    useEffect(() => {
        llmTestSeqRef.current += 1;
        llmTestPromiseRef.current = null;
        setLlmTesting(false);
        setLlmTestResult((current) => current?.signature === llmSelectionSignature ? current : null);
    }, [llmSelectionSignature]);
    useEffect(() => {
        if (isHome || !String(llmConfig.apiKey || "").trim()) return undefined;
        if (llmCacheEntry?.fingerprint === llmCredentialFingerprint) return undefined;
        const timeoutId = setTimeout(() => refreshLlmModels(), 550);
        return () => clearTimeout(timeoutId);
    }, [isHome, llmCacheEntry?.fingerprint, llmConfig.apiKey, llmCredentialFingerprint, refreshLlmModels]);
    useEffect(() => {
        if (isHome) return;
        refreshPromptGuides().catch((error) => setLlmModelStatus(`提示词规范读取失败：${error?.message || error}`));
    }, [isHome, refreshPromptGuides]);

    useEffect(() => {
        const identity = `${thirdProviderId}|${thirdProviderRootUrl(thirdBaseUrl)}|${String(thirdApiKey || "").trim()}`;
        if (thirdCredentialRef.current === identity) return;
        thirdCredentialRef.current = identity;
        pendingThirdRefreshScopeRef.current = "";
        refreshSeqRef.current += 1;
        thirdRefreshSeqRef.current += 1;
        setRefreshing(false);
        const modelKey = bananaProviderScopeKey(THIRD, thirdProviderId, thirdBaseUrl);
        setActiveProtocolByProvider((current) => ({ ...(current || {}), [THIRD]: "", [modelKey]: "" }));
    }, [setActiveProtocolByProvider, thirdApiKey, thirdBaseUrl, thirdProviderId]);

    useEffect(() => {
        let alive = true;
        loadBananaPromptPresets()
            .then((items) => { if (alive) setPromptPresets(items); })
            .catch((error) => pushStatus(`提示词预设读取失败：${error?.message || error}`, 3500));
        return () => { alive = false; };
    }, [pushStatus]);
    useEffect(() => {
        if (activeProduct === "banana") setPage("home");
    }, [activeProduct]);
    const showProbeResult = useCallback((result) => {
        const id = Date.now();
        setProbeResult({ ...result, id });
        setTimeout(() => {
            setProbeResult((current) => current?.id === id ? null : current);
        }, 1900);
    }, []);
    const restoreBananaDefaults = useCallback((options = {}) => {
        const respectDismissed = options?.respectDismissed !== false;
        const dismissed = respectDismissed ? readDismissedDefaultThirdProviderIds() : new Set();
        const currentProviders = thirdProvidersRef.current;
        const hadArk = hasDefaultThirdArkProvider(currentProviders);
        const hadNvidia = hasDefaultThirdNvidiaProvider(currentProviders);
        const hadTencentTokenHub = hasDefaultThirdTencentTokenHubProvider(currentProviders);
        const hadGoogleGemini = hasDefaultThirdGoogleGeminiProvider(currentProviders);
        setThirdProviders((items) => {
            const withDefaults = withDefaultThirdGoogleGeminiProvider(withDefaultThirdTencentTokenHubProvider(withDefaultThirdNvidiaProvider(withDefaultThirdArkProvider(items))));
            if (!dismissed.size) return withDefaults;
            const filtered = normalizeThirdProviderList(withDefaults).filter((item) => !dismissed.has(item.id));
            return sameThirdProviderList(items, filtered) ? items : filtered;
        });
        setActiveProtocolByProvider((current) => withDefaultThirdGoogleGeminiProtocol(withDefaultThirdTencentTokenHubProtocol(withDefaultThirdNvidiaProtocol(withDefaultThirdArkProtocol(current)))));
        return [
            ...(!hadArk && !dismissed.has(BANANA_DEFAULT_THIRD_ARK_PROVIDER.id) ? [BANANA_DEFAULT_THIRD_ARK_PROVIDER.name] : []),
            ...(!hadNvidia && !dismissed.has(BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.id) ? [BANANA_DEFAULT_THIRD_NVIDIA_PROVIDER.name] : []),
            ...(!hadTencentTokenHub && !dismissed.has(BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.id) ? [BANANA_DEFAULT_THIRD_TENCENT_TOKENHUB_PROVIDER.name] : []),
            ...(!hadGoogleGemini && !dismissed.has(BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.id) ? [BANANA_DEFAULT_THIRD_GOOGLE_GEMINI_PROVIDER.name] : []),
        ];
    }, [setActiveProtocolByProvider, setThirdProviders]);
    useEffect(() => {
        if (isRemovedThirdProvider({ baseUrl: thirdBaseUrl })) {
            setThirdProviderId("");
            setThirdBaseUrl("");
            setThirdApiKey("");
        }
    }, [setThirdApiKey, setThirdBaseUrl, setThirdProviderId, thirdBaseUrl]);
    useEffect(() => {
        if (defaultsBootstrappedRef.current) return;
        defaultsBootstrappedRef.current = true;
        restoreBananaDefaults();
    }, [restoreBananaDefaults]);
    useEffect(() => {
        refreshSeqRef.current += 1;
        if (provider === THIRD && pendingThirdRefreshScopeRef.current && pendingThirdRefreshScopeRef.current === activeModelKey) {
            pendingThirdRefreshScopeRef.current = "";
        } else {
            pendingThirdRefreshScopeRef.current = "";
            thirdRefreshSeqRef.current += 1;
        }
        setRefreshing(false);
    }, [activeModelKey, provider]);
    useEffect(() => { onRunsChange?.(runs); }, [onRunsChange, runs]);
    const hasRunningRun = runs.some((run) => run.status === "running");
    useEffect(() => {
        if (!hasRunningRun) return undefined;
        const id = setInterval(() => setRuns((items) => (
            items.some((run) => run.status === "running")
                ? items.map((run) => run.status === "running" ? { ...run, elapsedSec: elapsedSeconds(run.startTime) } : run)
                : items
        )), 500);
        return () => clearInterval(id);
    }, [hasRunningRun]);
    useEffect(() => {
        const id = setInterval(() => setRuns((items) => pruneCompletedRhRuns(items)), 15000);
        return () => clearInterval(id);
    }, []);

    const refresh = useCallback(async () => {
        const seq = ++refreshSeqRef.current;
        thirdRefreshSeqRef.current += 1;
        const restoredDefaults = restoreBananaDefaults();
        const modelKey = provider === THIRD ? activeModelKey : provider;
        if (!String(config.apiKey || "").trim()) {
            return pushStatus(restoredDefaults.length ? `已恢复默认第三方配置：${restoredDefaults.join("、")}` : "请先在账户管理中填写 API Key", 3500);
        }
        setRefreshing(true);
        setBalanceByProvider((current) => ({ ...(current || {}), [modelKey]: null }));
        try {
            let checkedConfig = config;
            try {
                const currentSelectedModel = modelByProvider[modelKey] || modelByProvider[provider] || "";
                let probe;
                try {
                    probe = await probeBananaProvider(config, { model: currentSelectedModel });
                } catch (probeErr) {
                    if ((provider === THIRD || provider === GRS) && currentSelectedModel) {
                        probe = await probeBananaProvider(config, {});
                    } else {
                        throw probeErr;
                    }
                }
                if (refreshSeqRef.current !== seq) return;
                checkedConfig = { ...config, baseUrl: probe.baseUrl, protocol: probe.protocol, endpointUrl: probe.endpointUrl, verifiedModels: probe.models };
                setActiveEndpointByProvider((current) => ({ ...current, [provider]: probe.label || probe.baseUrl }));
                if (provider === THIRD) setActiveProtocolByProvider((current) => ({ ...current, [THIRD]: probe.protocol || "", [modelKey]: probe.protocol || "" }));
                const result = { ok: true, latencyMs: probe.latencyMs, label: probe.label || probe.baseUrl };
                showProbeResult(result);
            } catch (error) {
                if (refreshSeqRef.current !== seq) return;
                const result = { ok: false, latencyMs: error?.latencyMs, label: error?.baseUrl || provider };
                showProbeResult(result);
                throw error;
            }
            const [balanceResult, modelResult, pricingResult] = await Promise.allSettled([fetchBananaBalance(checkedConfig), fetchBananaModels(checkedConfig), fetchBananaPricing(checkedConfig)]);
            if (refreshSeqRef.current !== seq) return;
            setBalanceByProvider((current) => ({
                ...(current || {}),
                [modelKey]: balanceResult.status === "fulfilled"
                    ? balanceResult.value
                    : bananaBalanceFailureRecord(balanceResult.reason),
            }));
            if (pricingResult.status === "fulfilled") setModelPrices((current) => ({ ...current, [modelKey]: pricingResult.value || {}, ...(provider === THIRD ? {} : { [provider]: pricingResult.value || {} }) }));
            if (modelResult.status === "fulfilled") {
                const protocol = checkedConfig.protocol || activeProtocolByProvider[modelKey] || thirdInterface.protocol || "";
                const fetchedModels = provider === AJI && pricingResult.status === "fulfilled"
                    ? mergeBananaAjiModelCatalog(modelResult.value, pricingResult.value)
                    : modelResult.value;
                const list = provider === THIRD
                    ? bananaThirdUsableModels(fetchedModels, protocol)
                    : bananaProviderModelOptions(provider, fetchedModels, protocol);
                setModels((current) => ({ ...current, [modelKey]: list, ...(provider === THIRD ? {} : { [provider]: list }) }));
                setModelByProvider((current) => {
                    const currentModel = bananaModelBaseId(current[modelKey] || (provider === THIRD ? "" : current[provider]) || "");
                    const displayModels = bananaDisplayModelOptions(list);
                    const nextModel = currentModel && displayModels.includes(currentModel) ? currentModel : displayModels[0] || "";
                    return { ...current, [modelKey]: nextModel, ...(provider === THIRD ? {} : { [provider]: nextModel }) };
                });
            }
            const balanceError = balanceResult.reason?.message || String(balanceResult.reason || "未知错误");
            const modelError = modelResult.reason?.message || String(modelResult.reason || "未知错误");
            const balanceUnsupported = balanceResult.status === "rejected" && isBananaBalanceUnsupportedError(balanceResult.reason);
            if (balanceResult.status === "fulfilled" && modelResult.status === "fulfilled") {
                pushStatus("余额和模型已刷新", 3000);
            } else if (balanceResult.status === "fulfilled") {
                pushStatus(`余额已刷新，模型刷新失败：${modelError}`, 6000);
            } else if (balanceUnsupported && modelResult.status === "fulfilled") {
                pushStatus("模型已刷新，余额请到供应商控制台查看", 5000);
            } else if (modelResult.status === "fulfilled") {
                pushStatus(`模型已刷新，余额查询失败：${balanceError}`, 6000);
            } else {
                throw new Error(`余额查询失败：${balanceError}；模型刷新失败：${modelError}`);
            }
        } catch (error) {
            if (refreshSeqRef.current !== seq) return;
            setBalanceByProvider((current) => current?.[modelKey] == null
                ? { ...(current || {}), [modelKey]: bananaBalanceFailureRecord(error) }
                : current);
            pushStatus(`查询失败：${error?.message || error}`, 6000);
        }
        finally {
            if (refreshSeqRef.current === seq) setRefreshing(false);
        }
    }, [activeModelKey, activeProtocolByProvider, config, modelByProvider, provider, pushStatus, restoreBananaDefaults, setActiveEndpointByProvider, setActiveProtocolByProvider, setBalanceByProvider, setModelByProvider, setModelPrices, setModels, showProbeResult, thirdInterface.protocol]);

    const clearCapture = useCallback((slotKey = BANANA_MAIN_IMAGE_SLOT) => {
        const key = slotKey || BANANA_MAIN_IMAGE_SLOT;
        if (key === BANANA_MAIN_IMAGE_SLOT) {
            releaseUploadRecord(pendingUpload);
            setPendingUpload(null);
            return;
        }
        releaseUploadRecord(multiUploads?.[key]);
        setMultiUploads((current) => {
            const next = { ...(current || {}) };
            delete next[key];
            return next;
        });
    }, [multiUploads, pendingUpload, setMultiUploads, setPendingUpload]);

    const savePromptPreset = useCallback(async (name, promptValue = prompt) => {
        const presetName = String(name || "").trim();
        const presetPrompt = String(promptValue || "").trim();
        if (!presetPrompt) return pushStatus("请先填写提示词", 2500);
        const existing = presetName ? normalizedPromptPresets.find((item) => item?.name === presetName) : null;
        const next = { id: existing?.id || `banana_prompt_${Date.now()}`, name: presetName, prompt: presetPrompt, updatedAt: Date.now(), fileName: existing?.fileName };
        try {
            await saveBananaPromptPresetFile(next);
            setPromptPresets(await loadBananaPromptPresets());
        } catch (error) {
            pushStatus(`提示词预设保存失败：${error?.message || error}`, 4500);
            return false;
        }
        pushStatus(presetName ? `已保存提示词预设：${presetName}` : "已保存未命名提示词预设", 2500);
        return true;
    }, [normalizedPromptPresets, prompt, pushStatus]);

    const deletePromptPreset = useCallback(async (id) => {
        const preset = normalizedPromptPresets.find((item) => item?.id === id);
        try {
            await deleteBananaPromptPresetFile(preset);
            setPromptPresets(await loadBananaPromptPresets());
            setPromptPresetStars((current) => normalizeModelStarList(current).filter((item) => item !== String(id || "").toLowerCase()));
        } catch (error) {
            pushStatus(`提示词预设删除失败：${error?.message || error}`, 4500);
            return;
        }
        pushStatus("已删除提示词预设", 2200);
    }, [normalizedPromptPresets, pushStatus, setPromptPresetStars]);

    const togglePromptPresetStar = useCallback((id) => {
        setPromptPresetStars((current) => toggleModelStarList(current, id));
    }, [setPromptPresetStars]);

    const deletePromptHistory = useCallback((item) => {
        setPromptHistory((current) => removePromptHistoryItem(current, item));
    }, [setPromptHistory]);

    const clearPromptHistory = useCallback(() => {
        setPromptHistory([]);
        pushStatus("已清空历史提示词", 2200);
    }, [pushStatus, setPromptHistory]);

    const selectLlmProvider = useCallback((scope) => {
        llmModelLoadSeqRef.current += 1;
        llmTestSeqRef.current += 1;
        llmTestPromiseRef.current = null;
        setLlmModelsLoading(false);
        setLlmTesting(false);
        setLlmProviderScope(scope);
        setLlmModelStatus("");
        setLlmTestResult(null);
    }, [setLlmProviderScope]);
    const selectLlmModel = useCallback((value) => {
        const model = String(value || "").trim();
        llmTestSeqRef.current += 1;
        llmTestPromiseRef.current = null;
        setLlmTesting(false);
        setLlmModelByProvider((current) => ({ ...(current || {}), [llmConfig.scope]: model }));
        setLlmTestResult(null);
    }, [llmConfig.scope, setLlmModelByProvider]);
    const getLlmProviderLabel = useCallback((scope) => llmProviders.find((item) => item.scope === scope)?.label || String(scope || ""), [llmProviders]);
    const testLlmAction = useCallback(() => {
        if (llmTestPromiseRef.current) return llmTestPromiseRef.current;
        const testId = ++llmTestSeqRef.current;
        const signature = llmSelectionSignature;
        const operation = (async () => {
            if (!String(llmConfig.apiKey || "").trim() || !selectedLlmModel) {
                const message = !String(llmConfig.apiKey || "").trim()
                    ? "请先在账户管理中填写 API Key"
                    : "请先在 LLM 卡片选择语言模型";
                setLlmTestResult({ ok: false, message, signature });
                showLlmProbeResult({ ok: false, label: message });
                pushStatus(message, 3000);
                return { ok: false, message };
            }
            setLlmTesting(true);
            setLlmTestResult(null);
            try {
                const result = await testBananaLlm(llmConfig, selectedLlmModel);
                if (llmTestSeqRef.current !== testId) return { ok: false, stale: true };
                const passed = { ok: true, latencyMs: result.latencyMs, signature };
                setLlmTestResult(passed);
                showLlmProbeResult({ ok: true, latencyMs: result.latencyMs, label: selectedLlmModel.id });
                pushStatus("语言模型测试通过", 2500);
                return passed;
            } catch (error) {
                if (llmTestSeqRef.current !== testId) return { ok: false, stale: true };
                const message = error?.message || String(error);
                const failed = { ok: false, message, signature };
                setLlmTestResult(failed);
                showLlmProbeResult({ ok: false, label: message });
                pushStatus(`语言模型不可用：${message}`, 5000);
                return failed;
            } finally {
                if (llmTestSeqRef.current === testId) setLlmTesting(false);
            }
        })();
        llmTestPromiseRef.current = operation;
        operation.finally(() => {
            if (llmTestPromiseRef.current === operation) llmTestPromiseRef.current = null;
        });
        return operation;
    }, [llmConfig, llmSelectionSignature, pushStatus, selectedLlmModel, showLlmProbeResult]);
    const replacePromptGuideAction = useCallback(async () => {
        setPromptGuideReplacing(true);
        try {
            const replacement = await replaceBananaPromptGuide();
            if (!replacement) return;
            await refreshPromptGuides();
            pushStatus(`已替换提示词规范：${replacement.name}`, 3000);
        } catch (error) {
            pushStatus(`提示词规范替换失败：${error?.message || error}`, 4500);
        } finally {
            setPromptGuideReplacing(false);
        }
    }, [pushStatus, refreshPromptGuides]);
    const openPromptGuideFolderAction = useCallback(async () => {
        try {
            await openBananaPromptGuideFolder();
        } catch (error) {
            pushStatus(`提示词规范文件夹打开失败：${error?.message || error}`, 4500);
        }
    }, [pushStatus]);
    const clearPromptImage = useCallback((index) => {
        if (!Number.isInteger(index)) {
            setPromptImages([]);
            return;
        }
        setPromptImages((current) => current.filter((_, itemIndex) => itemIndex !== index));
    }, []);
    const pastePromptImage = useCallback(async (event) => {
        if (promptOptimizationRef.current) {
            event?.preventDefault?.();
            return;
        }
        const clipboard = event?.clipboardData;
        const itemFiles = Array.from(clipboard?.items || [])
            .filter((entry) => entry?.kind === "file" && /^image\//i.test(String(entry?.type || "")))
            .map((entry) => entry.getAsFile?.())
            .filter(Boolean);
        const files = itemFiles.length
            ? itemFiles
            : Array.from(clipboard?.files || []).filter((entry) => /^image\//i.test(String(entry?.type || "")));
        if (!files.length) return;
        event.preventDefault();
        const remaining = Math.max(0, BANANA_PROMPT_IMAGE_LIMIT - promptImages.length);
        if (!remaining) {
            pushStatus(`提示词参考图片最多支持 ${BANANA_PROMPT_IMAGE_LIMIT} 张`, 3000);
            return;
        }
        const selectedFiles = files.slice(0, remaining);
        try {
            const records = await Promise.all(selectedFiles.map((file) => new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                    const dataUrl = typeof reader.result === "string" ? reader.result : "";
                    const match = dataUrl.match(/^data:([^;,]+);base64,/i);
                    if (!match) return reject(new Error("粘贴的图片格式无效"));
                    resolve({ dataUrl, mimeType: match[1], name: String(file.name || "").trim() });
                };
                reader.onerror = () => reject(new Error("粘贴的图片读取失败"));
                reader.readAsDataURL(file);
            })));
            setPromptImages((current) => [...current, ...records].slice(0, BANANA_PROMPT_IMAGE_LIMIT));
            pushStatus(
                files.length > selectedFiles.length
                    ? `提示词参考图片最多支持 ${BANANA_PROMPT_IMAGE_LIMIT} 张，超出的图片未添加`
                    : `已粘贴 ${records.length} 张提示词参考图片`,
                3000
            );
        } catch (error) {
            pushStatus(error?.message || "粘贴的图片读取失败", 3500);
        }
    }, [promptImages.length, pushStatus]);
    const getPromptOptimizationGuides = useCallback(async () => {
        if (!String(prompt || "").trim()) {
            pushStatus("请先填写提示词", 2500);
            return [];
        }
        if (promptImages.length && selectedLlmModel?.vision === false) {
            pushStatus("当前语言模型不支持图片，请选择支持视觉输入的模型", 5000);
            return [];
        }
        if (!llmReady) {
            const testResult = await testLlmAction();
            if (!testResult?.ok) return [];
        }
        try {
            const items = await refreshPromptGuides();
            if (!items.length) pushStatus("没有可用的提示词规范文件", 3500);
            return items;
        } catch (error) {
            pushStatus(`提示词规范读取失败：${error?.message || error}`, 4500);
            return [];
        }
    }, [llmReady, prompt, promptImages.length, pushStatus, refreshPromptGuides, selectedLlmModel, testLlmAction]);
    const optimizePromptWithGuide = useCallback(async (guide) => {
        if (!selectedLlmModel || promptOptimizationRef.current) return false;
        const guideName = String(guide?.name || "").trim();
        if (!guideName) return false;
        const operation = { id: Date.now(), cancel: null };
        promptOptimizationRef.current = operation;
        let guideText;
        try {
            guideText = await readBananaPromptGuide(guideName);
        } catch (error) {
            if (promptOptimizationRef.current === operation) promptOptimizationRef.current = null;
            pushStatus(`提示词规范读取失败：${error?.message || error}`, 4500);
            return false;
        }

        setPromptOptimization({ guideName });
        try {
            const requestText = buildPromptOptimizationInput(guideText, promptRef.current);
            const handle = startBananaLlmCompletion(llmConfig, selectedLlmModel, requestText, { timeoutMs: 180000, images: promptImagesRef.current });
            operation.cancel = handle.cancel;
            const optimized = await handle.promise;
            if (promptOptimizationRef.current !== operation) return false;
            setPrompt(optimized);
            setPromptImages([]);
            pushStatus("提示词优化完成", 2500);
            return true;
        } catch (error) {
            if (promptOptimizationRef.current !== operation) return false;
            const cancelled = String(error?.message || error) === "已取消";
            pushStatus(cancelled ? "已取消提示词优化" : `提示词优化失败：${error?.message || error}`, cancelled ? 2500 : 5000);
            return false;
        } finally {
            if (promptOptimizationRef.current === operation) {
                promptOptimizationRef.current = null;
                setPromptOptimization(null);
            }
        }
    }, [llmConfig, pushStatus, selectedLlmModel]);
    const cancelPromptOptimization = useCallback(() => {
        const operation = promptOptimizationRef.current;
        if (!operation) return;
        promptOptimizationRef.current = null;
        try { operation.cancel?.(); } catch (_) {}
        setPromptOptimization(null);
        pushStatus("已取消提示词优化", 2500);
    }, [pushStatus]);
    useEffect(() => () => {
        try { promptOptimizationRef.current?.cancel?.(); } catch (_) {}
        promptOptimizationRef.current = null;
    }, []);

    const capture = useCallback(async (slotKey = BANANA_MAIN_IMAGE_SLOT) => {
        if (capturing) return;
        const key = slotKey || BANANA_MAIN_IMAGE_SLOT;
        const previous = key === BANANA_MAIN_IMAGE_SLOT ? pendingUpload : multiUploads?.[key];
        const okay = await confirmCaptureSelection({ mode: "canvas", clearCapture: () => clearCapture(key) });
        if (!okay) return;
        setCapturing(key);
        try {
            const item = uploadFromCapture(await captureBananaImage(sharedSettings.uploadLongEdgeMax, sharedSettings.uploadImageFormat), previous);
            if (!item) throw new Error("图像捕获失败");
            releaseUploadRecord(previous);
            if (key === BANANA_MAIN_IMAGE_SLOT) {
                setPendingUpload(item);
            } else {
                setMultiUploads((current) => ({ ...(current || {}), [key]: item }));
            }
            pushStatus(`${bananaSlotLabel(key)}已捕获`, 2000);
        } catch (error) { pushStatus(`捕获失败：${error?.message || error}`, 5000); }
        finally { setCapturing(false); }
    }, [capturing, clearCapture, confirmCaptureSelection, multiUploads, pendingUpload, pushStatus, setMultiUploads, setPendingUpload, sharedSettings.uploadImageFormat, sharedSettings.uploadLongEdgeMax]);

    const enqueueAutoPlace = useCallback((savedFileNames, groupName, bounds, placeToken, docId, options = {}) => {
        const prev = autoPlaceQueueRef.current.catch(() => {});
        const next = prev.then(() => performAutoPlace(savedFileNames, groupName, bounds, placeToken, docId, { force: true, group: options.group !== false }));
        autoPlaceQueueRef.current = next.catch(() => {});
        return next;
    }, []);

    const run = useCallback(async () => {
        const modelKey = provider === THIRD ? activeModelKey : provider;
        const storedModel = modelByProvider[modelKey] || (provider === THIRD ? "" : modelByProvider[provider]) || "";
        const storedModels = provider === THIRD ? bananaThirdStoredModels(models[modelKey], modelKey) : models[modelKey];
        const availableModels = provider === THIRD
            ? bananaThirdUsableModels(storedModels, activeProtocolByProvider[modelKey] || thirdInterface.protocol || BANANA_THIRD_PROTOCOL_OPENAI)
            : bananaProviderModelOptions(provider, storedModels, activeProtocolByProvider[modelKey] || thirdInterface.protocol || BANANA_THIRD_PROTOCOL_OPENAI);
        const availableDisplayModels = bananaDisplayModelOptions(availableModels);
        const normalizedStoredModel = bananaModelBaseId(storedModel);
        const displayModel = availableDisplayModels.includes(normalizedStoredModel) ? normalizedStoredModel : availableDisplayModels[0] || "";
        const taskProtocol = bananaEffectiveThirdProtocol(activeProtocolByProvider[modelKey] || thirdInterface.protocol, displayModel);
        const nativeSizeCapability = bananaNativeSizeCapability(provider, thirdBaseUrl, taskProtocol, displayModel);
        const taskSizeOptions = bananaSizeOptionsForModel(availableModels, displayModel, nativeSizeCapability.options, nativeSizeCapability.nativeOnly);
        const taskSize = taskSizeOptions.includes(size) ? size : taskSizeOptions[0];
        const model = bananaResolveModelForSize(availableModels, displayModel, taskSize);
        const textToImageOnly = provider === THIRD && (
            (isTencentTokenHubImageProvider(thirdBaseUrl)
                && isTencentTokenHubImageModel(model)
                && !tencentTokenHubAcceptsReferenceImages(model))
            || (isGoogleGeminiApiProvider(thirdBaseUrl) && isGoogleImagenModel(model))
        );
        if (!String(config.apiKey || "").trim()) return pushStatus("请先在账户管理中填写 API Key", 3500);
        if (!model) return pushStatus("请先刷新并选择模型", 3500);
        if (submitBusyRef.current) return;
        const submitLock = Symbol("bananaSubmit");
        const releaseSubmitLock = () => {
            if (submitBusyRef.current !== submitLock) return;
            submitBusyRef.current = null;
            setSubmitting(false);
        };
        submitBusyRef.current = submitLock;
        setSubmitting(true);
        let image = pendingUpload;
        let imageEntries = [];
        let placeContext = normalizePlaceContext({ docId: image?.docId, bounds: image?.bounds });
        let requestImages = [];
        let runId = "";
        let total = 1;
        let truncateGate = null;
        let task = null;
        let providerDisplayName = "";
        let useGoogleGeminiBatch = false;
        const cancelToken = { cancelled: false };
        try {
            if (!textToImageOnly) {
                if (!image?.base64 && !image?.uploadSessionId) {
                    const okay = await confirmCaptureSelection({ mode: "canvas", clearCapture });
                    if (!okay) {
                        releaseSubmitLock();
                        return;
                    }
                    setCapturing(BANANA_MAIN_IMAGE_SLOT);
                    try { image = uploadFromCapture(await captureBananaImage(sharedSettings.uploadLongEdgeMax, sharedSettings.uploadImageFormat), pendingUpload); }
                    finally { setCapturing(false); }
                    if (!image) {
                        releaseSubmitLock();
                        return pushStatus("图像捕获失败", 4000);
                    }
                    releaseUploadRecord(pendingUpload);
                    setPendingUpload(image);
                }
                const initialMainRecord = image;
                imageEntries = bananaImageEntries(image, multiUploads, multiImageMode);
                const initialMultiByKey = Object.fromEntries(imageEntries.map((entry) => [entry.key, entry.record]));
                const sessionsToRelease = imageEntries
                    .map((entry) => String(entry?.record?.uploadSessionId || "").trim())
                    .filter(Boolean);
                try {
                    imageEntries = await Promise.all(imageEntries.map(async (entry) => ({
                        ...entry,
                        record: await materializeUploadRecord(entry.record, { release: false }),
                    })));
                    const mainEntry = imageEntries.find((entry) => entry.key === BANANA_MAIN_IMAGE_SLOT);
                    image = mainEntry?.record;
                    const matchesPrior = (cur, prior) => {
                        if (!cur || !prior) return false;
                        if (cur === prior) return true;
                        const curSid = String(cur?.uploadSessionId || "").trim();
                        const priorSid = String(prior?.uploadSessionId || "").trim();
                        return Boolean(curSid && priorSid && curSid === priorSid);
                    };
                    setPendingUpload((current) => (matchesPrior(current, initialMainRecord) ? image : current));
                    if (multiImageMode) {
                        setMultiUploads((current) => {
                            const next = { ...(current || {}) };
                            for (const entry of imageEntries) {
                                if (entry.key !== BANANA_MAIN_IMAGE_SLOT && matchesPrior(next[entry.key], initialMultiByKey[entry.key])) {
                                    next[entry.key] = entry.record;
                                }
                            }
                            return next;
                        });
                    }
                    for (const sessionId of sessionsToRelease) {
                        xiaoliangRhReleaseUploadSession(sessionId).catch(() => {});
                    }
                } catch (error) {
                    releaseSubmitLock();
                    return pushStatus(`图像编码失败：${error?.message || error}`, 5000);
                }
                if (!image?.base64) {
                    releaseSubmitLock();
                    return pushStatus("图像编码失败", 4000);
                }
                placeContext = normalizePlaceContext({ docId: image?.docId, bounds: image?.bounds }) || await recordPlaceContext();
            } else {
                placeContext = placeContext || await recordPlaceContext();
                pushStatus("该模型仅支持文生图，捕获图像不会上传", 3000);
            }
            if (!textToImageOnly) {
                requestImages = imageEntries.map((entry) => entry.record).filter((item) => item?.base64);
            }
            runId = `banana_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            runReleaseRefs.current[runId] = releaseSubmitLock;
            total = Math.max(1, Math.min(8, Number(concurrency) || 1));
            truncateGate = createBananaConcurrentResultGate(total);
            truncateRefs.current[runId] = truncateGate;
            const timeoutMs = Math.max(60, Number(timeoutSec) || 600) * 1000;
            const promptSnapshot = textToImageOnly
                ? String(prompt || "")
                : bananaPromptWithImageLabels(prompt, imageEntries, multiImageMode);
            task = { model, size: taskSize, prompt: promptSnapshot, timeoutMs };
            const selectedThirdProvider = provider === THIRD
                ? normalizedThirdProviders.find((item) => item.id === thirdProviderId)
                : null;
            providerDisplayName = provider === THIRD
                ? String(selectedThirdProvider?.name || "").trim()
                    || thirdProviderExternalUrl(selectedThirdProvider?.baseUrl || thirdBaseUrl, selectedThirdProvider?.id || thirdProviderId)
                    || thirdProviderName(selectedThirdProvider?.baseUrl || thirdBaseUrl)
                : PROVIDER_LABELS[provider] || "Banana";
            useGoogleGeminiBatch = !!geminiBatchMode && isGoogleGeminiBatchEligible(config, model);
            setPromptHistory((items) => addPromptHistoryItem(items, prompt));
            setPrompt("");
            cancelRefs.current[runId] = cancelToken;
            setStatusText(useGoogleGeminiBatch ? "正在提交 Batch 异步任务" : total > 1 ? `并发执行中 0/${total}` : "正在提交");
            setRuns((items) => [...items, { id: runId, status: "running", progress: 5, stageText: useGoogleGeminiBatch ? "准备 Batch 异步任务" : "准备任务", startTime: Date.now(), elapsedSec: 0, provider, providerDisplayName, model, total, doneCount: 0, failedCount: 0, batchTotal: total, batchImageTotal: total, batchDone: 0, readyImageCount: 0, canTruncate: !useGoogleGeminiBatch && total > 1, pendingUploads: compactPendingUploadsForTaskPreview(Object.fromEntries(imageEntries.map((entry) => [entry.key, entry.record]))) }]);
        } catch (error) {
            releaseSubmitLock();
            pushStatus(`准备任务失败：${error?.message || error}`, 5000);
            return;
        }
        try {
            const runConfig = await resolveBananaRunConfig(config, task);
            if (cancelToken.cancelled) throw new Error("已取消");
            setActiveEndpointByProvider((current) => ({ ...current, [provider]: runConfig.endpointLabel || runConfig.baseUrl }));
            if (provider === THIRD) setActiveProtocolByProvider((current) => ({ ...current, [THIRD]: runConfig.protocol || "", [modelKey]: runConfig.protocol || "" }));
            showProbeResult({ ok: true, latencyMs: runConfig.latencyMs, label: runConfig.endpointLabel || runConfig.baseUrl });
            updateRun(runId, { stageText: `线路 ${runConfig.endpointLabel || runConfig.baseUrl}${useGoogleGeminiBatch ? " · Batch 异步" : ""}`, progress: 10 });
            let truncated = false;
            let results = [];
            if (useGoogleGeminiBatch) {
                batchJobsRefs.current[runId] = { config: runConfig, jobNames: [] };
                releaseSubmitLock();
                results = await runGoogleGeminiBatchImage(runConfig, task, requestImages, {
                    count: total,
                    shouldCancel: () => cancelToken.cancelled === true,
                    onJobCreated: (jobName) => {
                        const tracker = batchJobsRefs.current[runId];
                        const isFirstJob = tracker ? tracker.jobNames.length === 0 : true;
                        if (tracker && jobName && !tracker.jobNames.includes(jobName)) tracker.jobNames.push(jobName);
                        if (isFirstJob) {
                            updateRun(runId, { stageText: "Batch 已提交，等待队列执行", progress: 18 });
                            setStatusText("Batch 排队中");
                        }
                    },
                    onProgress: ({ stageText, stats }) => {
                        const done = Number(stats?.successfulRequestCount ?? stats?.successful_request_count ?? 0);
                        const failedCount = Number(stats?.failedRequestCount ?? stats?.failed_request_count ?? 0);
                        const progress = done + failedCount > 0
                            ? Math.min(70, 20 + Math.round(((done + failedCount) * 48) / total))
                            : 28;
                        updateRun(runId, { stageText, progress, doneCount: done, failedCount, batchDone: done });
                        setStatusText(stageText);
                    },
                });
                truncateGate.close();
            } else {
                const requests = Array.from({ length: total }, (_, index) => runBananaImage(runConfig, task, requestImages, {
                    shouldCancel: () => cancelToken.cancelled === true || !truncateGate.accepting,
                })
                    .then((urls) => ({ index, urls }), (error) => ({ index, error }))
                    .then((result) => {
                        if (!truncateGate.record(result)) return null;
                        const { settledCount, successfulCount, failedCount, readyImageCount } = truncateGate;
                        const stageText = total > 1 ? `并发执行中 ${settledCount}/${total}，已完成 ${readyImageCount} 张` : "执行中";
                        updateRun(runId, { stageText, progress: Math.min(70, 12 + Math.round(settledCount * 48 / total)), doneCount: successfulCount, failedCount, batchDone: readyImageCount, readyImageCount, canTruncate: total > 1 && settledCount < total });
                        setStatusText(stageText);
                        return result;
                    }));
                releaseSubmitLock();
                const allRequests = Promise.all(requests).then(() => "completed");
                const finishReason = await Promise.race([allRequests, truncateGate.stopPromise]);
                truncateGate.close();
                truncated = finishReason === "truncated";
                results = truncateGate.results.slice().sort((a, b) => a.index - b.index);
            }
            if (cancelToken.cancelled) throw new Error("已取消");
            updateRun(runId, { stageText: truncated ? `已截断，保存 ${truncateGate.readyImageCount} 张图片` : useGoogleGeminiBatch ? "Batch 完成，保存回图" : total > 1 ? "并发结束，统一保存回图" : "保存回图", progress: 74, canTruncate: false, truncated });
            setStatusText(truncated ? "提前截断，正在回图" : useGoogleGeminiBatch ? "Batch 完成，正在回图" : total > 1 ? "并发结束，统一回传" : "保存回图");
            const token = getEffectiveResultFolderToken(RESULT_WORKBENCH_BANANA);
            let folder = null;
            if (token) {
                try { folder = await uxpFs.getEntryForPersistentToken(token); } catch (_) { folder = null; }
            }
            if (!folder) folder = await getTempResultFolder();
            const placeToken = folder?.token || token || null;
            if (!folder || !placeToken) throw new Error("无法访问回图缓存目录");
            const saved = [];
            let complete = 0;
            let failed = 0;
            let firstSaveError = null;
            for (const result of results) {
                if (cancelToken.cancelled) throw new Error("已取消");
                if (result.error) { failed += 1; updateRun(runId, { failedCount: failed, stageText: result.error?.message || "子任务失败" }); continue; }
                const batchSaved = [];
                try {
                    for (const url of result.urls) {
                        if (cancelToken.cancelled) throw new Error("已取消");
                        const file = await saveImageWithBounds(folder, url, saved.length + batchSaved.length + 1, { bounds: placeContext?.bounds ?? null, docId: placeContext?.docId ?? null, runningHubAppName: "Banana", resultSidecar: { platform: "banana", provider, model } });
                        batchSaved.push(file.fileName);
                    }
                } catch (saveErr) {
                    if (cancelToken.cancelled || String(saveErr?.message || "") === "已取消") throw saveErr;
                    failed += 1;
                    if (!firstSaveError) firstSaveError = saveErr;
                    updateRun(runId, { failedCount: failed, stageText: saveErr?.message || "单张回图保存失败" });
                    continue;
                }
                saved.push(...batchSaved);
                complete += 1;
                notifyResultFilesChanged({ folderToken: placeToken });
                updateRun(runId, { progress: Math.min(92, 75 + Math.round(complete * 17 / total)), doneCount: complete, failedCount: failed, batchDone: saved.length, batchImageTotal: Math.max(total, saved.length), stageText: total > 1 ? `统一保存 ${complete}/${total}` : "保存回图" });
            }
            if (cancelToken.cancelled) throw new Error("已取消");
            if (!saved.length) throw results.find((item) => item.error)?.error || firstSaveError || new Error("没有成功返回图片");
            const autoReturn = truncated || readAutoReturnEnabled();
            const concurrentGroupOn = readConcurrentReturnGroupEnabled();
            let placePatch = { placeStatus: autoReturn ? "placed" : "pending", placeSavedFileNames: saved, placeToken, placeBounds: placeContext?.bounds ?? null, placeDocId: placeContext?.docId ?? null, placeGroupName: "Banana 生成", placeGroupEnabled: total > 1 ? concurrentGroupOn : true };
            if (autoReturn) {
                if (cancelToken.cancelled) throw new Error("已取消");
                updateRun(runId, { stageText: "统一回传到 PS", progress: 95 });
                try { await enqueueAutoPlace(saved, "Banana 生成", placeContext?.bounds ?? null, placeToken, placeContext?.docId ?? null, { group: total > 1 ? concurrentGroupOn : true }); }
                catch (error) { placePatch = { ...placePatch, placeStatus: error?.canRetry ? "pending" : "failed", placeError: error?.reason || error?.message || String(error) }; }
            }
            if (cancelToken.cancelled) throw new Error("已取消");
            const completedStage = truncated ? `已提前截断，回图 ${saved.length} 张` : failed ? `完成 ${complete}/${total}，部分失败` : "已完成";
            updateRun(runId, { status: "success", progress: 100, doneCount: complete, failedCount: failed, batchDone: saved.length, batchImageTotal: Math.max(total, saved.length), stageText: completedStage, completedAt: Date.now(), canTruncate: false, truncated, ...placePatch });
            setStatusText(completedStage);
            playSound({ fileName: readSuccessSoundFile(sharedSettings.successSoundFile) });
            fetchBananaBalance(runConfig)
                .then((value) => setBalanceByProvider((current) => ({ ...(current || {}), [modelKey]: value })))
                .catch((error) => setBalanceByProvider((current) => ({ ...(current || {}), [modelKey]: bananaBalanceFailureRecord(error) })));
        } catch (error) {
            const cancelled = cancelToken.cancelled === true || String(error?.message || "") === "已取消";
            const tracker = batchJobsRefs.current[runId];
            if (tracker?.jobNames?.length) {
                tracker.jobNames.forEach((jobName) => cancelGoogleGeminiBatchJob(tracker.config, jobName).catch(() => {}));
            }
            if (!cancelled) {
                logRuntimeEvent("warn", "banana.run.error", {
                    provider,
                    providerDisplayName,
                    model,
                    batchMode: useGoogleGeminiBatch,
                    message: error?.message || String(error),
                });
            }
            updateRun(runId, { status: cancelled ? "cancelled" : "error", progress: 100, stageText: error?.message || String(error), completedAt: Date.now() });
            setStatusText(cancelled ? "已取消" : `运行失败：${error?.message || error}`);
            if (!cancelled) playSoundFail({ fileName: readFailSoundFile(sharedSettings.failSoundFile) });
        } finally {
            delete cancelRefs.current[runId];
            delete truncateRefs.current[runId];
            delete batchJobsRefs.current[runId];
            delete runReleaseRefs.current[runId];
            releaseSubmitLock();
        }
    }, [activeModelKey, activeProtocolByProvider, clearCapture, concurrency, config, confirmCaptureSelection, enqueueAutoPlace, geminiBatchMode, modelByProvider, models, multiImageMode, multiUploads, normalizedThirdProviders, pendingUpload, prompt, provider, pushStatus, setActiveEndpointByProvider, setActiveProtocolByProvider, setBalanceByProvider, setMultiUploads, setPendingUpload, setPromptHistory, sharedSettings.failSoundFile, sharedSettings.successSoundFile, sharedSettings.uploadImageFormat, sharedSettings.uploadLongEdgeMax, showProbeResult, size, thirdBaseUrl, thirdInterface.protocol, thirdProviderId, timeoutSec, updateRun]);

    const saveThirdProvider = useCallback((name = "") => {
        const baseUrl = thirdProviderEditableUrl(thirdBaseUrl);
        if (!baseUrl) return pushStatus("请先填写第三方地址", 2500);
        if (baseUrl !== thirdBaseUrl) setThirdBaseUrl(baseUrl);
        const currentId = String(thirdProviderId || "").trim();
        const previousModelKey = bananaProviderScopeKey(THIRD, currentId, baseUrl);
        const persistProviderCache = (id) => {
            const nextModelKey = bananaProviderScopeKey(THIRD, id, baseUrl);
            setModels((current) => migrateBananaProviderScopeEntry(current, previousModelKey, nextModelKey));
            setModelByProvider((current) => migrateBananaProviderScopeEntry(current, previousModelKey, nextModelKey));
            setModelPrices((current) => migrateBananaProviderScopeEntry(current, previousModelKey, nextModelKey));
            setModelStars((current) => migrateBananaProviderScopeEntry(current, previousModelKey, nextModelKey));
            setActiveProtocolByProvider((current) => migrateBananaProviderScopeEntry(current, previousModelKey, nextModelKey));
            setBalanceByProvider((current) => migrateBananaProviderScopeEntry(current, previousModelKey, nextModelKey));
            return nextModelKey;
        };
        if (currentId) {
            thirdCredentialRef.current = `${currentId}|${thirdProviderRootUrl(baseUrl)}|${String(thirdApiKey || "").trim()}`;
            setThirdProviders((items) => normalizeThirdProviderList(items).map((item) => (
                item.id === currentId
                    ? { ...item, name: String(name || item.name || "").trim(), baseUrl, apiKey: thirdApiKey }
                    : item
            )));
            const balanceKey = persistProviderCache(currentId);
            setBalanceByProvider((current) => ({ ...(current || {}), [balanceKey]: null }));
            setProvider(THIRD);
            pushStatus("已更新第三方配置", 2200);
            return true;
        }
        const id = `third_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const nextItem = { id, name: String(name || "").trim(), baseUrl, apiKey: thirdApiKey };
        thirdCredentialRef.current = `${id}|${thirdProviderRootUrl(baseUrl)}|${String(thirdApiKey || "").trim()}`;
        setThirdProviders((items) => {
            const list = normalizeThirdProviderList(items);
            return [...list, nextItem];
        });
        persistProviderCache(id);
        setThirdProviderId(id);
        setProvider(THIRD);
        pushStatus("已保存第三方配置", 2200);
        return true;
    }, [pushStatus, setActiveProtocolByProvider, setBalanceByProvider, setModelByProvider, setModelPrices, setModels, setModelStars, setProvider, setThirdBaseUrl, setThirdProviderId, setThirdProviders, thirdApiKey, thirdBaseUrl, thirdProviderId]);

    const refreshSelectedThirdProviderModels = useCallback(async (item) => {
        const seq = ++thirdRefreshSeqRef.current;
        const baseUrl = String(item?.baseUrl || "").trim();
        const apiKey = Object.prototype.hasOwnProperty.call(item || {}, "apiKey")
            ? String(item?.apiKey || "").trim()
            : String(thirdApiKey || "").trim();
        const modelKey = bananaProviderScopeKey(THIRD, item.id, baseUrl);
        if (!baseUrl || !apiKey) {
            setBalanceByProvider((current) => ({ ...(current || {}), [modelKey]: null }));
            return;
        }
        const thirdConfig = { provider: THIRD, baseUrl, apiKey };
        let balanceStarted = false;
        try {
            const currentSelectedModel = modelByProvider[modelKey] || "";
            let probe;
            try {
                probe = await probeBananaProvider(thirdConfig, { model: currentSelectedModel });
            } catch (probeErr) {
                if (currentSelectedModel) {
                    probe = await probeBananaProvider(thirdConfig, {});
                } else {
                    throw probeErr;
                }
            }
            if (thirdRefreshSeqRef.current !== seq) return;
            const checkedConfig = { ...thirdConfig, baseUrl: probe.baseUrl, protocol: probe.protocol, endpointUrl: probe.endpointUrl, verifiedModels: probe.models };
            const protocol = probe.protocol || resolveBananaThirdInterface(baseUrl).protocol || BANANA_THIRD_PROTOCOL_OPENAI;
            balanceStarted = true;
            fetchBananaBalance(checkedConfig)
                .then((value) => {
                    if (thirdRefreshSeqRef.current !== seq) return;
                    setBalanceByProvider((current) => ({ ...(current || {}), [modelKey]: value }));
                })
                .catch((error) => {
                    if (thirdRefreshSeqRef.current !== seq) return;
                    setBalanceByProvider((current) => ({ ...(current || {}), [modelKey]: bananaBalanceFailureRecord(error) }));
                });
            const [fetchedList, thirdPrices] = await Promise.all([
                fetchBananaModels(checkedConfig),
                fetchBananaPricing(checkedConfig).catch(() => ({})),
            ]);
            if (thirdRefreshSeqRef.current !== seq) return;
            const list = bananaThirdUsableModels(fetchedList, protocol);
            if (thirdPrices && Object.keys(thirdPrices).length) {
                setModelPrices((current) => ({ ...current, [modelKey]: thirdPrices }));
            }
            setActiveEndpointByProvider((current) => ({ ...current, [THIRD]: probe.label || probe.baseUrl }));
            setActiveProtocolByProvider((current) => ({ ...current, [THIRD]: probe.protocol || "", [modelKey]: probe.protocol || "" }));
            setModels((current) => ({ ...current, [modelKey]: list }));
            setModelByProvider((current) => {
                const currentModel = bananaModelBaseId(current?.[modelKey] || "");
                const displayModels = bananaDisplayModelOptions(list);
                return { ...current, [modelKey]: currentModel && displayModels.includes(currentModel) ? currentModel : displayModels[0] || "" };
            });
        } catch (error) {
            if (thirdRefreshSeqRef.current !== seq) return;
            if (!balanceStarted) setBalanceByProvider((current) => ({ ...(current || {}), [modelKey]: bananaBalanceFailureRecord(error) }));
            pushStatus(`第三方模型刷新失败：${error?.message || error}`, 4500);
        }
    }, [modelByProvider, pushStatus, setActiveEndpointByProvider, setActiveProtocolByProvider, setBalanceByProvider, setModelByProvider, setModelPrices, setModels, thirdApiKey]);

    const selectThirdProvider = useCallback((id) => {
        if (id === THIRD_PROVIDER_CLEAR_OPTION) {
            pendingThirdRefreshScopeRef.current = "";
            thirdRefreshSeqRef.current += 1;
            setThirdProviderId("");
            setThirdBaseUrl("");
            setThirdApiKey("");
            setActiveEndpointByProvider((current) => ({ ...(current || {}), [THIRD]: "" }));
            setProvider(THIRD);
            setPage("settings");
            pushStatus("已清空第三方填写", 1800);
            return;
        }
        const item = normalizedThirdProviders.find((entry) => entry.id === id);
        if (!item) return;
        const normalizedBaseUrl = thirdProviderEditableUrl(item.baseUrl);
        const modelKey = bananaProviderScopeKey(THIRD, item.id, normalizedBaseUrl);
        const detectedProtocol = resolveBananaThirdInterface(normalizedBaseUrl).protocol || "";
        const nextApiKey = String(item.apiKey || "").trim();
        thirdCredentialRef.current = `${item.id}|${thirdProviderRootUrl(normalizedBaseUrl)}|${nextApiKey}`;
        pendingThirdRefreshScopeRef.current = (provider !== THIRD || activeModelKey !== modelKey) ? modelKey : "";
        setThirdProviderId(item.id);
        setThirdBaseUrl(normalizedBaseUrl);
        setThirdApiKey(nextApiKey);
        setActiveEndpointByProvider((current) => ({ ...(current || {}), [THIRD]: thirdProviderExternalUrl(normalizedBaseUrl) || "" }));
        setActiveProtocolByProvider((current) => {
            const effectiveProtocol = detectedProtocol || current?.[modelKey] || "";
            return { ...(current || {}), [THIRD]: effectiveProtocol, [modelKey]: effectiveProtocol };
        });
        setModelByProvider((current) => {
            if (current?.[modelKey]) return current;
            const storedModels = bananaThirdStoredModels(models?.[modelKey], modelKey);
            const options = bananaDisplayModelOptions(bananaThirdUsableModels(storedModels.length ? storedModels : [], detectedProtocol || BANANA_THIRD_PROTOCOL_OPENAI));
            return { ...current, [modelKey]: options[0] || "" };
        });
        setProvider(THIRD);
        refreshSelectedThirdProviderModels({ ...item, baseUrl: normalizedBaseUrl, apiKey: nextApiKey });
    }, [activeModelKey, models, normalizedThirdProviders, provider, pushStatus, refreshSelectedThirdProviderModels, setActiveEndpointByProvider, setActiveProtocolByProvider, setModelByProvider, setProvider, setThirdApiKey, setThirdBaseUrl, setThirdProviderId]);

    const deleteThirdProvider = useCallback((id) => {
        pendingThirdRefreshScopeRef.current = "";
        thirdRefreshSeqRef.current += 1;
        const item = normalizedThirdProviders.find((entry) => entry.id === id);
        const balanceKey = bananaProviderScopeKey(THIRD, id, item?.baseUrl || "");
        addDismissedDefaultThirdProviderId(id);
        setThirdProviders((items) => normalizeThirdProviderList(items).filter((entry) => entry.id !== id));
        const omitKey = (current) => {
            if (!current || !Object.prototype.hasOwnProperty.call(current, balanceKey)) return current;
            const next = { ...current };
            delete next[balanceKey];
            return next;
        };
        setBalanceByProvider(omitKey);
        setModels(omitKey);
        setModelByProvider(omitKey);
        setModelPrices(omitKey);
        setActiveProtocolByProvider(omitKey);
        if (thirdProviderId === id) {
            setThirdProviderId("");
            setThirdBaseUrl("");
            setThirdApiKey("");
            setActiveEndpointByProvider((current) => ({ ...(current || {}), [THIRD]: "" }));
        }
    }, [normalizedThirdProviders, setActiveEndpointByProvider, setActiveProtocolByProvider, setBalanceByProvider, setModelByProvider, setModelPrices, setModels, setThirdApiKey, setThirdBaseUrl, setThirdProviderId, setThirdProviders, thirdProviderId]);

    const toggleModelStar = useCallback((modelKey, model) => {
        const key = String(modelKey || "").trim();
        if (!key) return;
        setModelStars((current) => ({ ...(current || {}), [key]: toggleModelStarList(current?.[key], model) }));
    }, [setModelStars]);

    const toggleLlmModelStar = useCallback((modelKey, model) => {
        const key = String(modelKey || "").trim();
        if (!key) return;
        setLlmModelStars((current) => ({ ...(current || {}), [key]: toggleModelStarList(current?.[key], model) }));
    }, [setLlmModelStars]);

    const getThirdProviderLabel = useCallback((id) => id === THIRD_PROVIDER_CLEAR_OPTION ? "+" : thirdProviderLabelById[id] || "第三方配置", [thirdProviderLabelById]);
    const getThirdProviderContent = useCallback((id) => {
        if (id !== THIRD_PROVIDER_CLEAR_OPTION) return <span className="banana-third-provider-name">{getThirdProviderLabel(id)}</span>;
        return (
            <span className="banana-third-provider-add">
                <span className="banana-third-provider-add-icon">+</span>
                <span className="banana-third-provider-add-text">添加供应商</span>
            </span>
        );
    }, [getThirdProviderLabel]);
    const canDeleteThirdProvider = useCallback((id) => normalizedThirdProviders.some((item) => item.id === id), [normalizedThirdProviders]);

    const dismiss = useCallback((id) => {
        if (cancelRefs.current[id] && typeof cancelRefs.current[id] === "object") {
            cancelRefs.current[id].cancelled = true;
        }
        runReleaseRefs.current[id]?.();
        delete runReleaseRefs.current[id];
        truncateRefs.current[id]?.cancel?.();
        const tracker = batchJobsRefs.current[id];
        if (tracker?.jobNames?.length) {
            tracker.jobNames.forEach((jobName) => cancelGoogleGeminiBatchJob(tracker.config, jobName).catch(() => {}));
        }
        delete batchJobsRefs.current[id];
        setRuns((items) => items.filter((item) => item.id !== id));
    }, []);
    const truncate = useCallback((id) => {
        const gate = truncateRefs.current[id];
        if (!gate?.truncate()) return;
        updateRun(id, { canTruncate: false, stageText: `提前截断，准备回传 ${gate.readyImageCount} 张图片` });
        setStatusText(`提前截断，准备回传 ${gate.readyImageCount} 张图片`);
    }, [updateRun]);
    const retryingPlaceIdsRef = useRef(new Set());
    const retryPlace = useCallback(async (id) => {
        if (retryingPlaceIdsRef.current.has(id)) return;
        const run = runs.find((item) => item.id === id);
        if (!run || run.status === "running" || run.placeStatus !== "pending" || !run?.placeSavedFileNames?.length || !run.placeToken) return;
        retryingPlaceIdsRef.current.add(id);
        try {
            await enqueueAutoPlace(run.placeSavedFileNames, run.placeGroupName || "Banana 生成", run.placeBounds, run.placeToken, run.placeDocId, { group: run.placeGroupEnabled !== false });
            updateRun(id, { placeStatus: "placed", placeError: null });
            pushStatus("贴回成功", 2500);
        } catch (error) {
            updateRun(id, { placeError: error?.reason || error?.message || String(error) });
            pushStatus(`贴回失败：${error?.reason || error?.message || error}`, 5000);
        } finally {
            retryingPlaceIdsRef.current.delete(id);
        }
    }, [enqueueAutoPlace, pushStatus, runs, updateRun]);
    useEffect(() => onRegisterTaskActions?.({ dismiss, retryPlace, truncate }), [dismiss, onRegisterTaskActions, retryPlace, truncate]);

    const queueRuns = sharedTaskRuns || runs;
    const dismissQueue = useCallback((platform, id) => onDismissSharedRun ? onDismissSharedRun(platform, id) : dismiss(id), [dismiss, onDismissSharedRun]);
    const retryQueue = useCallback((platform, id) => onRetrySharedPlace ? onRetrySharedPlace(platform, id) : retryPlace(id), [onRetrySharedPlace, retryPlace]);
    const truncateQueue = useCallback((platform, id) => onTruncateSharedRun ? onTruncateSharedRun(platform, id) : truncate(id), [onTruncateSharedRun, truncate]);
    const setModel = useCallback((value) => {
        const modelKey = provider === THIRD ? activeModelKey : provider;
        const nextValue = bananaModelBaseId(value);
        setModelByProvider((current) => ({ ...current, [modelKey]: nextValue, ...(provider === THIRD ? {} : { [provider]: nextValue }) }));
    }, [activeModelKey, provider, setModelByProvider]);
    const normalizedRecipes = useMemo(() => normalizeBananaRecipes(recipes), [recipes]);
    const saveRecipe = useCallback((draft) => {
        const name = String(draft?.name || "").trim();
        const promptText = String(draft?.prompt ?? prompt ?? "").trim();
        if (!name && !promptText) {
            pushStatus("请填写配方名称或提示词", 2400);
            return false;
        }
        setRecipes((current) => upsertBananaRecipe(current, {
            ...draft,
            name: name || promptText.slice(0, 14),
            prompt: promptText,
        }));
        pushStatus(`已保存快捷配方：${name || promptText.slice(0, 14)}`, 2400);
        return true;
    }, [prompt, pushStatus, setRecipes]);
    const deleteRecipe = useCallback((id) => {
        setRecipes((current) => removeBananaRecipe(current, id));
        pushStatus("已删除快捷配方", 2000);
    }, [pushStatus, setRecipes]);
    const applyRecipe = useCallback((item) => {
        if (!item) return;
        if (item.kind === "preset") {
            setPrompt(String(item.prompt || ""));
            pushStatus(`已填入预设：${item.name}`, 2000);
            return;
        }
        let targetProvider = item.provider;
        let targetModelKey = "";
        let missingThirdProvider = false;
        if (targetProvider === THIRD && item.thirdProviderId) {
            const matchedThird = normalizedThirdProviders.find((entry) => entry.id === item.thirdProviderId);
            if (matchedThird) {
                selectThirdProvider(matchedThird.id);
                targetModelKey = bananaProviderScopeKey(THIRD, matchedThird.id, matchedThird.baseUrl);
            } else {
                missingThirdProvider = true;
            }
        } else if (targetProvider === AJI || targetProvider === GRS) {
            setProvider(targetProvider);
            targetModelKey = targetProvider;
        }
        if (item.model && !missingThirdProvider) {
            const cleanModel = bananaModelBaseId(item.model);
            const scopeKey = targetModelKey || (provider === THIRD ? activeModelKey : provider);
            setModelByProvider((current) => ({
                ...current,
                [scopeKey]: cleanModel,
                ...(targetProvider === AJI || targetProvider === GRS ? { [targetProvider]: cleanModel } : {}),
            }));
        }
        if (item.size) setSize(item.size);
        if (item.concurrency) setConcurrency(Math.max(1, Math.min(8, Number(item.concurrency) || 1)));
        if (typeof item.geminiBatchMode === "boolean") setGeminiBatchMode(item.geminiBatchMode);
        if (typeof item.prompt === "string" && item.prompt.trim()) setPrompt(item.prompt);
        pushStatus(
            missingThirdProvider
                ? `该配方关联的第三方配置已删除，仅套用提示词与通用参数：${item.name}`
                : `已套用配方：${item.name}`,
            missingThirdProvider ? 3600 : 2200
        );
    }, [activeModelKey, normalizedThirdProviders, provider, pushStatus, selectThirdProvider, setConcurrency, setGeminiBatchMode, setModelByProvider, setProvider, setSize]);
    const balanceDisplay = formatBananaBalance(provider, balanceByProvider[activeModelKey]);
    const endpointBaseLabel = providerEndpointLabel(provider, { label: activeEndpointByProvider[provider] });
    const activeThirdProtocol = currentThirdProtocol;
    const geminiBatchActive = !!geminiBatchMode && isGoogleGeminiBatchEligible(config, currentThirdModel);
    const endpointLabel = provider === THIRD
        ? `${endpointBaseLabel} · ${bananaThirdProtocolLabel(activeThirdProtocol)}${geminiBatchActive ? " · Batch异步" : ""}`
        : endpointBaseLabel;
    const thirdRecognizedAddress = activeThirdProtocol === BANANA_THIRD_PROTOCOL_GEMINI
        ? thirdInterface.geminiModelsUrl
        : activeThirdProtocol === BANANA_THIRD_PROTOCOL_ARK
          ? thirdInterface.arkImageUrl
          : thirdInterface.displayAddress || thirdProviderEditableUrl(thirdBaseUrl);
    const state = { provider, activeModelKey, ajiApiKey, grsApiKey, thirdBaseUrl, thirdApiKey, thirdProviderId, thirdProviderLabel, thirdProviderOptions, thirdInterfaceAddress: thirdRecognizedAddress, thirdDisplayAddress: thirdRecognizedAddress, models, modelPrices, modelStars, modelByProvider, size, concurrency, timeoutSec, geminiBatchMode, recipes: normalizedRecipes, prompt, promptImages, promptPresets: normalizedPromptPresets, promptPresetStars, promptHistory, llmProviderScope: llmConfig.scope, llmProviderLabel: llmConfig.label, llmProviderOptions, llmModels, llmModel, llmModelStars, llmModelsLoading, llmModelStatus, llmTesting, llmTestResult: effectiveLlmTestResult, llmProbeResult, llmReady, promptGuides, promptGuideReplacing, promptOptimization, pendingUpload, multiImageMode, multiUploads, capturing, submitting, refreshing, statusText, progress: [...runs].reverse().find((run) => run.status === "running")?.progress || 0, queueRuns, balance: balanceDisplay, endpointLabel, activeThirdProtocol, probeResult };
    const actions = { setProvider, setAjiApiKey, setGrsApiKey, setThirdBaseUrl, setThirdApiKey, selectThirdProvider, saveThirdProvider, deleteThirdProvider, getThirdProviderLabel, getThirdProviderContent, canDeleteThirdProvider, toggleModelStar, toggleLlmModelStar, togglePromptPresetStar, setModel, setSize, setConcurrency, setTimeoutSec, setGeminiBatchMode, saveRecipe, applyRecipe, deleteRecipe, setPrompt, pastePromptImage, clearPromptImage, setMultiImageMode, savePromptPreset, deletePromptPreset, deletePromptHistory, clearPromptHistory, setLlmProviderScope: selectLlmProvider, getLlmProviderLabel, setLlmModel: selectLlmModel, refreshLlmModels, testLlm: testLlmAction, replacePromptGuide: replacePromptGuideAction, openPromptGuideFolder: openPromptGuideFolderAction, getPromptOptimizationGuides, optimizePromptWithGuide, cancelPromptOptimization, refresh, capture, clearCapture, run, dismiss: dismissQueue, retryPlace: retryQueue, truncate: truncateQueue, pushStatus };
    return <>
        {warningDialog}
        <BananaTopBar balance={state.balance} loading={refreshing} onRefresh={refresh} isSettingsOpen={!isHome} onToggleView={() => setPage((current) => current === "home" ? "settings" : "home")} />
        <div className="banana-home-panel" style={{ display: isHome ? "flex" : "none", flex: "0 0 auto", minHeight: 0, flexDirection: "column" }}><BananaHome state={state} actions={actions} active={isHome && activeProduct === "banana"} /></div>
        <div style={{ display: isHome ? "none" : "block", flex: 1, minHeight: 0 }}>
            <div className="forge-settings-wrap">
                <ComfySettings
                    props={sharedSettings}
                    workbenchId={RESULT_WORKBENCH_BANANA}
                    productLabel="Banana"
                    extraTabs={[
                        { id: "account", label: "账户Key", icon: <IconSettingKey />, content: <BananaAccountSettings state={state} actions={actions} /> },
                        { id: "llm", label: "LLM润色", icon: <IconSettingSpark />, content: <BananaLlmSettings state={state} actions={actions} /> },
                    ]}
                />
            </div>
        </div>
    </>;
}
