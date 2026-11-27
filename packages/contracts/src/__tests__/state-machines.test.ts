import { describe, it, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { INCIDENT_TRANSITIONS, IncidentStatus } from "../incident.js";
import { INVESTIGATION_TERMINAL_STATES } from "../investigation.js";
import { PROPOSAL_TERMINAL_STATES } from "../proposal.js";

describe("incident state machine", () => {
  it("allows firing → acknowledged → resolved", () => {
    expect(INCIDENT_TRANSITIONS.firing).toContain("acknowledged");
    expect(INCIDENT_TRANSITIONS.acknowledged).toContain("resolved");
  });

  it("allows firing → resolved (direct)", () => {
    expect(INCIDENT_TRANSITIONS.firing).toContain("resolved");
  });

  it("resolved is terminal", () => {
    expect(INCIDENT_TRANSITIONS.resolved).toHaveLength(0);
  });

  test.prop([fc.constantFrom("firing", "acknowledged", "resolved")])(
    "every state has a defined transition list",
    (state) => {
      expect(Array.isArray(INCIDENT_TRANSITIONS[state as IncidentStatus])).toBe(true);
    }
  );
});

describe("investigation states", () => {
  it("terminal states are the expected three", () => {
    expect([...INVESTIGATION_TERMINAL_STATES].sort()).toEqual(
      ["failed", "hypothesis_ready", "insufficient_evidence"].sort()
    );
  });
});

describe("proposal states", () => {
  it("terminal states are the expected three", () => {
    expect([...PROPOSAL_TERMINAL_STATES].sort()).toEqual(
      ["pr_opened", "rejected", "stale"].sort()
    );
  });
});
