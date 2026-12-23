import { describe, expect, it } from "vitest";
import { Agent } from "@openai/agents";

describe("SDK smoke test", () => {
  it("creates an Agent with the given name", () => {
    const agent = new Agent({
      name: "engine-smoke-agent",
      instructions: "You are a smoke test agent.",
    });

    expect(agent.name).toBe("engine-smoke-agent");
  });
});
