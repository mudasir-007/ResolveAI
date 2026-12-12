import { env } from "@/lib/env";
import { getAccessToken, useAuthStore } from "@/stores/auth";
import type { SseEventEnvelope } from "@/types/api";

export type StreamConnectionState = "idle" | "connecting" | "open" | "reconnecting" | "closed" | "error";

export class SseLineParser {
  private buffer = "";
  private currentId: string | undefined;
  private currentEvent = "message";
  private dataLines: string[] = [];

  feed(chunk: string): SseEventEnvelope[] {
    const normalized = chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    this.buffer += normalized;
    const events: SseEventEnvelope[] = [];

    let newlineIndex = this.buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      const line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);

      if (line === "") {
        const flushed = this.flushEvent();
        if (flushed) events.push(flushed);
      } else if (!line.startsWith(":")) {
        const colonIdx = line.indexOf(":");
        const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
        let value = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
        if (value.startsWith(" ")) value = value.slice(1);

        if (field === "id") {
          this.currentId = value;
        } else if (field === "event") {
          this.currentEvent = value || "message";
        } else if (field === "data") {
          this.dataLines.push(value);
        }
      }
      newlineIndex = this.buffer.indexOf("\n");
    }

    return events;
  }

  private flushEvent(): SseEventEnvelope | null {
    if (this.dataLines.length === 0 && !this.currentId && this.currentEvent === "message") {
      return null;
    }
    const rawData = this.dataLines.join("\n");
    let parsedData: Record<string, unknown> = {};
    if (rawData) {
      try {
        const candidate = JSON.parse(rawData) as unknown;
        if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
          parsedData = candidate as Record<string, unknown>;
        } else {
          parsedData = { value: candidate };
        }
      } catch {
        parsedData = { raw: rawData };
      }
    }

    const evt: SseEventEnvelope = {
      id: this.currentId,
      event: this.currentEvent,
      data: parsedData,
      receivedAt: Date.now(),
    };

    this.currentEvent = "message";
    this.dataLines = [];
    return evt;
  }
}

export interface StreamSubscriptionOptions {
  caseId: string;
  signal: AbortSignal;
  lastEventId?: string;
  onEvent: (event: SseEventEnvelope) => void;
  onStateChange: (state: StreamConnectionState) => void;
  onError?: (err: Error) => void;
}

export async function connectCaseStream(opts: StreamSubscriptionOptions): Promise<void> {
  let lastEventId = opts.lastEventId;
  let retryDelayMs = 1000;
  let firstAttempt = true;

  while (!opts.signal.aborted) {
    opts.onStateChange(firstAttempt ? "connecting" : "reconnecting");
    firstAttempt = false;

    const token = getAccessToken();
    const headers: Record<string, string> = {
      Accept: "text/event-stream",
      "Cache-Control": "no-cache",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (lastEventId) {
      headers["Last-Event-ID"] = lastEventId;
    }

    const base = env.apiBase.replace(/\/+$/, "");
    const url = `${base}/cases/${encodeURIComponent(opts.caseId)}/stream`;

    try {
      const response = await fetch(url, {
        method: "GET",
        headers,
        signal: opts.signal,
      });

      if (response.status === 401) {
        useAuthStore.getState().clearSession();
        opts.onStateChange("error");
        return;
      }

      if (response.status === 403 || response.status === 404) {
        opts.onStateChange("error");
        opts.onError?.(new Error(`Stream unavailable (${response.status})`));
        return;
      }

      if (!response.ok || !response.body) {
        throw new Error(`Stream request failed (${response.status})`);
      }

      opts.onStateChange("open");
      retryDelayMs = 1000;

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      const parser = new SseLineParser();

      while (!opts.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        const events = parser.feed(text);
        for (const evt of events) {
          if (evt.id) lastEventId = evt.id;
          opts.onEvent(evt);
        }
      }
    } catch (err) {
      if (opts.signal.aborted) {
        opts.onStateChange("closed");
        return;
      }
      opts.onError?.(err instanceof Error ? err : new Error("SSE stream error"));
    }

    if (opts.signal.aborted) break;

    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, retryDelayMs);
      opts.signal.addEventListener(
        "abort",
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
    retryDelayMs = Math.min(retryDelayMs * 2, 15000);
  }

  opts.onStateChange("closed");
}
