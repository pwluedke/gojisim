import { afterEach, describe, expect, it } from "vitest";
import { activityToken, setActivityToken, socketAuth } from "./activitySession";

afterEach(() => setActivityToken(null));

describe("#601: the Activity's session token", () => {
  it("is empty outside an Activity: the handshake sends no auth (the cookie decides)", () => {
    expect(activityToken()).toBeNull();
    expect(socketAuth()).toEqual({});
  });

  it("once set, rides head to head's handshake", () => {
    setActivityToken("1.abc.sig");
    expect(socketAuth()).toEqual({ token: "1.abc.sig" });
  });
});
