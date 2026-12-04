"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowDownIcon, CheckIcon, SendHorizonalIcon, TriangleAlertIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Streamdown } from "streamdown";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { pickResult } from "./pick-result";
import { ResultTable } from "./result-table";
import { SqlToggle } from "./sql-toggle";
import { SuggestionChips } from "./suggestion-chips";

function AssistantAnswer({ message, animating }: { message: UIMessage; animating: boolean }) {
  const picked = pickResult(message.parts);
  const texts = message.parts.filter((p): p is Extract<UIMessage["parts"][number], { type: "text" }> => p.type === "text");
  return (
    <>
      {picked.failures.map((f, i) => (
        <Trace key={i}>
          <TraceLine status={picked.table ? undefined : "error"}>
            <TraceIcon>{picked.table ? <CheckIcon /> : <TriangleAlertIcon />}</TraceIcon>
            <TraceTitle>{f}</TraceTitle>
          </TraceLine>
        </Trace>
      ))}
      {texts.map((p, i) => (
        <Streamdown key={i} isAnimating={animating}>
          {p.text}
        </Streamdown>
      ))}
      {picked.table ? <ResultTable table={picked.table} /> : null}
      {picked.sql ? <SqlToggle sql={picked.sql} /> : null}
      {picked.failed && !animating ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          Nie udało się odpowiedzieć na to pytanie
        </p>
      ) : null}
    </>
  );
}

export function AnalyticsChat() {
  const [sessionId] = useState(() => crypto.randomUUID());
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/analytics/chat",
        prepareSendMessagesRequest: ({ id, messages }) => ({ body: { id, message: messages[messages.length - 1] } }),
      }),
    [],
  );
  const { messages, sendMessage, regenerate, status, error } = useChat({ id: sessionId, transport });
  const [text, setText] = useState("");

  const busy = status === "submitted" || status === "streaming";
  const canSend = !busy && text.trim().length > 0;
  const lastId = messages.at(-1)?.id;

  async function send(value: string) {
    const message = value.trim();
    if (!message || busy) return;
    setText("");
    await sendMessage({ text: message });
  }

  return (
    <section
      aria-label="Czat analityczny"
      className="flex h-[calc(100vh-180px)] min-h-[560px] flex-col gap-3 rounded-[20px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
    >
      <h1 className="text-[32px] font-bold text-brand-primary">Analityka</h1>
      {messages.length === 0 ? (
        <div className="flex-1">
          <SuggestionChips onPick={(q) => void send(q)} />
        </div>
      ) : (
        <MessageScrollerProvider>
          <MessageScroller>
            <MessageScrollerViewport>
              <MessageScrollerContent aria-busy={busy}>
                {messages.map((m) => {
                  const user = m.role === "user";
                  return (
                    <MessageScrollerItem key={m.id} scrollAnchor={user}>
                      <Message align={user ? "end" : "start"}>
                        <MessageContent>
                          <Bubble variant={user ? "default" : "muted"} align={user ? "end" : "start"} className={user ? undefined : "max-w-full"}>
                            <BubbleContent className="flex flex-col gap-3">
                              {user ? (
                                m.parts.map((p, i) =>
                                  p.type === "text" ? (
                                    <p key={i} className="whitespace-pre-wrap">
                                      {p.text}
                                    </p>
                                  ) : null,
                                )
                              ) : (
                                <AssistantAnswer message={m} animating={busy && m.id === lastId} />
                              )}
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  );
                })}
                {status === "submitted" ? (
                  <MessageScrollerItem>
                    <p className="shimmer px-3 text-sm text-muted-foreground">Agent analizuje…</p>
                  </MessageScrollerItem>
                ) : null}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton>
              <ArrowDownIcon />
              <span className="sr-only">Przewiń na dół</span>
            </MessageScrollerButton>
          </MessageScroller>
        </MessageScrollerProvider>
      )}

      {error ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          <span>Nie udało się uzyskać odpowiedzi.</span>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => void regenerate()}>
            Wyślij ponownie
          </Button>
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <InputGroup>
          <InputGroupTextarea
            aria-label="Pytanie do analityka"
            placeholder="Zadaj pytanie o dane…"
            value={text}
            disabled={busy}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(text);
              }
            }}
          />
          <InputGroupAddon align="block-end">
            <InputGroupButton type="submit" aria-label="Wyślij" variant="default" size="icon-xs" className="ml-auto" disabled={!canSend}>
              <SendHorizonalIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </section>
  );
}
