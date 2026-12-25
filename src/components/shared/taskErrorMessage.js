const HTTP_MESSAGES = new Map([
    [400, "请求参数有误，请检查模型、尺寸、提示词和图片"],
    [401, "身份验证失败，请检查 API Key 是否正确或已经失效"],
    [402, "账户余额不足或当前服务需要付费，请充值后重试"],
    [403, "当前 API Key 没有调用权限，请检查账号、模型权限或内容限制"],
    [404, "请求的接口、模型或任务不存在，请检查地址和模型名称"],
    [405, "供应商不支持当前请求方式，请检查接口地址或协议"],
    [408, "请求等待超时，请稍后重试"],
    [409, "任务状态冲突或重复提交，请等待当前任务结束后重试"],
    [410, "任务或资源已经过期，请重新提交"],
    [413, "上传图片或请求内容过大，请降低图片尺寸后重试"],
    [415, "图片或请求格式不受支持，请更换图片格式"],
    [422, "参数或内容未通过校验，请检查提示词、图片和模型参数"],
    [423, "任务或资源正在被占用，请稍后重试"],
    [425, "服务尚未准备好，请稍后重试"],
    [426, "接口版本不兼容，请更新地址或协议"],
    [428, "请求缺少必要条件，请检查参数和账号权限"],
    [429, "请求过于频繁或并发已满，请降低并发并稍后重试"],
    [451, "请求内容受到平台限制，请调整提示词或图片"],
    [499, "请求在完成前被取消或连接中断"],
    [500, "供应商服务器内部错误，请稍后重试"],
    [501, "供应商暂不支持此功能或接口"],
    [502, "上游网关异常，供应商服务暂时不可用，请稍后重试"],
    [503, "供应商服务繁忙或正在维护，请稍后重试"],
    [504, "上游服务响应超时，请稍后重试"],
    [507, "供应商存储空间不足，请稍后重试或联系供应商"],
    [520, "上游服务返回未知异常，请稍后重试"],
    [521, "上游服务器拒绝连接，请稍后重试"],
    [522, "连接上游服务器超时，请稍后重试"],
    [523, "无法连接到上游服务器，请检查供应商状态"],
    [524, "上游任务处理超时，请稍后重试"],
]);

const MESSAGE_RULES = [
    [/(?:\bcontent(?!-(?:type|length|encoding|disposition)\b)|\bsafety\b|\bmoderation\b|\bpolicy\b).*(?:block|reject|violation|unsafe)|content verification failed|触发(?:了)?安全策略|安全策略.*(?:拦截|拒绝|未能执行)|审核未通过|内容违规|敏感内容/i, "内容未通过平台审核，请调整提示词或参考图片"],
    [/photorealistic real people are prohibited|real person.*(?:prohibit|not allowed)|禁止生成真人/i, "平台禁止生成真人内容，请调整提示词或参考图片"],
    [/insufficient (?:funds|balance|credits?)|not enough (?:wallet|balance|credits?)|余额不足|积分不足|欠费/i, "账户余额或积分不足，请充值后重试"],
    [/(?:limit:\s*0\b|free[_ -]?tier[^\n]{0,80}(?:quota|limit|0)|quota[^\n]{0,80}limit:\s*0)/i, "当前 API Key 未开通付费层或该模型免费配额为 0（limit: 0），请在 Google AI Studio 绑定结算账户"],
    [/quota.*(?:exceed|exhaust|limit)|usage limit|额度(?:不足|用尽|超限)|配额(?:不足|用尽|超限)/i, "账号额度已经用尽或超过限制，请检查供应商账户"],
    [/rate limit|too many requests|frequency limit|请求过于频繁|并发(?:已满|超限)|queue max|system is currently busy/i, "请求过于频繁或并发已满，请降低并发并稍后重试"],
    [/invalid api[ _-]?key|api[ _-]?key.*(?:invalid|expired)|unauthori[sz]ed|authentication failed|鉴权失败|密钥无效|key 已失效/i, "API Key 无效、已过期或填写错误，请重新检查"],
    [/permission denied|access denied|forbidden|no permission|无权|没有权限|权限不足/i, "当前 API Key 没有调用权限，请检查账号和模型权限"],
    [/(?:model|deployment).*(?:not found|does not exist)|unknown model|模型不存在|未找到模型/i, "供应商没有找到所选模型，请刷新模型列表后重新选择"],
    [/(?:model|feature).*(?:not supported|unsupported|unavailable)|不支持.*模型|模型.*不可用/i, "所选模型当前不可用或不支持此接口，请更换模型"],
    [/(?:endpoint|route|api path).*(?:not found|invalid)|接口地址.*(?:错误|不存在)|路径不存在/i, "接口地址或协议不正确，请检查供应商地址"],
    [/(?:task|job|prompt).*(?:not found|expired|does not exist)|code\s*[-:=]?\s*-22|任务.*(?:不存在|已过期|被清理)/i, "任务不存在或已经过期，请重新提交"],
    [/image(?: file)? is required|missing.*image|no image (?:provided|supplied)|缺少图片|未提供图片/i, "请求缺少图片，请重新捕获图像后提交"],
    [/invalid image|image.*(?:decode|corrupt|damaged)|无法解析图片|图片.*(?:损坏|无效|解码失败)/i, "图片无法解析或已经损坏，请重新捕获或更换图片"],
    [/file size.*(?:exceed|limit)|payload too large|request entity too large|图片过大|文件过大/i, "上传图片或请求内容过大，请降低图片尺寸后重试"],
    [/unsupported (?:media|image|file).*type|invalid mime|格式不支持|不支持.*格式/i, "图片格式不受支持，请改用 PNG 或 JPG"],
    [/validation (?:error|failed)|invalid (?:parameter|argument|request)|bad request|参数.*(?:错误|无效|校验失败)/i, "请求参数未通过校验，请检查模型、尺寸、提示词和图片"],
    [/prompt has no outputs|no (?:image )?output|completed.*(?:without|but no).*image|未返回图片|没有图片输出|无输出节点/i, "任务没有产生图片，请检查工作流输出节点或模型设置"],
    [/upload.*(?:failed|error)|上传失败/i, "图片上传失败，请检查网络后重新捕获并提交"],
    [/download.*(?:failed|error)|下载失败|回图下载失败/i, "回图下载失败，请检查网络或供应商服务后重试"],
    [/timeout|timed out|gateway time-out|请求超时|执行超时|轮询超时|响应超时/i, "任务或网络等待超时，请稍后重试"],
    [/econnrefused|connection refused|actively refused|拒绝连接/i, "目标服务器拒绝连接，请检查服务是否启动以及地址是否正确"],
    [/enotfound|getaddrinfo|name resolution|dns/i, "无法解析供应商域名，请检查地址、DNS 或网络"],
    [/econnreset|connection reset|socket hang up|broken pipe|连接被重置|连接中断/i, "网络连接中途断开，请检查网络后重试"],
    [/cors|cross-origin|access-control-allow-origin/i, "供应商接口拒绝跨域访问，请联系供应商开放接口权限"],
    [/failed to fetch|fetch failed|network request failed|network error|load failed|http\s*0|网络请求失败|连接失败/i, "无法连接供应商，请检查网络、代理、VPN 和接口地址"],
    [/unexpected token.*json|invalid json|json.*(?:parse|decode)|响应不是合法 JSON|解析响应失败/i, "供应商返回了无法解析的数据，请稍后重试或联系供应商"],
    [/bad gateway|gateway error|upstream.*(?:error|failed)|网关错误|上游.*异常/i, "上游网关异常，供应商服务暂时不可用，请稍后重试"],
    [/service unavailable|server busy|overloaded|maintenance|服务繁忙|服务不可用|正在维护/i, "供应商服务繁忙或正在维护，请稍后重试"],
    [/internal server error|server error|服务器内部错误|服务端异常/i, "供应商服务器内部错误，请稍后重试"],
];

