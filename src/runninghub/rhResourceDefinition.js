import { fetchAiAppInputs } from "./appDemo.js";
import { fetchRhWorkflowInputs } from "./rhWorkflowDefinition.js";

const {
    RH_RESOURCE_AI_APP,
    RH_RESOURCE_WORKFLOW,
} = require("./rhResourceType.js");

function asAiAppDefinition(definition) {
    return { ...definition, resourceType: RH_RESOURCE_AI_APP };
}

export async function fetchRhResourceInputs(baseUrl, apiKey, resourceId, opts = {}) {
    const requestedType = String(opts.resourceType || "").trim().toLowerCase();
    if (requestedType === RH_RESOURCE_WORKFLOW) {
        return fetchRhWorkflowInputs(baseUrl, apiKey, resourceId, opts);
    }
    if (requestedType === RH_RESOURCE_AI_APP) {
        return asAiAppDefinition(await fetchAiAppInputs(baseUrl, apiKey, resourceId, opts));
    }

    let aiAppError;
    try {
        return asAiAppDefinition(await fetchAiAppInputs(baseUrl, apiKey, resourceId, opts));
    } catch (error) {
        aiAppError = error;
    }

    try {
        return await fetchRhWorkflowInputs(baseUrl, apiKey, resourceId, opts);
    } catch (workflowError) {
        const aiMessage = aiAppError?.message || String(aiAppError || "无法读取");
        const workflowMessage = workflowError?.message || String(workflowError || "无法读取");
        throw new Error(`无法识别该 ID：AI 应用读取失败（${aiMessage}）；工作流读取失败（${workflowMessage}）`);
    }
}
