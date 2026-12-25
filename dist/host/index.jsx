import React from "react";
import ReactDOM from "react-dom";
import { entrypoints } from "uxp";
import {
    setupBridge,
    xiaoliangRhCleanupPanelBridge,
    xiaoliangRhPostMainWebviewUploadSessionsInvalidated,
} from "./bridgeHandlers.js";
import { requestHwMonitorShutdown } from "./hwMonitorAutostart.js";

const PANEL_ID = "xiaoliangRhPanel";
const MAIN_WEBVIEW_HOST_ID = "app-webview-host";
const MAIN_WEBVIEW_ID = "app-webview";
const MAIN_WEBVIEW_SRC = "plugin:/app.html";
const WARMUP_WEBVIEW_ID = "xlrh-webview-warmup";
const WARMUP_WEBVIEW_SRC = "plugin:/webview-warmup.html";
const INVALIDATE_DELAY_MS = 400;
const DEFAULT_PANEL_WIDTH = 350;
const DEFAULT_PANEL_HEIGHT = 400;

const panelMenuHandlers = {
    reloadPanel: () => {
        resetPanelSizeToDefault();
        setTimeout(() => location.reload(), 30);
    },
};

let panelRoot = null;
let panelHost = null;
let warmupWebview = null;

function resolvePanelNode(eventOrNode) {
    if (!eventOrNode) return null;
    if (typeof eventOrNode.appendChild === "function") return eventOrNode;
    if (eventOrNode.node && typeof eventOrNode.node.appendChild === "function") return eventOrNode.node;
    if (eventOrNode.target && typeof eventOrNode.target.appendChild === "function") return eventOrNode.target;
    return null;
}

function preparePanelRoot(root) {
    root.dataset.xiaoliangRhPanel = PANEL_ID;
    Object.assign(root.style, {
        position: "relative",
        display: "flex",
        flexDirection: "column",
        width: "100%",
        minWidth: `${DEFAULT_PANEL_WIDTH}px`,
        height: "100vh",
        minHeight: `${DEFAULT_PANEL_HEIGHT}px`,
        margin: "0",
        padding: "0",
        overflow: "hidden",
        boxSizing: "border-box",
        background: "#1e1e1e",
    });
}

function resetNodeMinimumSize(node) {
    if (!node?.style) return;
    node.style.minWidth = `${DEFAULT_PANEL_WIDTH}px`;
    node.style.minHeight = `${DEFAULT_PANEL_HEIGHT}px`;
}

function resetPanelSizeToDefault() {
    resetNodeMinimumSize(document.documentElement);
    resetNodeMinimumSize(document.body);
    resetNodeMinimumSize(panelHost);
    resetNodeMinimumSize(panelRoot);

    try {
        if (typeof window.resizeTo === "function") window.resizeTo(DEFAULT_PANEL_WIDTH, DEFAULT_PANEL_HEIGHT);
    } catch (error) {
        console.warn("[XiaoLiangRH Host] panel resizeTo default failed:", error);
    }
}

function buildMainWebview() {
    const webview = document.createElement("webview");
    webview.id = MAIN_WEBVIEW_ID;
    webview.setAttribute("src", MAIN_WEBVIEW_SRC);
    webview.style.cssText = "position:relative;display:block;flex:1 1 auto;width:100%;height:100%;min-height:0;border:0;";
    return webview;
}

function mountWebviewWarmup() {
    if (warmupWebview?.parentNode) return warmupWebview;
    const host = document.body || document.documentElement;
    if (!host) return null;

    warmupWebview = document.getElementById(WARMUP_WEBVIEW_ID) || document.createElement("webview");
    warmupWebview.id = WARMUP_WEBVIEW_ID;
    warmupWebview.setAttribute("src", WARMUP_WEBVIEW_SRC);
    warmupWebview.style.cssText = "position:fixed;left:-2px;top:-2px;display:block;width:1px;height:1px;opacity:0;pointer-events:none;border:0;";
    if (!warmupWebview.parentNode) host.appendChild(warmupWebview);
    return warmupWebview;
}

function removeWebviewWarmup() {
    if (warmupWebview?.parentNode) warmupWebview.parentNode.removeChild(warmupWebview);
    warmupWebview = null;
}

function mountMainWebview(hostNode) {
    if (!hostNode) return null;
    let webview = hostNode.querySelector(`#${MAIN_WEBVIEW_ID}`);
    if (!webview) {
        webview = buildMainWebview();
        hostNode.appendChild(webview);
    }
    setupBridge(webview);
    return webview;
}

function HostWebviewPanel() {
    return (
        <div
            id={MAIN_WEBVIEW_HOST_ID}
            style={{
                position: "relative",
                display: "flex",
                flexDirection: "column",
                width: "100%",
                height: "100%",
                minHeight: 0,
                margin: 0,
                padding: 0,
                overflow: "hidden",
                background: "#1e1e1e",
            }}
        />
    );
}

function getPanelRoot() {
    if (panelRoot) return panelRoot;
    panelRoot = document.createElement("div");
    preparePanelRoot(panelRoot);
    ReactDOM.render(<HostWebviewPanel />, panelRoot);
    return panelRoot;
}

function attachPanel(eventOrNode) {
    const host = resolvePanelNode(eventOrNode);
    const root = getPanelRoot();
    if (!host) return root;
    if (root.parentNode && root.parentNode !== host) root.parentNode.removeChild(root);
    if (root.parentNode !== host) host.appendChild(root);
    panelHost = host;
    mountMainWebview(root.querySelector(`#${MAIN_WEBVIEW_HOST_ID}`));
    return root;
}

function detachPanel() {
    if (panelRoot?.parentNode) panelRoot.parentNode.removeChild(panelRoot);
    panelHost = null;
}

function destroyPanel() {
    xiaoliangRhCleanupPanelBridge();
    if (panelRoot) {
        try {
            ReactDOM.unmountComponentAtNode(panelRoot);
        } catch (error) {
            console.warn("[XiaoLiangRH Host] panel unmount failed:", error);
        }
    }
    detachPanel();
    panelRoot = null;
}

function notifyUploadSessionsStale(reason) {
    setTimeout(() => xiaoliangRhPostMainWebviewUploadSessionsInvalidated(reason, "global"), INVALIDATE_DELAY_MS);
}

const pluginLifecycle = {
    create() {
        console.log("[XiaoLiangRH Host] plugin created");
        mountWebviewWarmup();
        notifyUploadSessionsStale("pluginCreate");
    },
    destroy() {
        console.log("[XiaoLiangRH Host] plugin destroyed");
        destroyPanel();
        removeWebviewWarmup();
        void requestHwMonitorShutdown().catch(() => {});
    },
};

const mainPanel = {
    menuItems: [{ id: "reloadPanel", label: "重载插件", enabled: true, checked: false }],
    create() {
        return getPanelRoot();
    },
    show(event) {
        return attachPanel(event);
    },
    hide() {
        // Keep the only WebView mounted so showing the panel does not cold-start Chromium again.
    },
    destroy() {
        destroyPanel();
    },
    invokeMenu(id) {
        const handler = panelMenuHandlers[id];
        if (typeof handler === "function") handler();
    },
};

entrypoints.setup({
    plugin: pluginLifecycle,
    panels: { [PANEL_ID]: mainPanel },
});
