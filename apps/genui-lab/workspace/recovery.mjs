import { guidance } from "../../workspace/provider-errors.mjs";
export function describeFailure(request, generation) {
  const attempt = request.attempts.at(-1);
  const detail = attempt?.diagnostic || "";
  if (request.status === "conflict")
    return ["Artifact changed", "Start a new refinement from its current values."];
  if (request.status === "interrupted")
    return ["Request interrupted", "The server restarted before the result was saved. The provider may have processed the request."];
  if (generation?.providerError && Object.hasOwn(guidance, generation.providerError)) return guidance[generation.providerError];
  if (generation?.status === "truncated" || detail === "Incomplete output: length")
    return ["Output cut short", "The model stopped before finishing. Ask for a concise, complete response."];
  if (generation?.status === "refused")
    return ["Provider declined the request", "Review the request before submitting a revision."];
  if (detail === "Set OPENAI_API_KEY in the local backend environment")
    return ["Provider key missing", "Set OPENAI_API_KEY in the local server environment and restart the server before retrying."];
  if (!generation?.raw)
    return ["Provider request failed", "Check the connection and provider access before retrying."];
  if (detail === "Static expansion budget")
    return ["Calculation too complex", "The formula exceeded the safety limit. Simplify repeated calculations and leave formatting to the display."];
  switch (attempt.category) {
    case "envelope": return ["Unreadable response", "Request a complete response in the supported format."];
    case "evaluation": return ["Preview failed", "Check calculations, input ranges and boundary cases."];
    case "revision": return ["Incompatible revision", "This revision must keep existing controls, labels, ranges and options. Review conflicting instructions before sending."];
    default: return ["Artifact rejected", "Ask for simpler expressions and supported controls."];
  }
}

export function recoveryText(request, generation) {
  if (request.attempts.at(-1)?.category === "revision") return request.prompt;
  if (!generation?.raw && generation?.status !== "truncated") return request.prompt;
  const advice = request.refinement
    ? "Keep all requirements. Use simple calculations and let the built-in display handle formatting."
    : "Keep all requirements and the requested format. Give a concise, complete response.";
  return request.prompt + "\n\n" + advice;
}
