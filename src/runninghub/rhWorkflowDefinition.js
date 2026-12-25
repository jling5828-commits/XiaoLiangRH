import { RH_PATH } from "./constants.js";
import { normalizeTaskEnvelope } from "./envelope.js";
import { formatRhError } from "./rhErrorCodes.js";
import { rhJoinUrl, rhPostJsonResult } from "./http.js";
import { webappIdToCanonicalString } from "./appDemo.js";

const { workflowDefinitionName, workflowPromptToInputs, parseWorkflowPrompt } = require("./rhWorkflowInputs.js");

function workflowError(response, env) {
    const error = new Error(formatRhError({
        status: response?.status,
        code: env?.code,
        message: env?.message || response?.statusText || "读取工作流失败",
    }));
    error.status = response?.status;
    error.code = env?.code;
    return error;
}

export async function fetchRhWorkflowInputs(baseUrl, apiKey, workflowIdValue, opts = {}) {
    const workflowId = webappIdToCanonicalString(workflowIdValue);
    if (!String(apiKey || "").trim()) throw new Error("未配置 API Key");
    if (!workflowId) throw new Error("workflowId 无效");

    const response = await rhPostJsonResult(
        rhJoinUrl(baseUrl, RH_PATH.GET_JSON_API_FORMAT),
        { apiKey, workflowId },
        apiKey,
        opts
    );
    const env = normalizeTaskEnvelope(response.json);
    if (!response.ok || env.code !== 0) throw workflowError(response, env);

    const prompt = parseWorkflowPrompt(env.data?.prompt);
    if (!prompt) throw new Error("工作流接口没有返回有效的 prompt JSON");

    return {
        appId: workflowId,
        workflowId,
        resourceType: "workflow",
        name: workflowDefinitionName(response.json, workflowId),
        description: "RunningHub 工作流",
        inputs: workflowPromptToInputs(prompt),
    };
}
