export const compact = "Keep all requirements. Use short numeric expressions and shallow named intermediates. Each reference expands again, so avoid branching chains and unused declarations. Keep calculation separate from display. Table displays numeric scores to two decimals automatically. Pass unrounded values, use @Sort for ordering and guard zero divisors. Return the complete response.";

// Retain the original compact arm above for reproducible pilot comparisons.
export const conditional = "Respect the requested response format. For text-only answers use only text blocks. Only when generating a UI block, apply this guidance: " + compact;
