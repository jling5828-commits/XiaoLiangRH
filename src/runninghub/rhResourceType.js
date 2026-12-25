const RH_RESOURCE_AI_APP = "ai-app";
const RH_RESOURCE_WORKFLOW = "workflow";

function normalizeRhResourceType(value) {
    return String(value || "").trim().toLowerCase() === RH_RESOURCE_WORKFLOW
        ? RH_RESOURCE_WORKFLOW
        : RH_RESOURCE_AI_APP;
}

function rhResourceTypeFromInput(value) {
    const text = String(value || "").trim().toLowerCase();
    if (!text) return "";
    if (/(?:#\/|\/)workflows?(?:\/|\?|#|$)/.test(text)) return RH_RESOURCE_WORKFLOW;
    if (/(?:#\/|\/)(?:ai-app|webapp|apps?)(?:\/|\?|#|$)/.test(text)) return RH_RESOURCE_AI_APP;
    return "";
}

module.exports = {
    RH_RESOURCE_AI_APP,
    RH_RESOURCE_WORKFLOW,
    normalizeRhResourceType,
    rhResourceTypeFromInput,
};
