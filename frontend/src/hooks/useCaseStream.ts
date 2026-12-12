import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { caseKeys } from "@/api/cases";
import { connectCaseStream, type StreamConnectionState } from "@/api/stream";
import { useUiStore } from "@/stores/ui";
import type { SseEventEnvelope } from "@/types/api";

const MAX_EVENTS = 250;

export function useCaseStream(caseId: string | undefined) {
  const [events, setEvents] = useState<SseEventEnvelope[]>([]);
  const [connectionState, setConnectionState] = useState<StreamConnectionState>("idle");
  const [paused, setPausedState] = useState(false);
  const [activeAgent, setActiveAgent] = useState<string | null>(null);
  const pausedRef = useRef(false);
  const lastEventIdRef = useRef<string | undefined>(undefined);
  const queryClient = useQueryClient();
  const pushNotification = useUiStore((s) => s.pushNotification);

  const setPaused = useCallback((next: boolean) => {
    pausedRef.current = next;
    setPausedState(next);
  }, []);

  const clearEvents = useCallback(() => {
    setEvents([]);
  }, []);

  useEffect(() => {
    if (!caseId) {
      return;
    }

    lastEventIdRef.current = undefined;
    const controller = new AbortController();

    void connectCaseStream({
      caseId,
      signal: controller.signal,
      onStateChange: (state) => {
        setConnectionState(state);
      },
      onEvent: (evt) => {
        if (evt.id) {
          lastEventIdRef.current = evt.id;
        }
        if (!pausedRef.current) {
          setEvents((prev) => [...prev.slice(-(MAX_EVENTS - 1)), evt]);
        }

        const data = evt.data;
        if (evt.event === "agent.started") {
          const agent = typeof data.agent_id === "string" ? data.agent_id : "Agent";
          setActiveAgent(agent);
        } else if (evt.event === "turn.completed") {
          setActiveAgent(null);
          void queryClient.invalidateQueries({ queryKey: caseKeys.detail(caseId) });
          void queryClient.invalidateQueries({ queryKey: caseKeys.investigations(caseId) });
          void queryClient.invalidateQueries({ queryKey: caseKeys.prd(caseId) });
        } else if (evt.event === "approval.requested") {
          pushNotification({
            title: "Human approval requested",
            description:
              typeof data.action_type === "string"
                ? `${data.action_type} requires sign-off.`
                : "An approval gate is waiting.",
            caseId,
            tone: "warning",
          });
          void queryClient.invalidateQueries({ queryKey: ["approvals"] });
        } else if (evt.event === "conflict.detected") {
          pushNotification({
            title: "PRD conflict detected",
            description: "Stakeholder requirements conflict requires PM mediation.",
            caseId,
            tone: "warning",
          });
        } else if (
          evt.event === "llm.all_providers_failed" ||
          evt.event === "llm.all_embedding_providers_failed"
        ) {
          setActiveAgent(null);
          pushNotification({
            title: "AI providers unavailable",
            description: "All configured AI providers failed during execution.",
            caseId,
            tone: "danger",
          });
        }
      },
    });

    return () => {
      controller.abort();
      setEvents([]);
      setActiveAgent(null);
    };
  }, [caseId, pushNotification, queryClient]);

  return {
    events,
    connectionState: caseId ? connectionState : "idle",
    paused,
    setPaused,
    clearEvents,
    activeAgent,
  };
}
