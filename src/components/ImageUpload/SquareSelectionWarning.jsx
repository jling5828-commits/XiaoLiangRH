import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { clearActiveSelection, getActiveSelectionCaptureInfo } from "./captureUtils.js";
import "./SquareSelectionWarning.css";

let skipSquareSelectionWarningThisSession = false;

function isSquare(info) {
    const width = Math.max(1, Math.round(Number(info?.width) || 0));
    const height = Math.max(1, Math.round(Number(info?.height) || 0));
    return Math.abs(width - height) <= 1;
}

function sizeText(info) {
    const width = Math.max(1, Math.round(Number(info?.width) || 0));
    const height = Math.max(1, Math.round(Number(info?.height) || 0));
    return `${width} × ${height}`;
}

export function useSquareSelectionWarning(pushStatus) {
    const [pending, setPending] = useState(null);
    const pendingRef = React.useRef(null);
    const busyRef = React.useRef(false);
    const [busy, setBusy] = useState(false);

    const resolvePending = useCallback((item, value) => {
        if (!item || item.settled) return;
        item.settled = true;
        item.resolve?.(value);
    }, []);

    useEffect(() => {
        pendingRef.current = pending;
    }, [pending]);

    useEffect(() => () => {
        resolvePending(pendingRef.current, false);
    }, [resolvePending]);

    const confirmCaptureSelection = useCallback(async ({ mode = "canvas", clearCapture, requireSelection = false } = {}) => {
        let info = null;
        try {
            info = await getActiveSelectionCaptureInfo(mode);
        } catch (error) {
            if (requireSelection) {
                pushStatus?.(`读取选区失败：${error?.message || error}`, 5000);
                return false;
            }
            return true;
        }
        if (requireSelection && !info) {
            pushStatus?.("请先用框选工具框选需要处理的图片区域", 3500);
            return false;
        }
        if (skipSquareSelectionWarningThisSession) return true;
        if (!info || isSquare(info)) return true;
        return new Promise((resolve) => {
            if (pendingRef.current) {
                resolvePending(pendingRef.current, false);
            }
            const nextPending = { info, clearCapture, resolve, settled: false };
            pendingRef.current = nextPending;
            setPending(nextPending);
        });
    }, [pushStatus, resolvePending]);

    const finish = useCallback((value) => {
        if (busyRef.current) return;
        const item = pendingRef.current || pending;
        pendingRef.current = null;
        setPending(null);
        resolvePending(item, value);
    }, [pending, resolvePending]);

    const skipAndContinue = useCallback(() => {
        if (busyRef.current) return;
        skipSquareSelectionWarningThisSession = true;
        finish(true);
    }, [finish]);

    const continueOnce = useCallback(() => {
        finish(true);
    }, [finish]);

    const modifyNow = useCallback(async () => {
        if (busyRef.current) return;
        const item = pendingRef.current || pending;
        if (!item) return;
        busyRef.current = true;
        setBusy(true);
        try {
            await Promise.resolve(item?.clearCapture?.());
            await clearActiveSelection();
            pushStatus?.("已清空本次捕获图像并清除当前选区", 3500);
        } catch (error) {
            pushStatus?.(`清除选区失败：${error?.message || error}`, 5000);
        } finally {
            busyRef.current = false;
            setBusy(false);
            if (pendingRef.current === item) pendingRef.current = null;
            setPending((cur) => (cur === item ? null : cur));
            resolvePending(item, false);
        }
    }, [pending, pushStatus, resolvePending]);

    const warningDialogContent = pending ? (
        <div className="xl-popup-overlay xlrh-square-warning-overlay">
            <div className="xl-popup-dialog xlrh-square-warning-dialog" role="dialog" aria-modal="true" aria-label="选区比例提醒" onClick={(event) => event.stopPropagation()}>
                <div className="xl-popup-icon xlrh-square-warning-icon">!</div>
                <div className="xl-popup-title">选区不是 1:1</div>
                <div className="xl-popup-subtitle">当前选区 {sizeText(pending.info)}，不是正方形。</div>
                <div className="xl-popup-body">
                    <div className="xlrh-square-warning-note">立即修改会清空这次捕获的图像，并清除当前不是 1:1 的选区。</div>
                </div>
                <div className="xl-popup-actions xlrh-square-warning-actions">
                    <button type="button" className="xl-btn xlrh-square-warning-btn xlrh-square-warning-btn--skip" disabled={busy} onClick={skipAndContinue}>不再提示</button>
                    <button type="button" className="xl-btn xlrh-square-warning-btn xlrh-square-warning-btn--modify" disabled={busy} onClick={modifyNow}>立即修改</button>
                    <button type="button" className="xl-btn xlrh-square-warning-btn xlrh-square-warning-btn--continue" disabled={busy} onClick={continueOnce}>继续沿用</button>
                </div>
            </div>
        </div>
    ) : null;
    const warningDialog = warningDialogContent
        ? (typeof document !== "undefined" && document.body ? createPortal(warningDialogContent, document.body) : warningDialogContent)
        : null;

    return { confirmCaptureSelection, warningDialog };
}
