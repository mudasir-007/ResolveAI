import { describe, expect, it } from "vitest";
import { SseLineParser } from "@/api/stream";

describe("SseLineParser", () => {
  it("parses chunked SSE frames, comments, event types, and JSON payloads", () => {
    const parser = new SseLineParser();

    const first = parser.feed(
      ": keep-alive\nid: 12\nevent: agent.started\ndata: {\"agent_id\":\"AGT-BUG\",",
    );
    expect(first).toHaveLength(0);

    const second = parser.feed("\"step\":1}\n\nid: 13\nevent: llm.retry\ndata: {\"provider\":\"groq\"}\n\n");
    expect(second).toHaveLength(2);
    expect(second[0]).toMatchObject({
      id: "12",
      event: "agent.started",
      data: { agent_id: "AGT-BUG", step: 1 },
    });
    expect(second[1]).toMatchObject({
      id: "13",
      event: "llm.retry",
      data: { provider: "groq" },
    });
  });

  it("handles plain text data lines without throwing", () => {
    const parser = new SseLineParser();
    const events = parser.feed("event: ping\ndata: ok\n\n");
    expect(events).toHaveLength(1);
    expect(events[0].data).toEqual({ raw: "ok" });
  });
});
