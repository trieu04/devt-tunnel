import { describe, expect, it } from "vitest";
import { joinJumps, parseHostPort, splitEndpoint, splitJumps } from "./endpoints";

describe("parseHostPort", () => {
  it("moves a typed or pasted port out of the host", () => {
    expect(parseHostPort("db:")).toEqual({ host: "db", port: "" });
    expect(parseHostPort("db.internal:5432")).toEqual({ host: "db.internal", port: "5432" });
    expect(parseHostPort("[::1]:8080")).toEqual({ host: "[::1]", port: "8080" });
    expect(parseHostPort("http://localhost:3000/app")).toEqual({ host: "localhost", port: "3000" });
    expect(parseHostPort("https://example.com")).toEqual({ host: "example.com", port: "443" });
  });
  it("leaves plain hosts and bare IPv6 addresses alone", () => {
    expect(parseHostPort("localhost")).toBeNull();
    expect(parseHostPort("::1")).toBeNull();
    expect(parseHostPort("db:abc")).toBeNull();
  });
});

describe("splitEndpoint", () => {
  it("keeps an empty port empty", () => {
    expect(splitEndpoint("localhost:")).toEqual(["localhost", ""]);
    expect(splitEndpoint("[::1]:")).toEqual(["[::1]", ""]);
  });
});

describe("jumps", () => {
  it("round-trips ProxyJump hops", () => {
    expect(splitJumps("bastion, deploy@inner:2222")).toEqual(["bastion", "deploy@inner:2222"]);
    expect(splitJumps("none")).toEqual([]);
    expect(joinJumps(["bastion", " ", "inner"])).toBe("bastion,inner");
  });
});
