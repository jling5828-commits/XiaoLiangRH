function plainObject(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function text(value) {
    return value == null ? "" : String(value).trim();
}

function parseWorkflowPrompt(value) {
    if (plainObject(value)) return value;
    if (typeof value !== "string") return null;
    try {
        return plainObject(JSON.parse(value));
    } catch {
        return null;
    }
}

function isNodeConnection(value) {
    return Array.isArray(value)
        && value.length === 2
        && typeof value[0] === "string"
        && value[0].trim() !== ""
        && Number.isInteger(Number(value[1]));
}

function mediaFieldType(classType, nodeName, fieldName) {
    const node = `${classType} ${nodeName}`.toLowerCase().replace(/[^a-z0-9]+/g, " ");
    const field = String(fieldName || "").trim().toLowerCase();
    const isFileField = /^(?:image|upload|file|filename|audio|video)$/.test(field);
    if (!isFileField) return "";
    if (/(?:load|input).*image|image.*(?:load|input)/.test(node) && /^(?:image|upload|file|filename)$/.test(field)) return "IMAGE";
    if (/(?:load|input).*audio|audio.*(?:load|input)/.test(node) && /^(?:audio|upload|file|filename)$/.test(field)) return "AUDIO";
    if (/(?:load|input).*video|video.*(?:load|input)/.test(node) && /^(?:video|upload|file|filename)$/.test(field)) return "VIDEO";
    return "";
}

function jsonText(value) {
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}

function restoreWorkflowFieldValue(fieldValueKind, value) {
    const kind = text(fieldValueKind).toLowerCase();
    if (kind === "number") {
        const numberValue = Number(value);
        return value !== "" && Number.isFinite(numberValue) ? numberValue : value;
    }
    if (kind === "boolean") {
        if (value === true || value === false) return value;
        const booleanValue = text(value).toLowerCase();
        if (booleanValue === "true") return true;
        if (booleanValue === "false") return false;
        return value;
    }
    if (kind === "json" && typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch {
            return value;
        }
    }
    return value;
}

function workflowInputRow(nodeId, node, fieldName, value) {
    if (value === undefined || isNodeConnection(value)) return null;
    const classType = text(node.class_type);
    const nodeName = text(plainObject(node._meta)?.title) || classType || `节点 ${nodeId}`;
    const mediaType = mediaFieldType(classType, nodeName, fieldName);
    const base = {
        nodeId: String(nodeId),
        fieldName: String(fieldName),
        nodeName,
        description: `${nodeName} · ${fieldName}`,
    };

    if (mediaType) return { ...base, fieldType: mediaType, fieldValue: text(value) };
    if (typeof value === "boolean") {
        return {
            ...base,
            fieldType: "LIST",
            fieldValue: String(value),
            fieldValueKind: "boolean",
            fieldData: ["true", "false"],
        };
    }
    if (typeof value === "number") {
        return {
            ...base,
            fieldType: Number.isInteger(value) ? "INT" : "FLOAT",
            fieldValue: String(value),
            fieldValueKind: "number",
        };
    }
    if (value !== null && typeof value === "object") {
        return { ...base, fieldType: "STRING", fieldValue: jsonText(value), fieldValueKind: "json" };
    }
    return { ...base, fieldType: "STRING", fieldValue: value == null ? "" : String(value) };
}

function workflowPromptToInputs(rawPrompt) {
    const prompt = parseWorkflowPrompt(rawPrompt);
    if (!prompt) return [];
    const rows = [];
    for (const [nodeId, rawNode] of Object.entries(prompt)) {
        const node = plainObject(rawNode);
        const inputs = plainObject(node?.inputs);
        if (!node || !inputs) continue;
        for (const [fieldName, value] of Object.entries(inputs)) {
            const row = workflowInputRow(nodeId, node, fieldName, value);
            if (row) rows.push(row);
        }
    }
    return rows;
}

function workflowDefinitionName(source, workflowId) {
    const root = plainObject(source) || {};
    const data = plainObject(root.data) || {};
    const candidates = [root.workflowName, root.name, root.title, data.workflowName, data.name, data.title];
    for (const candidate of candidates) {
        const name = text(candidate);
        if (name) return name;
    }
    return `工作流 ${text(workflowId)}`.trim();
}

module.exports = {
    parseWorkflowPrompt,
    restoreWorkflowFieldValue,
    workflowDefinitionName,
    workflowPromptToInputs,
};
