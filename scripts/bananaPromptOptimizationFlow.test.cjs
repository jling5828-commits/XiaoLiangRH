const assert = require("assert");
const fs = require("fs");
const path = require("path");

const source = fs.readFileSync(path.join(__dirname, "../src/banana/BananaShell.jsx"), "utf8");

const optimizeButtonStart = source.indexOf('className="banana-prompt-preset-btn banana-prompt-optimize-btn"');
const optimizeButtonEnd = source.indexOf("</button>", optimizeButtonStart);
const optimizeButtonSource = source.slice(optimizeButtonStart, optimizeButtonEnd);
assert.ok(optimizeButtonStart >= 0 && optimizeButtonEnd > optimizeButtonStart, "prompt optimize button must exist");
assert.doesNotMatch(optimizeButtonSource, /\bdisabled\s*=/, "prompt optimize button must remain clickable before LLM testing");

const guideFlowStart = source.indexOf("const getPromptOptimizationGuides = useCallback");
const guideFlowEnd = source.indexOf("const optimizePromptWithGuide = useCallback", guideFlowStart);
const guideFlowSource = source.slice(guideFlowStart, guideFlowEnd);
assert.match(guideFlowSource, /if\s*\(!llmReady\)[\s\S]*await\s+testLlmAction\(\)/, "prompt optimization must automatically test an unverified LLM");
assert.match(guideFlowSource, /testResult[\s\S]*\.ok/, "prompt optimization must stop when automatic LLM testing fails");

const optimizeFlowStart = guideFlowEnd;
const optimizeFlowEnd = source.indexOf("const cancelPromptOptimization = useCallback", optimizeFlowStart);
const optimizeFlowSource = source.slice(optimizeFlowStart, optimizeFlowEnd);
assert.doesNotMatch(optimizeFlowSource, /if\s*\(\s*!llmReady/, "a successful inline test must continue without stale llmReady state");
assert.ok(
    optimizeFlowSource.indexOf("promptOptimizationRef.current = operation") < optimizeFlowSource.indexOf("await readBananaPromptGuide"),
    "prompt optimization must reserve the operation before async guide reads"
);

assert.match(source, /ref=\{promptTextareaRef\}/, "the prompt textarea must expose its scroll position");
assert.match(source, /if\s*\(optimized\)\s*scrollPromptToStart\(\)/, "a successful optimization must return the prompt textarea to the start");

assert.match(source, /banana-prompt-llm-state/);
for (const label of ["测试中…", "可用 ·", "不可用"]) assert.match(source, new RegExp(label));

console.log("PASS prompt optimization auto-tests an unverified LLM and remains clickable");
console.log("PASS prompt card exposes LLM testing, success, and failure states");
