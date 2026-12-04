"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type FileUIPart, type UIMessage } from "ai";
import { ArrowDownIcon, ImagePlusIcon, SendHorizonalIcon, XIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { MessageParts } from "./message-parts";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

type ProposalMeta = { kind?: string; proposalNumber?: number };
const metaOf = (m: UIMessage): ProposalMeta => (m.metadata && typeof m.metadata === "object" ? (m.metadata as ProposalMeta) : {});

function toDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function CaseChat({
  caseId,
  initialMessages,
  closed,
}: {
  caseId: string;
  initialMessages: UIMessage[];
  closed: boolean;
}) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `/api/cases/${caseId}/chat`,
        prepareSendMessagesRequest: ({ id, messages }) => ({ body: { id, message: messages[messages.length - 1] } }),
      }),
    [caseId],
  );
  const { messages, sendMessage, regenerate, status, error } = useChat({ id: caseId, messages: initialMessages, transport });

  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const busy = status === "submitted" || status === "streaming";
  const disabled = closed || busy;
  const canSend = !disabled && (text.trim().length > 0 || file !== null);

  async function submit() {
    if (!canSend) return;
    const files: FileUIPart[] = [];
    if (file) {
      files.push({ type: "file", mediaType: file.type, filename: file.name, url: await toDataUrl(file) });
    }
    const message = text.trim();
    setText("");
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
    await sendMessage(files.length ? { text: message, files } : { text: message });
  }

  function pickFile(f: File | undefined) {
    setFileError(null);
    if (!f) return;
    if (!ACCEPTED_TYPES.includes(f.type)) {
      setFileError("Dozwolone formaty zdjęcia: JPEG, PNG lub WebP");
      return;
    }
    if (f.size > MAX_PHOTO_BYTES) {
      setFileError("Zdjęcie może mieć maksymalnie 10 MB");
      return;
    }
    setFile(f);
  }

  const lastId = messages.at(-1)?.id;

  return (
    <section
      aria-label="Czat ze sprawą"
      className="flex h-[calc(100vh-180px)] min-h-[560px] flex-col gap-3 rounded-[20px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
    >
      <h2 className="text-xl font-bold text-brand-primary">Czat ze sprawą</h2>
      <MessageScrollerProvider>
        <MessageScroller>
          <MessageScrollerViewport>
            <MessageScrollerContent aria-busy={busy}>
              {messages.map((m) => {
                const meta = metaOf(m);
                const isProposal = m.role === "assistant" && meta.kind === "proposal";
                const user = m.role === "user";
                return (
                  <MessageScrollerItem key={m.id} scrollAnchor={user}>
                    <Message align={user ? "end" : "start"}>
                      <MessageContent>
                        {isProposal ? (
                          <p className="px-3 text-xs font-semibold text-brand-primary">Propozycja decyzji #{meta.proposalNumber ?? 1}</p>
                        ) : null}
                        <Bubble variant={user ? "default" : "muted"} align={user ? "end" : "start"} className={user ? undefined : "max-w-full"}>
                          <BubbleContent className="flex flex-col gap-2">
                            <MessageParts message={m} animating={busy && m.id === lastId && !user} />
                          </BubbleContent>
                        </Bubble>
                        {isProposal ? <MessageFooter>Propozycja agenta</MessageFooter> : null}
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

      {error ? (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          <span>Nie udało się uzyskać odpowiedzi.</span>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => void regenerate()}>
            Wyślij ponownie
          </Button>
        </div>
      ) : null}
      {fileError ? (
        <p role="alert" className="text-sm text-destructive">
          {fileError}
        </p>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <InputGroup>
          {file ? (
            <InputGroupAddon align="block-start">
              <Attachment size="sm">
                <AttachmentMedia>
                  <ImagePlusIcon />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle>{file.name}</AttachmentTitle>
                </AttachmentContent>
                <AttachmentActions>
                  <AttachmentAction
                    type="button"
                    aria-label="Usuń zdjęcie"
                    onClick={() => {
                      setFile(null);
                      if (fileInput.current) fileInput.current.value = "";
                    }}
                  >
                    <XIcon />
                  </AttachmentAction>
                </AttachmentActions>
              </Attachment>
            </InputGroupAddon>
          ) : null}
          <InputGroupTextarea
            aria-label="Wiadomość do agenta"
            placeholder={closed ? "Sprawa jest zamknięta – czat tylko do odczytu" : "Napisz do agenta…"}
            value={text}
            disabled={disabled}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <InputGroupAddon align="block-end">
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              data-testid="chat-file-input"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
            <InputGroupButton aria-label="Dodaj zdjęcie" size="icon-xs" disabled={disabled || file !== null} onClick={() => fileInput.current?.click()}>
              <ImagePlusIcon />
            </InputGroupButton>
            <InputGroupButton type="submit" aria-label="Wyślij" variant="default" size="icon-xs" className="ml-auto" disabled={!canSend}>
              <SendHorizonalIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </section>
  );
}
