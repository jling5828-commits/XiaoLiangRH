import React, { useEffect, useRef, useState } from "react";

export function EditableSliderValue({ value, onCommit, parseValue, formatValue = (next) => next }) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");
    const inputRef = useRef(null);
    const closedRef = useRef(false);

    useEffect(() => {
        if (editing) {
            closedRef.current = false;
            inputRef.current?.focus?.();
            inputRef.current?.select?.();
        }
    }, [editing]);

    const beginEdit = () => {
        closedRef.current = false;
        setDraft(value == null ? "" : String(value));
        setEditing(true);
    };

    const cancel = () => {
        if (closedRef.current) return;
        closedRef.current = true;
        setEditing(false);
    };

    const commit = () => {
        if (closedRef.current) return;
        closedRef.current = true;
        setEditing(false);
        const trimmed = String(draft ?? "").trim();
        if (!trimmed) return;
        const next = parseValue ? parseValue(trimmed) : trimmed;
        if (next === "" || next == null) return;
        if (typeof next === "number" && !Number.isFinite(next)) return;
        onCommit(next);
    };

    if (editing) {
        return (
            <input
                ref={inputRef}
                className="rh-param-slider-value rh-param-slider-value-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={(event) => {
                    if (event.key === "Enter") {
                        event.preventDefault();
                        commit();
                    }
                    if (event.key === "Escape") {
                        event.preventDefault();
                        cancel();
                    }
                }}
            />
        );
    }

    return <span className="rh-param-slider-value" onDoubleClick={beginEdit}>{formatValue(value)}</span>;
}
