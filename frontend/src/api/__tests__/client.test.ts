import { describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { apiFetch } from "@/api/client";
import { useAuthStore } from "@/stores/auth";
import { server } from "@/test/msw/server";
import { ApiError } from "@/types/api";

describe("apiFetch client & error handling", () => {
  it("attaches Authorization Bearer token and parses 503 AI_PROVIDER_UNAVAILABLE", async () => {
    let seenAuth = "";
    useAuthStore.getState().setToken("my-secret-jwt");

    server.use(
      http.post("*/api/v1/cases", ({ request }) => {
        seenAuth = request.headers.get("authorization") ?? "";
        return HttpResponse.json(
          {
            detail: {
              code: "AI_PROVIDER_UNAVAILABLE",
              message: "All configured LLM providers failed.",
              trace_id: "trace-503-xyz",
            },
          },
          { status: 503 },
        );
      }),
    );

    await expect(
      apiFetch("/cases", { method: "POST", body: { description: "test" } }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      code: "AI_PROVIDER_UNAVAILABLE",
      traceId: "trace-503-xyz",
    });
    expect(seenAuth).toBe("Bearer my-secret-jwt");
  });

  it("returns friendly 403 error without crashing", async () => {
    useAuthStore.getState().setToken("reporter-token");
    server.use(
      http.post("*/api/v1/approvals/123/decide", () =>
        HttpResponse.json({ detail: "Insufficient role for approval" }, { status: 403 }),
      ),
    );

    try {
      await apiFetch("/approvals/123/decide", {
        method: "POST",
        body: { decision: "APPROVED", comment: "try" },
      });
      expect.unreachable("Should have thrown ApiError");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(403);
      expect((err as ApiError).message).toContain("Insufficient role");
    }
  });
});
