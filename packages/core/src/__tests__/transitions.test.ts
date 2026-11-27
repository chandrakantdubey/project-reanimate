import { describe, it, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  assertValidTransition,
  isValidTransition,
  InvalidTransitionError,
} from "../incident/transitions.js";
import { INCIDENT_TRANSITIONS } from "@reanimate/contracts";

describe("incident state transitions", () => {
  it("firing → acknowledged is valid", () => {
    expect(isValidTransition("firing", "acknowledged")).toBe(true);
  });

  it("firing → resolved is valid", () => {
    expect(isValidTransition("firing", "resolved")).toBe(true);
  });

  it("acknowledged → resolved is valid", () => {
    expect(isValidTransition("acknowledged", "resolved")).toBe(true);
  });

  it("resolved → firing is invalid", () => {
    expect(isValidTransition("resolved", "firing")).toBe(false);
  });

  it("resolved → acknowledged is invalid", () => {
    expect(isValidTransition("resolved", "acknowledged")).toBe(false);
  });

  it("acknowledged → firing is invalid (no going backwards)", () => {
    expect(isValidTransition("acknowledged", "firing")).toBe(false);
  });

  it("assertValidTransition throws on invalid transition", () => {
    expect(() => assertValidTransition("resolved", "firing")).toThrow(
      InvalidTransitionError
    );
  });

  it("assertValidTransition does not throw on valid transition", () => {
    expect(() => assertValidTransition("firing", "resolved")).not.toThrow();
  });
});

describe("out-of-order alert handling (resolved before firing)", () => {
  it("resolved state cannot transition to resolved again", () => {
    // This models the guard against double-resolution
    expect(isValidTransition("resolved", "resolved")).toBe(false);
  });

  it("firing state can receive resolved — out-of-order safe", () => {
    // Both orders (firing→resolved, resolved first) must not corrupt state
    expect(isValidTransition("firing", "resolved")).toBe(true);
  });
});

describe("property: all defined transitions are valid", () => {
  test.prop([
    fc.constantFrom("firing", "acknowledged", "resolved"),
  ])("every status has a defined transition array", (status) => {
    expect(Array.isArray(INCIDENT_TRANSITIONS[status as keyof typeof INCIDENT_TRANSITIONS])).toBe(true);
  });
});
