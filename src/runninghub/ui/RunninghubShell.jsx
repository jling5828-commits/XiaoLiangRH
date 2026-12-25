import React, { useState, useEffect, useCallback, useRef, useLayoutEffect, useMemo } from "react";
import ReactDOM from "react-dom";
import { createPortal } from "react-dom";
import { usePersistedState } from "../../hooks/usePersistedState.js";
import { useStatus } from "../../utils/StatusContext.jsx";
import { readCompatLocalStorage } from "../../utils/storageKeyCompat.js";
import { ComfyShell } from "../../comfy/ComfyShell.jsx";
import { ForgeShell } from "../../forge/ForgeShell.jsx";
import { BananaShell } from "../../banana/BananaShell.jsx";

function hexToRgb(hex) {
    const h = hex.replace("#", "");
    return [parseInt(h.substring(0, 2), 16), parseInt(h.substring(2, 4), 16), parseInt(h.substring(4, 6), 16)].join(", ");
}

import {
    appendMissingRhBuiltinApps,
    computeAddOrUpdate,
    computeRemove,
    isDeprecatedRhAppId,
    mergeMissingRhBuiltinApps,
    refreshRhSavedAppNamesFromApi,
    removeDeprecatedRhSavedApps,
    savedAppsNeedsNameSyncFromApi,
    syncRhBuiltinAppsToLocalStorage,
    RH_SAVED_APPS_KEY,
} from "../rhAppStorage.js";
import { RH_APP_PRESETS_STORAGE_KEY } from "../rhPresetStorage.js";
import { formatRhError } from "../rhErrorCodes.js";
import {
    RESULT_WORKBENCH_RUNNINGHUB,
    migrateRunningHubResultFolderToImageCacheDefault,
} from "../../utils/resultFolderTokens.js";

syncRhBuiltinAppsToLocalStorage();
import { SortableContainer, SortableElement, SortableHandle, arrayMove } from "react-sortable-hoc";

function rhShellErrorMessage(error) {
    const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
    return formatRhError({
        status: error?.status,
        code: error?.code,
        message,
        rawBody: error?.rawBody,
    });
}
import "../../components/TopBar.css";
import "../../components/WorkPanel/WorkPanel.css";
import "../../components/Settings.css";
import "../../components/shared/arch3Layout.css";
import "./RunninghubShell.css";
import { RhWorkPanel } from "./RhWorkPanel.jsx";
import { RhAppearanceSettings } from "./RhAppearanceSettings.jsx";
import { SettingsCard } from "../../components/settings/SettingsCard.jsx";
import {
    Arch3SettingsTabs,
    IconSettingKey,
    IconSettingPalette,
    IconSettingSliders,
} from "../../components/settings/Arch3SettingsTabs.jsx";
import {
    SharedInteractionSettingsContent,
    SharedPersonalizationSettingsContent,
} from "../../components/settings/SharedInteractionSettingsCard.jsx";
import { ProductModeButton } from "../../components/ProductModeButton.jsx";
import { rhFetchAccountStatus } from "../taskApi.js";
import { webappIdToCanonicalString } from "../appDemo.js";
import { fetchRhResourceInputs } from "../rhResourceDefinition.js";
import {
    RH_DEFAULT_BASE_URL,
    RH_INTERNATIONAL_BASE_URL,
    rhBaseUrlFromInput,
    rhBaseUrlFromSavedApp,
    rhSiteFromBaseUrl,
    rhSiteLabelFromBaseUrl,
} from "../rhBaseUrl.js";
import { formatRhAppDisplayLabel, requestCloseRhAppDropdowns, useDropdownPosition, RH_APP_MENU_MAX_HEIGHT_PX, RH_CLOSE_APP_DROPDOWNS_EVENT, RH_DROPDOWN_OUTSIDE_EVENTS } from "./runninghubDropdownUtils.js";
import { useRhApiKey } from "../hooks/useRhApiKey.js";
import { RhApiKeySettingsBlock } from "./RhApiKeySettingsBlock.jsx";
import { IconRhGlyph } from "../../components/ProductSwitcherMenu.jsx";
import { isInWebView, shell as bridgeShell } from "../../bridge/uxpBridge.js";
import { safeOpenExternal } from "../../utils/safeOpenExternal.js";
import { DEFAULT_FAIL_SOUND, DEFAULT_SUCCESS_SOUND, listSoundFiles, openSoundFolder } from "../../utils/playSound.js";
import {
    RH_PS_CAPTURE_UPLOAD_FORMAT,
    RH_UPLOAD_DEFAULT_LONG_EDGE,
} from "./xlrhRhWorkPanelLogic.js";

const uxpShell = require("uxp").shell;
const { RH_RESOURCE_WORKFLOW, normalizeRhResourceType, rhResourceTypeFromInput } = require("../rhResourceType.js");

const ACCOUNT_CACHE_MS = 60 * 1000;
const RH_DEFAULT_OPACITY = 0.9;
const RH_DEFAULT_BLUR = 5;
const RH_GLASS_DEFAULT_MIGRATION_KEY = "xlrh_glass_default_90_5_v1";
const DEFAULT_RH_SETTINGS_CARD_ORDER = ["config", "interaction", "personalization"];
const RH_SETTINGS_CARD_IDS = ["config", "interaction", "personalization"];

const TOPBAR_HEIGHT_RH = 46;

function formatRhTopBarDateTime(ts) {
    if (!ts) return "—";
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
}

const IconTrash = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        <line x1="10" y1="11" x2="10" y2="17" />
        <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
);

const IconArrowLeft = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 12H5" />
        <polyline points="12 19 5 12 12 5" />
    </svg>
);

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

const IconHelp = () => (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="M9.1 9a3 3 0 1 1 4.9 2.3c-.9.7-1.5 1.2-1.5 2.2" />
        <path d="M12 17h.01" />
    </svg>
);

function runningHubApiKeyUrl(baseUrl) {
    const root = baseUrl === RH_INTERNATIONAL_BASE_URL ? RH_INTERNATIONAL_BASE_URL : "https://www.runninghub.cn";
    return `${root}/enterprise-api/sharedApi`;
}