const MAX_RAW_LENGTH = 180;

function compactText(value) {
    return String(value || "")
        .replace(/^\s*(?:error|exception)\s*:\s*/i, "")
        .replace(/\r?\n\s+at\s+[\s\S]*$/i, "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function objectMessage(value, depth = 0) {
    if (depth > 3 || value == null) return "";
    if (typeof value === "string" || typeof value === "number") return compactText(value);
    if (value instanceof Error) return compactText(value.message);
    if (typeof value !== "object") return "";
    for (const key of ["message", "msg", "detail", "reason", "failure_reason", "error_description", "error"]) {
        const message = objectMessage(value[key], depth + 1);
        if (message) return message;
    }
    return "";
}

function embeddedJsonMessage(raw) {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return "";
    try {
        return objectMessage(JSON.parse(raw.slice(start, end + 1)));
    } catch (_) {
        return "";
    }
}

function httpStatus(raw) {
    const match = raw.match(/\bHTTP(?:\/\d(?:\.\d)?)?\s*[:=-]?\s*([45]\d{2})\b/i)
        || raw.match(/\bstatus(?:Code)?\s*[:=-]\s*([45]\d{2})\b/i);
    return match ? Number(match[1]) : null;
}

function explicitHttpStatus(value) {
    if (!value || typeof value !== "object") return null;
    const candidate = Number(value.status ?? value.statusCode);
    return Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : null;
}

function withHttpStatus(message, status) {
    return status ? `${message}（HTTP ${status}）` : message;
}

function matchedMessage(raw) {
    const match = MESSAGE_RULES.find(([pattern]) => pattern.test(raw));
    return match ? match[1] : "";
}

export function taskQueueErrorText(value) {
    const raw = objectMessage(value);
    const status = (raw ? httpStatus(raw) : null) ?? explicitHttpStatus(value);
    if (!raw) {
        return status && HTTP_MESSAGES.has(status) ? withHttpStatus(HTTP_MESSAGES.get(status), status) : "";
    }
    const detail = embeddedJsonMessage(raw);
    const ruleMessage = matchedMessage(detail) || matchedMessage(raw);
    if (ruleMessage) return withHttpStatus(ruleMessage, status);
    if (status && HTTP_MESSAGES.has(status)) return withHttpStatus(HTTP_MESSAGES.get(status), status);
    if (/[\u3400-\u9fff]/.test(raw)) return raw.slice(0, MAX_RAW_LENGTH);
    return `供应商返回了未识别的错误：${raw.slice(0, MAX_RAW_LENGTH)}`;
}
