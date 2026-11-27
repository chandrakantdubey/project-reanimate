import type { IncidentStatus } from "@reanimate/contracts";
import { INCIDENT_TRANSITIONS } from "@reanimate/contracts";

export class InvalidTransitionError extends Error {
  constructor(from: IncidentStatus, to: IncidentStatus) {
    super(`Invalid incident transition: ${from} → ${to}`);
    this.name = "InvalidTransitionError";
  }
}

/**
 * Validate an incident state transition.
 * Throws InvalidTransitionError if the transition is not allowed.
 */
export function assertValidTransition(
  from: IncidentStatus,
  to: IncidentStatus
): void {
  const allowed = INCIDENT_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new InvalidTransitionError(from, to);
  }
}

/**
 * Returns whether a transition is valid without throwing.
 */
export function isValidTransition(
  from: IncidentStatus,
  to: IncidentStatus
): boolean {
  const allowed = INCIDENT_TRANSITIONS[from] ?? [];
  return allowed.includes(to);
}
