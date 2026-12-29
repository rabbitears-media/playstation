import { describe, expect, it } from "vitest";
import { findServer } from "./server";
import { BASE, health, json, testModel, FakeServer } from "./test-server";
import { API_VERSION, APP_VERSION } from "./version";

describe("Model's requests", () => {
  it("name this client, the server release it is built for and its own version", async () => {
    const heard: Headers[] = [];
    const server = new FakeServer().on("GET /health", health).on("GET /me", json({}));
    const model = testModel(server, "tok");
    model.platform.fetch = (req) => {
      heard.push(req.headers);
      return server.fetch(req);
    };
    await model.api.GET("/me");
    await model.mismatch(BASE);
    await findServer(BASE, model.fetch);
    expect(heard).toHaveLength(3);
    for (const h of heard) {
      expect(h.get("X-Client-Name")).toBe("playstation");
      expect(h.get("X-Client-Api-Version")).toBe(API_VERSION);
    }
    expect(heard[0].get("X-Client-Version")).toBe(APP_VERSION);
  });
});
