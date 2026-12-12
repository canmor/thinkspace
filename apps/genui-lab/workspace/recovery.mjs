export function describeFailure(request, generation) {
  const attempt = request.attempts.at(-1);
  const detail = attempt?.diagnostic || "";
  if (request.status === "conflict")
    return ["Artifact changed", "Start a new refinement from its current values."];
  if (request.status === "interrupted")
    return ["Request interrupted", "The server restarted. Retrying may incur another provider charge."];
  if (generation?.status === "truncated" || detail === "Incomplete output: length")
    return ["Output cut short", "The model stopped before finishing. Ask for a concise, complete response."];
  if (generation?.status === "refused")
    return ["Provider declined the request", "Review the request before submitting a revision."];
  if (!generation?.raw)
    return ["Provider request failed", "Check the connection and provider access before retrying."];
  if (detail === "Static expansion budget")
    return ["Calculation too complex", "The formula exceeded the safety limit. Simplify repeated calculations and leave formatting to the display."];
  switch (attempt.category) {
    case "envelope": return ["Unreadable response", "Request a complete response in the supported format."];
    case "evaluation": return ["Preview failed", "Check calculations, input ranges and boundary cases."];
    case "revision": return ["Incompatible revision", "Keep existing controls, labels, ranges and options."];
    default: return ["Artifact rejected", "Ask for simpler expressions and supported controls."];
  }
}

export function recoveryText(request, generation) {
  if (request.attempts.at(-1)?.category === "revision")
    return request.prompt + "\n\nPreserve existing controls exactly. Explain any incompatible change separately.";
  if (!generation?.raw && generation?.status !== "truncated") return request.prompt;
  return request.prompt + "\n\nKeep every requirement. Use a compact, complete interface with simple calculations. Let the built-in display handle formatting.";
}
