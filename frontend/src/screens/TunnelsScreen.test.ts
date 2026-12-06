import { describe, expect, it } from "vitest";
import { endpointOf } from "./TunnelsScreen";

describe("endpointOf", () => {
  it("turns a printed URL into the host:port a forward listens for", () => {
    expect(endpointOf("http://localhost:3010/")).toBe("localhost:3010");
    expect(endpointOf("https://127.0.0.1/app")).toBe("127.0.0.1:443");
    expect(endpointOf("http://[::1]:8080")).toBe("[::1]:8080");
  });
  it("passes other endpoints through", () => {
    expect(endpointOf("127.0.0.1:5432")).toBe("127.0.0.1:5432");
  });
});
