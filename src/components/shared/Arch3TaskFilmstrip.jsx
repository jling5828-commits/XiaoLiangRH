import React from "react";
import { TaskPreviewThumb } from "./TaskPreviewLightbox.jsx";
import {
    taskRunPlatform,
    taskRunPreviewBase64,
    taskRunSubmitTime,
    taskRunTitle,
} from "./taskRunDisplay.js";

export function Arch3TaskFilmstrip({
    runs = [],
    defaultPlatform = "runninghub",
    onRetryPlace,
    onDismiss,
}) {
    if (!Array.isArray(runs) || runs.length === 0) return null;
    return (
        <div className="arch3-filmstrip" role="list" aria-label="实时胶片流">
            {runs.map((run) => {
                const platform = taskRunPlatform(run, defaultPlatform);
                const title = taskRunTitle(run, platform);
                const previewSrc = taskRunPreviewBase64(run, platform, { mainOnly: platform === "banana" });
                const isRunning = run.status === "running";
                const isSuccess = run.status === "success";
                const isWarning = run.status === "warning";
                const isCancelled = run.status === "cancelled";
                const isError = run.status === "error";
                const pending = run.placeStatus === "pending";
                const placeFailed = run.placeStatus === "failed";
                const pct = Math.max(0, Math.min(100, Math.round(Number(run.progress) || 0)));
                const time = taskRunSubmitTime(run);
                return (
                    <div
                        key={`film_${run.id}`}
                        className={`arch3-film-item ${isRunning ? "is-running" : (isError || placeFailed) ? "is-error" : isWarning ? "is-warning" : isCancelled ? "is-cancelled" : "is-done"}`}
                        role="listitem"
                        title={title}
                    >
                        <div className="arch3-film-thumb-wrap">
                            {previewSrc ? (
                                <TaskPreviewThumb src={previewSrc} title={`放大查看 · ${title}`} />
                            ) : (
                                <div className="arch3-film-placeholder">
                                    {isRunning ? (pct > 0 ? `${pct}%` : "…") : (isError || placeFailed || isWarning) ? "!" : isCancelled ? "—" : "图"}
                                </div>
                            )}
                            {isRunning ? (
                                <div className="arch3-film-running-overlay">
                                    <span>{pct > 0 ? `${pct}%` : "运行中"}</span>
                                </div>
                            ) : pending ? (
                                <button
                                    type="button"
                                    className="arch3-film-badge is-action"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onRetryPlace?.(platform, run.id);
                                    }}
                                    title="贴回 Photoshop 图层"
                                >
                                    贴回 PS
                                </button>
                            ) : placeFailed ? (
                                <span className="arch3-film-badge is-err" title={run.placeError || "贴回 Photoshop 失败"}>
                                    贴回失败
                                </span>
                            ) : isError ? (
                                <span className="arch3-film-badge is-err">失败</span>
                            ) : isWarning ? (
                                <span
                                    className="arch3-film-badge is-warning"
                                    style={{ background: "rgba(217, 119, 6, 0.88)", color: "#fff" }}
                                >
                                    部分完成
                                </span>
                            ) : isCancelled ? (
                                <span className="arch3-film-badge is-cancelled">已取消</span>
                            ) : isSuccess ? (
                                <span className="arch3-film-badge is-ok">已入图</span>
                            ) : (
                                <span className="arch3-film-badge is-queued">排队</span>
                            )}
                            <button
                                type="button"
                                className="arch3-film-close"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onDismiss?.(platform, run.id);
                                }}
                                title="关闭任务"
                            >
                                ×
                            </button>
                        </div>
                        <div className="arch3-film-caption">
                            {isRunning ? (run.elapsedSec ? `${Math.floor(run.elapsedSec)}s` : "运行中") : time}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
