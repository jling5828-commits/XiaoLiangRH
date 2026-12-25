import React, { useEffect, useState } from "react";

export const IconSettingKey = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="7.5" cy="15.5" r="4.5" />
        <path d="m21 2-9.6 9.6" />
        <path d="m15.5 7.5 3 3L22 7l-3-3" />
    </svg>
);

export const IconSettingSpark = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
    </svg>
);

export const IconSettingSliders = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
        <line x1="4" y1="7" x2="20" y2="7" />
        <circle cx="9" cy="7" r="2" fill="currentColor" />
        <line x1="4" y1="17" x2="20" y2="17" />
        <circle cx="15" cy="17" r="2" fill="currentColor" />
    </svg>
);

export const IconSettingPalette = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="13.5" cy="6.5" r="1" fill="currentColor" />
        <circle cx="17.5" cy="10.5" r="1" fill="currentColor" />
        <circle cx="8.5" cy="7.5" r="1" fill="currentColor" />
        <circle cx="6.5" cy="12.5" r="1" fill="currentColor" />
        <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
    </svg>
);

export const IconSettingPreset = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
);

export function Arch3SettingsTabs({ tabs = [], defaultTabId = "", className = "" }) {
    const firstId = tabs[0]?.id || "";
    const [activeId, setActiveId] = useState(defaultTabId || firstId);

    useEffect(() => {
        if (!tabs.some((tab) => tab.id === activeId) && firstId) {
            setActiveId(firstId);
        }
    }, [activeId, firstId, tabs]);

    return (
        <div className={`arch3-settings-shell ${className}`.trim()}>
            <div className="arch3-settings-tabbar" role="tablist" aria-label="设置分类">
                {tabs.map((tab) => {
                    const active = tab.id === activeId;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            className={`arch3-settings-tab ${active ? "is-active" : ""}`}
                            onClick={() => setActiveId(tab.id)}
                        >
                            {tab.icon ? <span className="arch3-settings-tab-icon">{tab.icon}</span> : null}
                            <span>{tab.label}</span>
                        </button>
                    );
                })}
            </div>
            <div className="arch3-settings-panels">
                {tabs.map((tab) => {
                    const active = tab.id === activeId;
                    return (
                        <div
                            key={tab.id}
                            role="tabpanel"
                            className="arch3-settings-panel"
                            style={{ display: active ? "block" : "none" }}
                        >
                            {tab.content}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
