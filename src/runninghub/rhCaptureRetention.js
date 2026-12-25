function imageRowKey(row) {
    return `${String(row?.nodeId)}::${String(row?.fieldName)}`;
}

function imageSlots(rows) {
    return (Array.isArray(rows) ? rows : [])
        .filter((row) => row && row.fieldType === "IMAGE")
        .map((row, imageIndex) => ({ key: imageRowKey(row), row, imageIndex }));
}

function plainBounds(bounds) {
    if (!bounds || typeof bounds !== "object") return null;
    const { left, top, right, bottom } = bounds;
    return [left, top, right, bottom].every(Number.isFinite) ? { left, top, right, bottom } : null;
}

function normalizeDocId(value) {
    if (value == null || value === "") return null;
    const docId = Number(value);
    return Number.isFinite(docId) ? docId : null;
}

function listRhFrozenImageUploads(rows, pendingUploads) {
    const uploads = pendingUploads && typeof pendingUploads === "object" ? pendingUploads : {};
    return imageSlots(rows)
        .map((slot) => {
            const record = uploads[slot.key];
            const frozenSessionId = String(record?.frozenUploadSessionId || "").trim();
            return { ...slot, record, frozenSessionId };
        })
        .filter((slot) => slot.record && slot.frozenSessionId);
}

function firstRhCapturedPlaceContext(rows, pendingUploads, imageModes = {}) {
    const uploads = pendingUploads && typeof pendingUploads === "object" ? pendingUploads : {};
    for (const slot of imageSlots(rows)) {
        if (imageModes?.[slot.key] === "file") continue;
        const record = uploads[slot.key];
        const bounds = plainBounds(record?.captureBounds);
        const docId = normalizeDocId(record?.captureDocId);
        if (bounds && docId != null) return { bounds, docId };
    }
    return null;
}

function retainRhImageUploadsForDefinition(previousRows, nextRows, pendingUploads) {
    const uploads = pendingUploads && typeof pendingUploads === "object" ? pendingUploads : {};
    const previousSlots = imageSlots(previousRows).map((slot) => ({
        ...slot,
        record: uploads[slot.key],
    }));
    const nextSlots = imageSlots(nextRows);
    const retained = {};
    const usedPreviousKeys = new Set();
    const unresolved = [];

    nextSlots.forEach((slot, index) => {
        const exactRecord = uploads[slot.key];
        if (!exactRecord) {
            unresolved.push({ slot, index });
            return;
        }
        retained[slot.key] = exactRecord;
        usedPreviousKeys.add(slot.key);
    });

    for (const { slot, index } of unresolved) {
        const sameIndex = previousSlots[index];
        const source = sameIndex?.record && !usedPreviousKeys.has(sameIndex.key)
            ? sameIndex
            : previousSlots.find((previous) => previous.record && !usedPreviousKeys.has(previous.key));
        if (!source) continue;
        retained[slot.key] = source.record;
        usedPreviousKeys.add(source.key);
    }

    return retained;
}

module.exports = {
    firstRhCapturedPlaceContext,
    listRhFrozenImageUploads,
    retainRhImageUploadsForDefinition,
};
