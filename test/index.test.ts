import { describe, expect, it } from "vitest";
import { commandKinds, jstDate } from "../src/index";

describe("jstDate", () => {
  it("UTC midnight is the same calendar day in JST", () => {
    expect(jstDate(new Date("2026-07-14T00:00:00Z"))).toBe("2026-07-14");
  });

  it("crosses the JST date boundary at 15:00 UTC", () => {
    expect(jstDate(new Date("2026-07-14T15:00:00Z"))).toBe("2026-07-15");
  });
});

describe("commandKinds", () => {
  it("maps /bibun to one derivative problem", () => {
    expect(commandKinds("bibun")).toEqual(["derivative"]);
  });

  it("maps /sekibun to one integral problem", () => {
    expect(commandKinds("sekibun")).toEqual(["integral"]);
  });

  it("keeps /problem as a derivative and integral pair", () => {
    expect(commandKinds("problem")).toEqual(["derivative", "integral"]);
  });

  it("rejects unknown commands", () => {
    expect(commandKinds("unknown")).toBeNull();
  });
});
