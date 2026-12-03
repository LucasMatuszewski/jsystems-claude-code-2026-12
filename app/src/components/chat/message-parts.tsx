"use client";

import type { UIMessage } from "ai";
import { CheckIcon, ImageIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { Streamdown } from "streamdown";
import { Attachment, AttachmentContent, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";

type Part = UIMessage["parts"][number];

const PHOTO_MARKER = /^\[Zdjęcie dodane: [^\]]+\]$/;

const TOOL_SUMMARIES: Record<string, (input: Record<string, unknown>) => string> = {
  "tool-lookupOrder": (i) => (i.orderId != null ? `zamówienie #${String(i.orderId)}` : "zamówienie"),
  "tool-lookupComplaintHistory": (i) =>
    i.customerId != null
      ? `historię reklamacji klienta #${String(i.customerId)}`
      : i.orderId != null
        ? `historię reklamacji klienta zamówienia #${String(i.orderId)}`
        : "historię reklamacji klienta",
  "tool-searchProductCards": (i) => (typeof i.query === "string" && i.query ? `karty produktów: ${i.query}` : "karty produktów"),
};

function toolSummary(type: string, input: unknown): string {
  const fn = TOOL_SUMMARIES[type];
  const obj = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return fn ? fn(obj) : "dane sprawy";
}

type ToolPart = { type: string; state: string; input?: unknown; output?: unknown; errorText?: string };

function ToolTrace({ part }: { part: ToolPart }) {
  const summary = toolSummary(part.type, part.input);
  if (part.state === "output-error") {
    return (
      <Trace>
        <TraceLine status="error">
          <TraceIcon>
            <TriangleAlertIcon />
          </TraceIcon>
          <TraceTitle>Nie udało się sprawdzić: {summary}{part.errorText ? ` (${part.errorText})` : ""}</TraceTitle>
        </TraceLine>
      </Trace>
    );
  }
  if (part.state !== "output-available") {
    return (
      <Trace>
        <TraceLine status="running">
          <TraceIcon>
            <SearchIcon />
          </TraceIcon>
          <TraceTitle>Sprawdzam: {summary}…</TraceTitle>
        </TraceLine>
      </Trace>
    );
  }
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <CheckIcon />
            </TraceIcon>
            <TraceTitle>Sprawdzono: {summary}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>{JSON.stringify(part.output, null, 2)}</CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function FileChip({ part }: { part: Extract<Part, { type: "file" }> }) {
  const isImage = part.mediaType.startsWith("image/");
  return (
    <a href={part.url} target="_blank" rel="noreferrer" className="w-fit">
      <Attachment size="sm">
        <AttachmentMedia variant={isImage ? "image" : "icon"}>
          {isImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={part.url} alt={part.filename ?? "Zdjęcie dołączone do wiadomości"} />
          ) : (
            <ImageIcon />
          )}
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>{part.filename ?? "Zdjęcie"}</AttachmentTitle>
        </AttachmentContent>
      </Attachment>
    </a>
  );
}

/** Maps AI SDK UI message parts to components (ADR-004 section 3.4). Reasoning parts are never rendered. */
export function MessageParts({
  message,
  animating,
}: {
  message: UIMessage;
  animating: boolean;
}) {
  return (
    <>
      {message.parts.map((part, i) => {
        const key = `${message.id}-${i}`;
        if (part.type === "text") {
          if (message.role === "user") {
            if (PHOTO_MARKER.test(part.text.trim())) return null;
            return (
              <p key={key} className="whitespace-pre-wrap">
                {part.text}
              </p>
            );
          }
          return (
            <Streamdown key={key} isAnimating={animating}>
              {part.text}
            </Streamdown>
          );
        }
        if (part.type === "file") return <FileChip key={key} part={part} />;
        if (part.type.startsWith("tool-")) return <ToolTrace key={key} part={part as unknown as ToolPart} />;
        return null;
      })}
    </>
  );
}