function RhTopBar({
    isSettingsOpen,
    onToggleView,
    onRefresh,
    onRefreshApps,
    onRefreshDefinition,
    duckDecodeEnabled,
    onToggleDuckDecode,
    accountStatus,
    currentKey,
    baseUrl,
    isActiveProduct,
    onPopupOpenFetchAccount,
}) {
    const { pushStatus } = useStatus();
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [refreshKey, setRefreshKey] = useState(0);
    const [showHelpPopup, setShowHelpPopup] = useState(false);
    const [showBalancePopover, setShowBalancePopover] = useState(false);
    const balanceInfoRef = useRef(null);
    const [balancePopoverPos, setBalancePopoverPos] = useState({ left: 16, top: 64 });
    const apiKeyUrl = runningHubApiKeyUrl(baseUrl);

    useEffect(() => {
        if (!showBalancePopover) return undefined;
        const close = (e) => {
            if (balanceInfoRef.current?.contains(e.target)) return;
            setShowBalancePopover(false);
        };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, [showBalancePopover]);

    const handleRefresh = useCallback(async () => {
        if (!currentKey && typeof onRefreshApps !== "function" && typeof onRefreshDefinition !== "function") {
            pushStatus("请先配置 API Key", 3000);
            return;
        }
        setIsRefreshing(true);
        setRefreshKey((k) => k + 1);
        try {
            if (currentKey) await Promise.resolve(onRefresh?.());
            if (typeof onRefreshApps === "function") {
                await onRefreshApps();
            }
        } catch (error) {
            console.warn("[RhTopBar] handleRefresh failed:", error);
        } finally {
            try {
                if (typeof onRefreshDefinition === "function") {
                    await onRefreshDefinition();
                }
            } catch (error) {
                console.warn("[RhTopBar] onRefreshDefinition failed:", error);
            } finally {
                setIsRefreshing(false);
            }
        }
    }, [currentKey, onRefresh, onRefreshApps, onRefreshDefinition, pushStatus]);

    const handleSettingsClick = () => {
        onToggleView();
        if (!isSettingsOpen && onPopupOpenFetchAccount) {
            onPopupOpenFetchAccount();
        }
    };

    const handleOpenApiKeyUrl = useCallback(async (event) => {
        event.preventDefault();
        if (isInWebView() || typeof uxpShell.openExternal === "function") {
            await safeOpenExternal(apiKeyUrl, { pushStatus });
            return;
        }
        try {
            const res = await uxpShell.openPath(apiKeyUrl);
            if (typeof res === "string" && res.trim()) throw new Error(res.trim());
        } catch (err) {
            const msg = err && typeof err === "object" && "message" in err ? String(err.message) : String(err);
            pushStatus(`打开链接失败：${msg || apiKeyUrl}`, 5000);
        }
    }, [apiKeyUrl, pushStatus]);

    const balancePoint = accountStatus?.remainPoint || "-";
    const balanceMoney = accountStatus?.remainMoney || "-";
    const balanceCoins = accountStatus?.remainCoins || "-";
    const hasPoint = balancePoint !== "-";
    const hasMoney = balanceMoney !== "-";
    const hasCoins = balanceCoins !== "-";
    const parseMetricNum = (val) => {
        const n = Number.parseFloat(String(val || "").replace(/[,\s]/g, ""));
        return Number.isFinite(n) ? n : 0;
    };
    const formatCompactPoint = (val) => {
        if (!val || val === "-") return "-";
        const n = parseMetricNum(val);
        if (!Number.isFinite(n)) return val;
        return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
    };
    const displayPoint = hasPoint ? formatCompactPoint(balancePoint) : "0";
    const displayMoney = hasMoney ? balanceMoney : "0";
    const displayCoins = hasCoins ? balanceCoins : "0";
    const showBalance = Boolean(accountStatus) && (!accountStatus.loading || hasPoint || hasMoney || hasCoins || !!accountStatus.error);
    const balanceTooltip = [
        `余额 ${displayMoney}${hasMoney && accountStatus?.currency ? ` ${accountStatus.currency}` : ""}`,
        `积分 ${hasPoint ? balancePoint : "0"}`,
        `RH币 ${displayCoins}`,
        accountStatus?.apiType ? `通道 ${accountStatus.apiType}` : "",
        "点击查看明细",
    ].filter(Boolean).join(" · ");
    const toggleBalancePopover = () => {
        if (!showBalance) return;
        const rect = balanceInfoRef.current?.getBoundingClientRect?.();
        if (rect) {
            setBalancePopoverPos({
                left: Math.max(8, Math.min(rect.left, window.innerWidth - 196)),
                top: rect.bottom + 6,
            });
        }
        setShowBalancePopover((v) => !v);
    };

    return (
        <>
        <div className="rh-balance-bar">
            <div className="rh-balance-content">
                <img src="icons/eye.png" className="rh-balance-icon" alt="" />
                <div
                    ref={balanceInfoRef}
                    className={`rh-balance-info ${showBalance ? "is-clickable" : ""}`}
                    title={balanceTooltip}
                    onClick={toggleBalancePopover}
                >
                    {accountStatus?.loading && !showBalance ? (
                        <span className="rh-balance-loading">加载中...</span>
                    ) : showBalance ? (
                        <>
                            <span className="rh-balance-item">
                                余额 <span className="rh-balance-value">{hasMoney || hasPoint || hasCoins ? displayMoney : "-"}</span>
                            </span>
                            <span className="rh-balance-item rh-balance-item-pair">
                                <span className="rh-balance-pair-cell">积分 <span className="rh-balance-value">{hasMoney || hasPoint || hasCoins ? displayPoint : "-"}</span></span>
                                <span className="rh-balance-pair-cell">RH币 <span className="rh-balance-value">{hasMoney || hasPoint || hasCoins ? displayCoins : "-"}</span></span>
                            </span>
                        </>
                    ) : (
                        <span className="rh-balance-empty">点击刷新</span>
                    )}
                </div>
            </div>
            {showBalancePopover && typeof document !== "undefined" && document.body && ReactDOM.createPortal(
                <div
                    className="rh-balance-popover"
                    style={{ left: `${balancePopoverPos.left}px`, top: `${balancePopoverPos.top}px` }}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <div className="rh-balance-popover-row">
                        <span className="rh-balance-popover-label">积分</span>
                        <span className="rh-balance-popover-val">{balancePoint}</span>
                    </div>
                    <div className="rh-balance-popover-row">
                        <span className="rh-balance-popover-label">余额</span>
                        <span className="rh-balance-popover-val">{balanceMoney}{hasMoney && accountStatus?.currency ? ` ${accountStatus.currency}` : ""}</span>
                    </div>
                    <div className="rh-balance-popover-row">
                        <span className="rh-balance-popover-label">RH币</span>
                        <span className="rh-balance-popover-val">{balanceCoins}</span>
                    </div>
                    {accountStatus?.apiType && (
                        <div className="rh-balance-popover-row">
                            <span className="rh-balance-popover-label">通道</span>
                            <span className="rh-balance-popover-val">{accountStatus.apiType}</span>
                        </div>
                    )}
                </div>,
                document.body
            )}
            <div className="rh-balance-bar-right">
                <button
                    type="button"
                    className={`icon-btn rh-duck-toggle ${duckDecodeEnabled ? "is-on" : ""}`}
                    onClick={onToggleDuckDecode}
                    title={duckDecodeEnabled ? "关闭小黄鸭解码" : "开启小黄鸭解码"}
                    aria-pressed={!!duckDecodeEnabled}
                >
                    <img src="icons/duck_toggle.png" alt="" className="rh-duck-toggle-img" />
                </button>
                <div className="icon-btn" onClick={handleRefresh} title="刷新余额、AI应用和参数设置" key={`refresh-btn-${refreshKey}`}> 
                    <IconRefresh className={isRefreshing ? "rh-spinning" : ""} key={refreshKey} />
                </div>
                <div className="icon-btn rh-help-btn" onClick={() => setShowHelpPopup(true)} title="使用说明">
                    <IconHelp />
                </div>
                <div className="icon-btn" onClick={handleSettingsClick} title={isSettingsOpen ? "返回主页" : "打开设置"}>
                    {isSettingsOpen ? <IconArrowLeft /> : <IconSettings />}
                </div>
            </div>
        </div>
            {showHelpPopup && (
                <div className="xl-popup-overlay" onClick={() => setShowHelpPopup(false)}>
                    <div className="xl-popup-dialog rh-help-dialog" role="dialog" aria-modal="true" aria-label="使用说明" onClick={(e) => e.stopPropagation()}>
                        <div className="xl-popup-icon rh-help-icon">?</div>
                        <div className="xl-popup-title">使用说明</div>
                        <div className="xl-popup-body rh-help-body">
                            <p className="rh-help-intro">插件可在 Photoshop 内快捷调用 RunningHub AI 应用。</p>
                            <ol className="rh-help-list">
                                <li>
                                    <span>在设置点击跳转按钮并填写 RunningHub API Key。</span>
                                    <button type="button" className="rh-help-link" onClick={handleOpenApiKeyUrl}>{apiKeyUrl}</button>
                                </li>
                                <li>选择或添加需要调用的 AI 应用。</li>
                                <li>点击捕获图像，调整参数设置，等待 2~3 分钟回图。</li>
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

function RhAppSelect({ options, value, onChange, placeholder, disabled = false, onDeleteApp, savedApps, onReorderApps }) {
    const validSavedApps = Array.isArray(savedApps) ? savedApps : [];
    const [isOpen, setIsOpen] = useState(false);
    const [isClosing, setIsClosing] = useState(false);
    const [isSorting, setIsSorting] = useState(false);
    const [draggedAppId, setDraggedAppId] = useState(null);
    const [dragOverAppId, setDragOverAppId] = useState(null);
    const containerRef = useRef(null);
    const itemsRef = useRef({});
    const justDraggedRef = useRef(false);
    const dragStartPosRef = useRef(null);
    const clearDraggedTimerRef = useRef(null);
    const isVisible = isOpen || isClosing;
    const dropdownStyle = useDropdownPosition(containerRef, isVisible, false, RH_APP_MENU_MAX_HEIGHT_PX);

    useEffect(() => {
        if (!isVisible) return undefined;
        const h = (e) => {
            if (e.target && containerRef.current?.contains(e.target)) return;
            const dd = document.querySelector(".rh-app-select-dropdown-portal");
            if (e.target && dd?.contains(e.target)) return;
            if (isOpen) setIsClosing(true);
            resetSortState();
        };
        const blur = () => {
            if (isOpen) setIsClosing(true);
            resetSortState();
        };
        const key = (e) => {
            if (e.key !== "Escape") return;
            setIsClosing(true);
            resetSortState();
        };
        RH_DROPDOWN_OUTSIDE_EVENTS.forEach((type) => document.addEventListener(type, h, true));
        document.addEventListener("keydown", key, true);
        window.addEventListener("blur", blur);
        return () => {
            RH_DROPDOWN_OUTSIDE_EVENTS.forEach((type) => document.removeEventListener(type, h, true));
            document.removeEventListener("keydown", key, true);
            window.removeEventListener("blur", blur);
        };
    }, [isOpen, isVisible]);

    useEffect(() => {
        const h = () => {
            setIsClosing(false);
            setIsOpen(false);
            resetSortState();
        };
        window.addEventListener(RH_CLOSE_APP_DROPDOWNS_EVENT, h);
        return () => {
            window.removeEventListener(RH_CLOSE_APP_DROPDOWNS_EVENT, h);
            if (clearDraggedTimerRef.current) {
                clearTimeout(clearDraggedTimerRef.current);
                clearDraggedTimerRef.current = null;
            }
        };
    }, []);

    useEffect(() => {
        if (isClosing) {
            const t = setTimeout(() => {
                setIsClosing(false);
                setIsOpen(false);
            }, 200);
            return () => clearTimeout(t);
        }
    }, [isClosing]);

    useEffect(() => {
        let animationFrameId = null;
        let lastTargetAppId = null;

        const handleMouseMove = (e) => {
            if (!isSorting || !draggedAppId) return;

            const startPos = dragStartPosRef.current;
            if (!startPos || Math.abs(e.clientX - startPos.x) > 3 || Math.abs(e.clientY - startPos.y) > 3) {
                justDraggedRef.current = true;
            }

            if (animationFrameId) {
                cancelAnimationFrame(animationFrameId);
            }

            animationFrameId = requestAnimationFrame(() => {
                let foundTarget = null;
                for (const [appId, element] of Object.entries(itemsRef.current)) {
                    if (!element) continue;
                    const rect = element.getBoundingClientRect();
                    if (
                        e.clientX >= rect.left &&
                        e.clientX <= rect.right &&
                        e.clientY >= rect.top &&
                        e.clientY <= rect.bottom
                    ) {
                        foundTarget = appId;
                        break;
                    }
                }

                if (foundTarget && foundTarget !== draggedAppId && foundTarget !== lastTargetAppId) {
                    justDraggedRef.current = true;
                    handleReorder(draggedAppId, foundTarget);
                    lastTargetAppId = foundTarget;
                }
            });
        };

        const handleMouseUp = () => {
            if (animationFrameId) {
                cancelAnimationFrame(animationFrameId);
            }
            lastTargetAppId = null;
            dragStartPosRef.current = null;
            if (justDraggedRef.current) {
                if (clearDraggedTimerRef.current) clearTimeout(clearDraggedTimerRef.current);
                clearDraggedTimerRef.current = setTimeout(() => {
                    justDraggedRef.current = false;
                    clearDraggedTimerRef.current = null;
                }, 0);
            }
            resetSortState();
        };

        if (isSorting) {
            document.addEventListener("mousemove", handleMouseMove);
            document.addEventListener("mouseup", handleMouseUp);
        }

        return () => {
            if (animationFrameId) {
                cancelAnimationFrame(animationFrameId);
            }
            document.removeEventListener("mousemove", handleMouseMove);
            document.removeEventListener("mouseup", handleMouseUp);
        };
    }, [isSorting, draggedAppId, validSavedApps]);

    const resetSortState = () => {
        setIsSorting(false);
        setDraggedAppId(null);
        setDragOverAppId(null);
    };

    const handleReorder = (draggedId, targetId) => {
        if (typeof onReorderApps === "function" && draggedId && targetId && draggedId !== targetId) {
            const fromIndex = validSavedApps.findIndex(a => a.webappId === draggedId);
            const toIndex = validSavedApps.findIndex(a => a.webappId === targetId);
            if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
                onReorderApps(fromIndex, toIndex);
            }
        }
    };

    const display = options.find((o) => o.id === value)?.label || placeholder || "选择应用";

    const dropdownContent = (
        <div className={`rh-app-select-dropdown ${isVisible ? "open" : ""}`} style={dropdownStyle}>
            <div className="rh-app-select-dropdown-scroll">
                {options.map((opt) => {
                const isAdd = opt.id === "__add_app__";
                if (isAdd) {
                    return (
                        <div
                            key={opt.id}
                            className={`rh-app-select-item rh-app-select-item-add ${value === opt.id ? "selected" : ""}`}
                            onClick={() => {
                                onChange(opt.id);
                                setIsClosing(true);
                            }}
                        >
                            <span className="rh-app-select-add-icon">+</span>
                            <span className="rh-app-select-add-text">添加应用</span>
                        </div>
                    );
                }
                const appIndex = validSavedApps.findIndex((a) => String(a.webappId) === String(opt.id));
                const app = validSavedApps.find((a) => String(a.webappId) === String(opt.id));
                const appName = app?.name || "未命名应用";
                const appId = opt.id;
                const coverUrl = app?.coverUrl;
                const appSite = app ? rhSiteFromBaseUrl(rhBaseUrlFromSavedApp(app)) : "";
                const appSiteLabel = app ? rhSiteLabelFromBaseUrl(rhBaseUrlFromSavedApp(app)) : "";
                
                const handleMouseDown = (e) => {
                    if (e.target.closest(".rh-app-card-delete")) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (clearDraggedTimerRef.current) {
                        clearTimeout(clearDraggedTimerRef.current);
                        clearDraggedTimerRef.current = null;
                    }
                    justDraggedRef.current = false;
                    dragStartPosRef.current = { x: e.clientX, y: e.clientY };
                    setIsSorting(true);
                    setDraggedAppId(opt.id);
                };
                
                return (
                    <div
                        key={opt.id}
                        ref={(el) => { itemsRef.current[opt.id] = el; }}
                        className={`rh-app-select-item rh-app-select-item-card ${value === opt.id ? "selected" : ""} ${isSorting ? "sorting" : ""} ${draggedAppId === opt.id ? "dragging" : ""}`}
                        onClick={() => {
                            if (justDraggedRef.current || isSorting) return;
                            onChange(opt.id);
                            setIsClosing(true);
                        }}
                        onMouseDown={handleMouseDown}
                    >
                        <div className="rh-app-card-thumbnail">
                            {appSiteLabel ? (
                                <span
                                    className={`rh-work-app-site-badge ${appSite === "ai" ? "is-international" : "is-domestic"}`}
                                    title={appSite === "ai" ? "来自 RunningHub 国际站" : "来自 RunningHub 国内站"}
                                >
                                    {appSiteLabel}
                                </span>
                            ) : null}
                             {coverUrl ? (
                                <img 
                                    src={coverUrl} 
                                    alt={appName} 
                                    className="rh-app-card-cover"
                                    loading="lazy"
                                    onError={(e) => {
                                        e.target.style.display = 'none';
                                        const fallback = document.createElement('span');
                                        fallback.className = 'rh-app-card-icon';
                                        fallback.textContent = '🎨';
                                        e.target.parentElement.appendChild(fallback);
                                    }}
                                />
                            ) : (
                                <span className="rh-app-card-icon">🎨</span>
                            )}
                        </div>
                        <div className="rh-app-card-info">
                            <span className="rh-app-card-name">{appName}</span>
                            <span className="rh-app-card-id">{appId}</span>
                        </div>
                        {typeof onDeleteApp === "function" && (
                            <span className="rh-app-card-delete" onClick={(ev) => {
                                ev.preventDefault();
                                ev.stopPropagation();
                                onDeleteApp(String(opt.id));
                                setIsClosing(false);
                                setIsOpen(true);
                            }} title="从列表移除">
                                ×
                            </span>
                        )}
                    </div>
                );
            })}
            </div>
        </div>
    );

    return (<div className="rh-app-select-wrap">
            <div className={`rh-app-select-trigger-wrap ${isVisible ? "open" : ""} ${disabled ? "is-disabled" : ""}`} ref={containerRef}>
                <div className="rh-app-select-trigger" onClick={() => !disabled && (isOpen ? setIsClosing(true) : setIsOpen(true))}>
                    <span className="rh-app-select-value">{display}</span>
                    <span className="rh-app-select-caret" />
                </div>
                {isVisible && typeof document !== "undefined" && document.body && ReactDOM.createPortal(
                    <div className="rh-app-select-dropdown-portal">{dropdownContent}</div>,
                    document.body
                )}
            </div>
        </div>);
}

const SettingsDragHandle = SortableHandle(({ icon }) => (
    <span className="title-icon" aria-label="拖拽调整" title="拖拽调整" onClick={(e) => e.stopPropagation()}>
        {icon}
    </span>
));

const SortableSettingsCard = SortableElement(({ children }) => (
    <div className="sortable-card-item">{children}</div>
));

const SortableSettingsList = SortableContainer(({ children, className }) => (
    <div className={`sortable-card-list ${className || ""}`}>{children}</div>
));

function RhSettingsPlaceholder({
    pushStatus,
    accountStatus,
    onRefreshAccount,
    savedApps,
    setSavedApps,
    apiKeys,
    apiKeyMode,
    apiKeySite,
    setApiKeyForMode,
    setApiKeyMode,
    setApiKeySite,
    getApiKeyForBaseUrl,
    hasAnyApiKey,
    webappId,
    setWebappId,
    orderedIds,
    cardConfig,
    onSortEnd,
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
    rhAutoReturnEnabled,
    setRhAutoReturnEnabled,
    concurrentReturnGroupEnabled,
    setConcurrentReturnGroupEnabled,
    uploadLongEdgeMax,
    setUploadLongEdgeMax,
    uploadImageFormat,
    setUploadImageFormat,
    soundFileOptions,
    successSoundFile,
    setSuccessSoundFile,
    failSoundFile,
    setFailSoundFile,
    soundMuted,
    setSoundMuted,
    onOpenSoundFolder,
    onRefreshSoundFiles,
    textColor,
    setTextColor,
}) {
    const [showAddAppPopup, setShowAddAppPopup] = useState(false);
    const [rhSettingsCardListSorting, setRhSettingsCardListSorting] = useState(false);
    const [newAppInput, setNewAppInput] = useState("");
    const [addingApp, setAddingApp] = useState(false);

    useEffect(() => {
        if (migrateRunningHubResultFolderToImageCacheDefault()) {
            pushStatus("已切换为默认回图缓存 image_cache", 5000);
        }
    }, [pushStatus]);

    const keyValid = !!hasAnyApiKey;
    const validSavedApps = Array.isArray(savedApps) ? savedApps : [];

    const appOptions = [
        { id: "__add_app__", label: "+ 添加 AI 应用 / 工作流" },
        ...validSavedApps.reduce((acc, a) => {
            if (!acc.some(item => item.id === a.webappId)) {
                acc.push({ id: a.webappId, label: formatRhAppDisplayLabel(a.name, a.webappId) });
            }
            return acc;
        }, []),
    ];
    const selectedAppId = webappId || "";

    const handleAppSelect = useCallback((id) => {
        if (id === "__add_app__") {
            setShowAddAppPopup(true);
        } else {
            const selectedApp = validSavedApps.find((app) => String(app?.webappId || "") === String(id || ""));
            const selectedSite = selectedApp
                ? rhSiteFromBaseUrl(rhBaseUrlFromSavedApp(selectedApp))
                : "";
            if (selectedSite) setApiKeySite(selectedSite);
            setWebappId(id || "");
        }
    }, [setApiKeySite, setWebappId, validSavedApps]);

    const savedAppsRef = useRef(validSavedApps);
    const webappIdRef = useRef(webappId);
    savedAppsRef.current = validSavedApps;
    webappIdRef.current = webappId;

    const handleDeleteApp = useCallback((appId) => {
        const next = computeRemove(savedAppsRef.current, appId);
        const removingCurrent = String(webappIdRef.current) === String(appId);
        const nextApp = removingCurrent ? next[0] : null;
        const nextSite = nextApp ? rhSiteFromBaseUrl(rhBaseUrlFromSavedApp(nextApp)) : "";
        setSavedApps((prev) => computeRemove(prev, appId));
        if (removingCurrent) {
            setWebappId(nextApp?.webappId ?? "");
            if (nextSite) setApiKeySite(nextSite);
        }
        pushStatus("已移除", 2500);
    }, [setApiKeySite, setSavedApps, setWebappId, pushStatus]);

    const handleSaveApp = useCallback(async () => {
        const raw = String(newAppInput || "").trim();
        if (!raw) {
            pushStatus("请输入 AI 应用 / 工作流 ID 或完整链接", 4000);
            return false;
        }
        const preferredBaseUrl = apiKeySite === "ai" ? RH_INTERNATIONAL_BASE_URL : RH_DEFAULT_BASE_URL;
        const baseResolution = rhBaseUrlFromInput(raw, preferredBaseUrl);
        if (!baseResolution.ok) {
            pushStatus(`添加失败：${baseResolution.message}`, 6000);
            return false;
        }
        const id = webappIdToCanonicalString(raw);
        if (!id) {
            pushStatus("无法解析 AI 应用 / 工作流 ID", 4000);
            return false;
        }
        const targetKey = typeof getApiKeyForBaseUrl === "function"
            ? String(getApiKeyForBaseUrl(baseResolution.value) || "").trim()
            : "";
        if (!targetKey) {
            const siteLabel = baseResolution.value === RH_INTERNATIONAL_BASE_URL ? "国际站（runninghub.ai）" : "国内站（runninghub.cn）";
            const modeLabel = apiKeyMode === "consumer" ? "消费级-会员" : "企业级-共享";
            pushStatus(`请先在设置中填写${siteLabel}的${modeLabel} API Key`, 5500);
            return false;
        }
        setAddingApp(true);
        try {
            const resourceTypeHint = rhResourceTypeFromInput(raw);
            const def = await fetchRhResourceInputs(baseResolution.value, targetKey, id, { resourceType: resourceTypeHint });
            const isWorkflow = def?.resourceType === RH_RESOURCE_WORKFLOW;
            const name = (def && def.name) ? String(def.name).trim() : (isWorkflow ? `工作流 ${id}` : "未命名应用");
            setSavedApps((prev) => computeAddOrUpdate(prev, id, name, def?.coverUrl, def?.iconUrl, def?.inputs, def?.resourceType, baseResolution.value));
            const selectedSite = rhSiteFromBaseUrl(baseResolution.value);
            if (selectedSite) setApiKeySite(selectedSite);
            setWebappId(id);
            setNewAppInput("");
            setShowAddAppPopup(false);
            pushStatus(isWorkflow ? `已添加工作流：${name}` : (def?.coverUrl ? `已添加应用并获取封面：${name}` : `已添加应用：${name}`), 3500);
            return true;
        } catch (e) {
            const msg = rhShellErrorMessage(e);
            const siteLabel = baseResolution.value === RH_INTERNATIONAL_BASE_URL ? "国际站" : "国内站";
            pushStatus(`添加失败（${siteLabel}）：${msg}。请确认 Key 与应用属于同一站点`, 7000);
            return false;
        } finally {
            setAddingApp(false);
        }
    }, [apiKeyMode, apiKeySite, getApiKeyForBaseUrl, newAppInput, setApiKeySite, setSavedApps, setWebappId, pushStatus]);

    const rhSettingsTabs = [
        {
            id: "config",
            label: "API与应用",
            icon: <IconSettingKey />,
            content: (
                <SettingsCard cardClass="rh-config-card" icon={<IconSettingKey />} title="API 与 AI 应用管理" defaultOpen={true}>
                    <div className="rh-config-content">
                        <RhApiKeySettingsBlock
                            apiKeys={apiKeys}
                            apiKeyMode={apiKeyMode}
                            apiKeySite={apiKeySite}
                            setApiKeyForMode={setApiKeyForMode}
                            setApiKeyMode={setApiKeyMode}
                            setApiKeySite={setApiKeySite}
                            pushStatus={pushStatus}
                        />
                        <div className="rh-config-app-block">
                            <div className="rh-config-row3">
                                <label className="rh-config-label">AI 应用 / 工作流</label>
                            </div>
                            <div className={`rh-config-row4 ${!keyValid ? "is-disabled" : ""}`}>
                                <RhAppSelect
                                    options={appOptions}
                                    value={selectedAppId}
                                    onChange={handleAppSelect}
                                    placeholder="选择 AI 应用 / 工作流"
                                    disabled={!keyValid}
                                    onDeleteApp={handleDeleteApp}
                                    savedApps={savedApps}
                                    onReorderApps={(fromIndex, toIndex) => {
                                        setSavedApps((prev) => {
                                            const validPrev = Array.isArray(prev) ? prev : [];
                                            const next = [...validPrev];
                                            const [removed] = next.splice(fromIndex, 1);
                                            next.splice(toIndex, 0, removed);
                                            return next;
                                        });
                                    }}
                                />
                            </div>
                            <button
                                type="button"
                                className="rh-config-reset-btn rh-config-add-app-btn"
                                onClick={() => setShowAddAppPopup(true)}
                                disabled={!keyValid}
                            >
                                添加 AI 应用 / 工作流
                            </button>
                        </div>
                    </div>
                </SettingsCard>
            ),
        },
        {
            id: "interaction",
            label: "交互缓存",
            icon: <IconSettingSliders />,
            content: (
                <SettingsCard cardClass="rh-interaction-card" icon={<IconSettingSliders />} title="交互与缓存" defaultOpen={true}>
                    <SharedInteractionSettingsContent
                        pushStatus={pushStatus}
                        workbenchId={RESULT_WORKBENCH_RUNNINGHUB}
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
                </SettingsCard>
            ),
        },
        {
            id: "personalization",
            label: "外观个性",
            icon: <IconSettingPalette />,
            content: (
                <SettingsCard cardClass="rh-personalization-card" icon={<IconSettingPalette />} title="外观个性" defaultOpen={true}>
                    <SharedPersonalizationSettingsContent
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
                </SettingsCard>
            ),
        },
    ];

    return (
        <div className="rh-settings-wrap settings-container">
            <Arch3SettingsTabs tabs={rhSettingsTabs} />

            {showAddAppPopup && (
                <div className="xl-popup-overlay" onClick={() => !addingApp && setShowAddAppPopup(false)}>
                    <div className="xl-popup-dialog" onClick={(e) => e.stopPropagation()}>
                        <div className="xl-popup-icon">🎨</div>
                        <div className="xl-popup-title">添加 AI 应用 / 工作流</div>
                        <div className="xl-popup-subtitle">
                            输入 ID（按当前{apiKeySite === "ai" ? "国际站" : "国内站"}）或 RunningHub 完整链接
                        </div>
                        <div className="xl-popup-body">
                            <div className="xl-input-wrapper">
                                <span className="xl-input-icon">🔗</span>
                                <input
                                    className="xl-input-field"
                                    type="text"
                                    value={newAppInput}
                                    onChange={(e) => setNewAppInput(e.target.value)}
                                    placeholder="输入 ID（按当前站点）或完整链接..."
                                    autoFocus
                                />
                            </div>
                        </div>
                        <div className="xl-popup-actions">
                            <button className="xl-btn xl-btn-secondary" onClick={() => !addingApp && setShowAddAppPopup(false)} disabled={addingApp}>
                                取消
                            </button>
                            <button className={`xl-btn xl-btn-primary ${addingApp ? "is-loading" : ""}`} onClick={addingApp ? undefined : () => handleSaveApp()} disabled={addingApp}>
                                {addingApp ? (
                                    <>
                                        <span className="xl-btn-spinner"></span>
                                        解析中...
                                    </>
                                ) : (
                                    "添加"
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export function RunninghubShell({ isActiveProduct = true }) {
    const { pushStatus } = useStatus();
    const [activeProduct, setActiveProduct] = usePersistedState("xlrh_active_product", "runninghub");
    const [currentPage, setCurrentPage] = useState("home");
    const activeProductMode = activeProduct === "banana" ? "banana" : activeProduct === "forge" ? "forge" : activeProduct === "comfy" ? "comfy" : "runninghub";
    const changeProduct = useCallback((mode) => {
        const next = mode === "banana" ? "banana" : mode === "forge" ? "forge" : mode === "comfy" ? "comfy" : "runninghub";
        requestCloseRhAppDropdowns();
        setCurrentPage("home");
        setActiveProduct(next);
        pushStatus(next === "banana" ? "已切换到 Banana" : next === "forge" ? "已切换到 Forge UI" : next === "comfy" ? "已切换到 Comfy UI" : "已切换到 RunningHub", 2500);
    }, [pushStatus, setActiveProduct]);
    const [inputFontSize, setInputFontSize] = useState(13);
    const loadFontSize = useCallback(() => {
        const savedFontSize = readCompatLocalStorage("xlrh_input_font_size");
        const fs = savedFontSize != null ? parseInt(savedFontSize, 10) : 13;
        setInputFontSize(fs >= 10 && fs <= 22 ? fs : 13);
    }, []);

    const [cardOrder, setCardOrder] = usePersistedState("rh_settings_card_order", DEFAULT_RH_SETTINGS_CARD_ORDER);
    const [showResetConfirm, setShowResetConfirm] = useState(false);
    const [accountStatus, setAccountStatus] = useState(null);
    const accountStatusCacheUntilRef = useRef(0);
    const accountStatusCacheKeyRef = useRef("");
    const accountRequestIdRef = useRef(0);
    const [savedApps, setSavedApps] = usePersistedState(RH_SAVED_APPS_KEY, []);
    const [webappId, setWebappId] = usePersistedState("rh_webapp_id", "");
    const [rhDefinitionRefreshTick, setRhDefinitionRefreshTick] = useState(0);
    const selectedSavedApp = useMemo(
        () => (Array.isArray(savedApps) ? savedApps : []).find((app) => String(app?.webappId || "") === String(webappId || "")),
        [savedApps, webappId]
    );
    const selectedBaseUrl = rhBaseUrlFromSavedApp(selectedSavedApp);

    useEffect(() => {
        setSavedApps((prev) => removeDeprecatedRhSavedApps(prev));
        setWebappId((prev) => (isDeprecatedRhAppId(prev) ? "" : prev));
    }, [setSavedApps, setWebappId]);

    const {
        apiKeys,
        apiKeyMode,
        apiKeySite,
        setApiKeyForMode,
        setApiKeyMode,
        setApiKeySite,
        getApiKeyForBaseUrl,
    } = useRhApiKey();
    const selectedApiKey = getApiKeyForBaseUrl(selectedBaseUrl);
    const accountBaseUrl = apiKeySite === "ai" ? RH_INTERNATIONAL_BASE_URL : RH_DEFAULT_BASE_URL;
    const accountApiKey = getApiKeyForBaseUrl(accountBaseUrl);
    const hasAnyApiKey = useMemo(
        () => ["cn", "ai"].some((site) => ["consumer", "enterprise"].some((mode) => String(apiKeys?.[site]?.[mode] || "").trim())),
        [apiKeys]
    );
    const [themeColorStart, setThemeColorStart] = usePersistedState("rh_theme_color_start", "#f5b553");
    const [themeColorEnd, setThemeColorEnd] = usePersistedState("rh_theme_color_end", "#df912a");
    const [opacity, setOpacity] = usePersistedState("rh_opacity", RH_DEFAULT_OPACITY);
    const [blur, setBlur] = usePersistedState("rh_blur", RH_DEFAULT_BLUR);
    const [customBgEnabled, setCustomBgEnabled] = usePersistedState("rh_custom_bg_enabled", false);
    const [customBgImage, setCustomBgImage] = usePersistedState("rh_custom_bg_image", "");
    const [customBgOpacity, setCustomBgOpacity] = usePersistedState("rh_custom_bg_opacity", 0.3);
    const [customBgBlur, setCustomBgBlur] = usePersistedState("rh_custom_bg_blur", 5);
    const [textColor, setTextColor] = usePersistedState("rh_text_color", "#f3f5f8");
    const [themeMode, setThemeMode] = usePersistedState("rh_theme_mode", "dark");
    const [duckDecodeEnabled, setDuckDecodeEnabled] = usePersistedState("rh_duck_decode_enabled", false);
    const [rhAutoReturnEnabled, setRhAutoReturnEnabled] = usePersistedState("rh_auto_return_enabled", true);
    const [concurrentReturnGroupEnabled, setConcurrentReturnGroupEnabled] = usePersistedState("xlrh_concurrent_return_group_enabled", true);
    const [uploadLongEdgeMax, setUploadLongEdgeMax] = usePersistedState("rh_image_long_edge_max", RH_UPLOAD_DEFAULT_LONG_EDGE);
    const [uploadImageFormat, setUploadImageFormat] = usePersistedState("rh_upload_image_format", RH_PS_CAPTURE_UPLOAD_FORMAT);
    const [soundFileOptions, setSoundFileOptions] = useState([DEFAULT_SUCCESS_SOUND, DEFAULT_FAIL_SOUND]);
    const [successSoundFile, setSuccessSoundFile] = usePersistedState("rh_success_sound_file", DEFAULT_SUCCESS_SOUND);
    const [failSoundFile, setFailSoundFile] = usePersistedState("rh_fail_sound_file", DEFAULT_FAIL_SOUND);
    const [soundMuted, setSoundMuted] = usePersistedState("xlrh_sound_muted", false);
    const [rhTaskRuns, setRhTaskRuns] = useState([]);
    const [comfyTaskRuns, setComfyTaskRuns] = useState([]);
    const [forgeTaskRuns, setForgeTaskRuns] = useState([]);
    const [bananaTaskRuns, setBananaTaskRuns] = useState([]);
    const taskActionRefs = useRef({});
    const sharedTaskRuns = useMemo(() => {
        const tagRuns = (runs, platform) => (Array.isArray(runs) ? runs : []).map((run) => ({ ...run, platform }));
        return [...tagRuns(rhTaskRuns, "runninghub"), ...tagRuns(comfyTaskRuns, "comfy"), ...tagRuns(forgeTaskRuns, "forge"), ...tagRuns(bananaTaskRuns, "banana")].sort((a, b) => (Number(a.startTime || 0) - Number(b.startTime || 0)));
    }, [rhTaskRuns, comfyTaskRuns, forgeTaskRuns, bananaTaskRuns]);
    const registerTaskActions = useCallback((platform, handlers) => {
        taskActionRefs.current[platform] = handlers || {};
        return () => {
            if (taskActionRefs.current[platform] === handlers) delete taskActionRefs.current[platform];
        };
    }, []);
    const registerRunningHubTaskActions = useCallback((handlers) => registerTaskActions("runninghub", handlers), [registerTaskActions]);
    const registerComfyTaskActions = useCallback((handlers) => registerTaskActions("comfy", handlers), [registerTaskActions]);
    const registerForgeTaskActions = useCallback((handlers) => registerTaskActions("forge", handlers), [registerTaskActions]);
    const registerBananaTaskActions = useCallback((handlers) => registerTaskActions("banana", handlers), [registerTaskActions]);
    const handleDismissSharedRun = useCallback((platform, runId) => {
        taskActionRefs.current[platform]?.dismiss?.(runId);
    }, []);
    const handleRetrySharedPlace = useCallback((platform, runId) => {
        taskActionRefs.current[platform]?.retryPlace?.(runId);
    }, []);
    const handleTruncateSharedRun = useCallback((platform, runId) => {
        taskActionRefs.current[platform]?.truncate?.(runId);
    }, []);

    const toggleDuckDecode = useCallback(() => {
        setDuckDecodeEnabled((prev) => {
            const next = !prev;
            pushStatus(next ? "已开启小黄鸭解码" : "已关闭小黄鸭解码", 3000);
            return next;
        });
    }, [pushStatus, setDuckDecodeEnabled]);

    const refreshSoundFileOptions = useCallback(async () => {
        try {
            const files = await listSoundFiles();
            setSoundFileOptions((prev) => (
                Array.isArray(prev) && prev.length === files.length && prev.every((item, idx) => item === files[idx])
                    ? prev
                    : files
            ));
            setSuccessSoundFile((current) => files.includes(current) ? current : (files.includes(DEFAULT_SUCCESS_SOUND) ? DEFAULT_SUCCESS_SOUND : files[0] || DEFAULT_SUCCESS_SOUND));
            setFailSoundFile((current) => files.includes(current) ? current : (files.includes(DEFAULT_FAIL_SOUND) ? DEFAULT_FAIL_SOUND : files[0] || DEFAULT_FAIL_SOUND));
        } catch (error) {
            console.warn("[RunninghubShell] refreshSoundFileOptions failed:", error);
        }
    }, []);

    const handleOpenSoundFolder = useCallback(async () => {
        try {
            const res = await openSoundFolder();
            const path = String(res?.nativePath || "").trim();
            pushStatus(path ? `已打开语音文件夹：${path}` : "已打开语音文件夹", 4000);
            await refreshSoundFileOptions();
        } catch (error) {
            pushStatus(`打开语音文件夹失败：${error?.message || error}`, 5000);
        }
    }, [pushStatus, refreshSoundFileOptions]);

    useEffect(() => {
        refreshSoundFileOptions();
        const handleWindowFocus = () => { refreshSoundFileOptions(); };
        const handleVisibilityChange = () => {
            if (typeof document !== "undefined" && document.visibilityState === "visible") {
                refreshSoundFileOptions();
            }
        };
        window.addEventListener("focus", handleWindowFocus);
        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", handleVisibilityChange);
        }
        const timer = currentPage === "settings" ? window.setInterval(refreshSoundFileOptions, 5000) : null;
        return () => {
            window.removeEventListener("focus", handleWindowFocus);
            if (typeof document !== "undefined") {
                document.removeEventListener("visibilitychange", handleVisibilityChange);
            }
            if (timer != null) window.clearInterval(timer);
        };
    }, [currentPage, refreshSoundFileOptions]);

    useEffect(() => {
        try {
            if (!localStorage.getItem(RH_GLASS_DEFAULT_MIGRATION_KEY)) {
                localStorage.setItem(RH_GLASS_DEFAULT_MIGRATION_KEY, "1");
                setOpacity(RH_DEFAULT_OPACITY);
                setBlur(RH_DEFAULT_BLUR);
            }
        } catch (_) {}
    }, [setBlur, setOpacity]);

    useEffect(() => {
        const startLow = String(themeColorStart || "").trim().toLowerCase();
        const endLow = String(themeColorEnd || "").trim().toLowerCase();
        const textLow = String(textColor || "").trim().toLowerCase();
        const isLegacyMintPurple =
            (startLow === "#78e4d3" && endLow === "#7fa9ff") ||
            (startLow === "#38d7c8" && endLow === "#8b7cff");
        if (isLegacyMintPurple) {
            setThemeColorStart("#f5b553");
            setThemeColorEnd(themeMode === "light" ? "#e6a23c" : "#df912a");
        }
        if (themeMode === "light" && (textLow === "#ffffff" || textLow === "#fff" || textLow === "#eef5f7" || textLow === "#f3f5f8")) {
            setTextColor("#181c24");
        } else if (themeMode === "dark" && textLow === "#181c24") {
            setTextColor("#f3f5f8");
        }
    }, [themeMode]);

    useEffect(() => {
        if (customBgEnabled && customBgImage && Number(customBgOpacity) <= 0) {
            setCustomBgOpacity(0.3);
            return;
        }

        const textLow = String(textColor || "").trim().toLowerCase();
        const effectiveTextColor =
            themeMode === "light" && (textLow === "#ffffff" || textLow === "#fff" || textLow === "#eef5f7" || textLow === "#f3f5f8")
                ? "#181c24"
                : textColor;

        const root = document.documentElement;
        root.style.setProperty('--rh-theme-start', themeColorStart);
        root.style.setProperty('--rh-theme-end', themeColorEnd);
        root.style.setProperty('--rh-theme-start-rgb', hexToRgb(themeColorStart));
        root.style.setProperty('--rh-theme-end-rgb', hexToRgb(themeColorEnd));
        root.style.setProperty('--rh-opacity', opacity);
        root.style.setProperty('--rh-blur', `${blur}px`);
        root.style.setProperty('--rh-text-color', effectiveTextColor);
    }, [themeMode, themeColorStart, themeColorEnd, opacity, blur, textColor, customBgEnabled, customBgImage, customBgOpacity, setCustomBgOpacity]);

    const showCustomBackground = customBgEnabled && !!customBgImage;

    useEffect(() => {
        loadFontSize();
        const validSavedApps = Array.isArray(savedApps) ? savedApps : [];
        const nextApps = mergeMissingRhBuiltinApps(validSavedApps);
        if (JSON.stringify(nextApps) !== JSON.stringify(validSavedApps)) {
            setSavedApps(nextApps);
        }
        const appsForRefresh = nextApps;
        const needsAppInfoSync = savedAppsNeedsNameSyncFromApi(appsForRefresh) || appsForRefresh.some(
            (a) => normalizeRhResourceType(a?.resourceType) !== RH_RESOURCE_WORKFLOW && !a?.coverUrl && !a?.iconUrl
        );
        if (needsAppInfoSync) {
            if (hasAnyApiKey) {
                pushStatus("正在从 RunningHub 获取应用封面图...", 0);
                refreshRhSavedAppNamesFromApi(getApiKeyForBaseUrl, appsForRefresh, setSavedApps).then((r) => {
                    pushStatus(`封面获取完成：${r.coverOk || 0} 张，应用 ${r.ok} 个${r.fail ? `，${r.fail} 个解析失败` : ""}`, r.fail ? 5500 : 4000);
                }).catch((e) => {
                    const msg = rhShellErrorMessage(e);
                    pushStatus(`获取应用封面失败：${msg}`, 6000);
                });
            }
        }
        const storedOrder = localStorage.getItem("rh_settings_card_order");
        if (storedOrder) {
            try {
                const parsed = JSON.parse(storedOrder);
                if (Array.isArray(parsed) && JSON.stringify(parsed) !== JSON.stringify(cardOrder)) {
                    setCardOrder(parsed);
                }
            } catch (e) {
                console.error("[RhSettings] Failed to parse card order:", e);
            }
        }
    }, []);

    const fetchAccountStatus = useCallback((force) => {
        const now = Date.now();
        const key = accountApiKey || "";
        const cacheKey = `${accountBaseUrl}\0${key}`;
        if (!force && accountStatusCacheKeyRef.current === cacheKey && now < accountStatusCacheUntilRef.current) return;
        const requestId = ++accountRequestIdRef.current;
        if (!key) {
            accountStatusCacheKeyRef.current = "";
            accountStatusCacheUntilRef.current = 0;
            setAccountStatus(null);
            return;
        }
        accountStatusCacheKeyRef.current = cacheKey;
        setAccountStatus({ loading: true, remainPoint: "-", remainMoney: "-", remainCoins: "-", error: "" });
        rhFetchAccountStatus(accountBaseUrl, key).then((status) => {
            if (requestId !== accountRequestIdRef.current) return;
            setAccountStatus({ ...status, loading: false });
            accountStatusCacheUntilRef.current = Date.now() + ACCOUNT_CACHE_MS;
        }).catch((e) => {
            if (requestId !== accountRequestIdRef.current) return;
            accountStatusCacheKeyRef.current = "";
            accountStatusCacheUntilRef.current = 0;
            setAccountStatus({ remainPoint: "-", remainMoney: "-", remainCoins: "-", error: rhShellErrorMessage(e), loading: false });
        });
    }, [accountApiKey, accountBaseUrl]);

    useEffect(() => {
        fetchAccountStatus(false);
    }, [accountApiKey, accountBaseUrl, fetchAccountStatus]);

    const toggleSettings = useCallback(() => {
        requestCloseRhAppDropdowns();
        setCurrentPage((p) => (p === "home" ? "settings" : "home"));
    }, []);

    const isHome = currentPage === "home";
    const themeModeClass = themeMode === "dark" ? "rh-theme-dark" : "rh-theme-light";

    useEffect(() => {
        if (typeof document === "undefined" || !document.body) return undefined;
        document.body.classList.toggle("rh-theme-light", themeMode !== "dark");
        document.body.classList.toggle("rh-theme-dark", themeMode === "dark");
        return () => {
            document.body.classList.remove("rh-theme-light", "rh-theme-dark");
        };
    }, [themeMode]);

    useEffect(() => {
        requestCloseRhAppDropdowns();
    }, [activeProductMode, currentPage]);

    const orderedIds = (() => {
        const ids = Array.isArray(cardOrder) ? cardOrder : DEFAULT_RH_SETTINGS_CARD_ORDER;
        const valid = ids.filter((id) => RH_SETTINGS_CARD_IDS.includes(id));
        const missing = RH_SETTINGS_CARD_IDS.filter((id) => !valid.includes(id));
        return [...valid, ...missing];
    })();

    const cardConfig = {
        config: { icon: "🔑", title: "AI 应用管理", cardClass: "rh-config-card" },
        interaction: { icon: "⚡", title: "交互", cardClass: "rh-interaction-card" },
        personalization: { icon: "🎨", title: "个性化", cardClass: "rh-personalization-card" },
    };

    const handleSortEnd = useCallback((sort) => {
        const next = arrayMove(cardOrder, sort.oldIndex, sort.newIndex);
        setCardOrder(next);
        localStorage.setItem("rh_settings_card_order", JSON.stringify(next));
    }, [cardOrder, setCardOrder]);

    return (
        <div
            className={`rh-shell-container rh-custom-text-color ${themeModeClass} ${showCustomBackground ? "rh-has-custom-bg" : ""}`}
            style={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
                overflowY: "auto",
                overflowX: "hidden",
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                "--topbar-height": "46px",
                "--xlrh-input-font-size": `${inputFontSize}px`,
                "--rh-opacity": opacity,
                "--rh-blur": `${blur}px`,
            }}
        >
            {showCustomBackground && (
                <div className="rh-custom-bg-layer" aria-hidden="true">
                    <img
                        src={customBgImage}
                        alt=""
                        className="rh-custom-bg-image"
                        style={{
                            opacity: customBgOpacity,
                            filter: `blur(${customBgBlur}px)`,
                        }}
                    />
                </div>
            )}
            <ProductModeButton activeProduct={activeProductMode} onChange={changeProduct} />
            <div style={{ display: activeProductMode === "comfy" ? "flex" : "none", flex: 1, minHeight: 0, flexDirection: "column" }}>
                <ComfyShell
                    activeProduct={activeProductMode}
                    onChangeProduct={changeProduct}
                    sharedSettings={{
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
                        onOpenSoundFolder: handleOpenSoundFolder,
                        onRefreshSoundFiles: refreshSoundFileOptions,
                    }}
                    onRunsChange={setComfyTaskRuns}
                    sharedTaskRuns={sharedTaskRuns}
                    onDismissSharedRun={handleDismissSharedRun}
                    onRetrySharedPlace={handleRetrySharedPlace}
                    onTruncateSharedRun={handleTruncateSharedRun}
                    onRegisterTaskActions={registerComfyTaskActions}
                />
            </div>
            <div style={{ display: activeProductMode === "forge" ? "flex" : "none", flex: 1, minHeight: 0, flexDirection: "column" }}>
                <ForgeShell
                    activeProduct={activeProductMode}
                    onChangeProduct={changeProduct}
                    sharedSettings={{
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
                        onOpenSoundFolder: handleOpenSoundFolder,
                        onRefreshSoundFiles: refreshSoundFileOptions,
                    }}
                    onRunsChange={setForgeTaskRuns}
                    sharedTaskRuns={sharedTaskRuns}
                    onDismissSharedRun={handleDismissSharedRun}
                    onRetrySharedPlace={handleRetrySharedPlace}
                    onTruncateSharedRun={handleTruncateSharedRun}
                    onRegisterTaskActions={registerForgeTaskActions}
                />
            </div>
            <div className="banana-product-panel" style={{ display: activeProductMode === "banana" ? "flex" : "none", flex: 1, minHeight: 0, flexDirection: "column" }}>
                <BananaShell
                    activeProduct={activeProductMode}
                    onChangeProduct={changeProduct}
                    sharedSettings={{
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
                        onOpenSoundFolder: handleOpenSoundFolder,
                        onRefreshSoundFiles: refreshSoundFileOptions,
                    }}
                    onRunsChange={setBananaTaskRuns}
                    sharedTaskRuns={sharedTaskRuns}
                    onDismissSharedRun={handleDismissSharedRun}
                    onRetrySharedPlace={handleRetrySharedPlace}
                    onTruncateSharedRun={handleTruncateSharedRun}
                    onRegisterTaskActions={registerBananaTaskActions}
                />
            </div>
            <div style={{ display: activeProductMode === "runninghub" ? "flex" : "none", flex: 1, minHeight: 0, flexDirection: "column" }}>
            <RhTopBar
                isSettingsOpen={!isHome}
                onToggleView={toggleSettings}
                onRefresh={() => fetchAccountStatus(true)}
                onRefreshDefinition={() => setRhDefinitionRefreshTick((tick) => tick + 1)}
                onRefreshApps={() => {
                    const validSavedApps = Array.isArray(savedApps) ? savedApps : [];
                    const restoredApps = appendMissingRhBuiltinApps(validSavedApps);
                    const restoredCount = restoredApps.length - validSavedApps.length;
                    if (restoredCount > 0) setSavedApps(restoredApps);
                    if (!hasAnyApiKey) {
                        pushStatus(restoredCount > 0 ? `已恢复默认AI应用：${restoredCount} 个` : "请先配置 API Key", 3000);
                        return Promise.resolve();
                    }
                    pushStatus("正在获取全部AI应用封面图...", 0);
                    return refreshRhSavedAppNamesFromApi(getApiKeyForBaseUrl, restoredApps, setSavedApps).then((r) => {
                        const restoredText = restoredCount > 0 ? `已恢复 ${restoredCount} 个默认应用；` : "";
                        pushStatus(`${restoredText}封面获取完成：${r.coverOk || 0} 张，应用 ${r.ok} 个${r.fail ? `，${r.fail} 个失败` : ""}`, r.fail ? 5500 : 4000);
                    }).catch((e) => {
                        const msg = rhShellErrorMessage(e);
                        pushStatus(`获取封面失败：${msg}`, 6000);
                        throw e;
                    });
                }}
                duckDecodeEnabled={duckDecodeEnabled}
                onToggleDuckDecode={toggleDuckDecode}
                accountStatus={accountStatus}
                currentKey={accountApiKey}
                baseUrl={accountBaseUrl}
                isActiveProduct={isActiveProduct}
                onPopupOpenFetchAccount={() => fetchAccountStatus(false)}
            />
            <div
                key="rh-work"
                style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: "visible",
                    display: isHome ? "flex" : "none",
                    flexDirection: "column",
                    background: "transparent",
                }}
            >
                <RhWorkPanel
                    pushStatus={pushStatus}
                    savedApps={savedApps}
                    setSavedApps={setSavedApps}
                    webappId={webappId}
                    setWebappId={setWebappId}
                    setApiKeySite={setApiKeySite}
                    onOpenSettings={() => setCurrentPage("settings")}
                    currentKey={selectedApiKey}
                    hasAnyApiKey={hasAnyApiKey}
                    apiKeyMode={apiKeyMode}
                    isActiveProduct={isActiveProduct && activeProductMode === "runninghub" && isHome}
                    duckDecodeEnabled={duckDecodeEnabled}
                    autoReturnEnabled={rhAutoReturnEnabled}
                    uploadLongEdgeMax={uploadLongEdgeMax}
                    uploadImageFormat={uploadImageFormat}
                    successSoundFile={successSoundFile}
                    failSoundFile={failSoundFile}
                    definitionRefreshTick={rhDefinitionRefreshTick}
                    onRefreshAccount={() => fetchAccountStatus(true)}
                    onRunsChange={setRhTaskRuns}
                    sharedTaskRuns={sharedTaskRuns}
                    onDismissSharedRun={handleDismissSharedRun}
                    onRetrySharedPlace={handleRetrySharedPlace}
                    onTruncateSharedRun={handleTruncateSharedRun}
                    onRegisterTaskActions={registerRunningHubTaskActions}
                />
            </div>
            <div
                style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: "visible",
                    display: isHome ? "none" : "block",
                    background: "transparent",
                }}
            >
                <RhSettingsPlaceholder
                    pushStatus={pushStatus}
                    accountStatus={accountStatus}
                    onRefreshAccount={() => fetchAccountStatus(true)}
                    savedApps={savedApps}
                    setSavedApps={setSavedApps}
                    apiKeys={apiKeys}
                    apiKeyMode={apiKeyMode}
                    apiKeySite={apiKeySite}
                    setApiKeyForMode={setApiKeyForMode}
                    setApiKeyMode={setApiKeyMode}
                    setApiKeySite={setApiKeySite}
                    getApiKeyForBaseUrl={getApiKeyForBaseUrl}
                    hasAnyApiKey={hasAnyApiKey}
                    webappId={webappId}
                    setWebappId={setWebappId}
                    orderedIds={orderedIds}
                    cardConfig={cardConfig}
                    onSortEnd={handleSortEnd}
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
                    themeMode={themeMode}
                    setThemeMode={setThemeMode}
                    rhAutoReturnEnabled={rhAutoReturnEnabled}
                    setRhAutoReturnEnabled={setRhAutoReturnEnabled}
                    concurrentReturnGroupEnabled={concurrentReturnGroupEnabled}
                    setConcurrentReturnGroupEnabled={setConcurrentReturnGroupEnabled}
                    uploadLongEdgeMax={uploadLongEdgeMax}
                    setUploadLongEdgeMax={setUploadLongEdgeMax}
                    uploadImageFormat={uploadImageFormat}
                    setUploadImageFormat={setUploadImageFormat}
                    soundFileOptions={soundFileOptions}
                    successSoundFile={successSoundFile}
                    setSuccessSoundFile={setSuccessSoundFile}
                    failSoundFile={failSoundFile}
                    setFailSoundFile={setFailSoundFile}
                    soundMuted={soundMuted}
                    setSoundMuted={setSoundMuted}
                    onOpenSoundFolder={handleOpenSoundFolder}
                    onRefreshSoundFiles={refreshSoundFileOptions}
                    textColor={textColor}
                    setTextColor={setTextColor}
                />
            </div>
            </div>
        </div>
    );
}
