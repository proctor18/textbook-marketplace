"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Send } from "lucide-react";

import type { Database } from "@/lib/database.types";
import { sendMessage } from "@/app/actions";

type Message = Database["public"]["Tables"]["messages"]["Row"];

function sortMessages(messages: Message[]) {
  return [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function addMessage(current: Message[], nextMessage: Message) {
  return current.some((message) => message.id === nextMessage.id)
    ? current
    : sortMessages([...current, nextMessage]);
}

function formatMessageTime(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Edmonton",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

export function MessageThread({
  conversationId,
  currentUserId,
  initialMessages
}: {
  conversationId: string;
  currentUserId: string;
  initialMessages: Message[];
}) {
  const [messages, setMessages] = useState(() => sortMessages(initialMessages));
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    let controller: AbortController | undefined;
    async function refresh() {
      if (document.hidden || controller) return;
      controller = new AbortController();
      try {
        const result = await fetch(`/api/marketplace/thread/${conversationId}`, { cache: "no-store", signal: controller.signal });
        if (!result.ok || disposed) return;
        const rows: Message[] = await result.json();
        if (!disposed) setMessages(current => rows.reduce(addMessage, current));
      } catch { /* Retry on the next interval. */ }
      finally { controller = undefined; }
    }
    const timer = window.setInterval(refresh, 4000);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      disposed = true; controller?.abort(); window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [conversationId]);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const formData = new FormData(event.currentTarget);
    const body = String(formData.get("body") ?? "").trim();

    if (!body || isSending) {
      return;
    }

    setError("");
    setIsSending(true);

    formData.set("conversationId", conversationId);
    try {
      const result = await sendMessage({ok: false, message: ""}, formData);
      if (!result.ok || !result.sent) {
        setError(result.message || "Message could not be sent.");
        return;
      }
      const data = result.sent;
      formRef.current?.reset();
      setMessages(current => addMessage(current, data));
    } catch {
      setError("Message could not be sent.");
    } finally { setIsSending(false); }

  }

  return (
    <section className="grid min-h-[620px] grid-rows-[1fr_auto] rounded-lg border border-black/10 bg-white shadow-soft">
      <div className="grid content-start gap-3 overflow-y-auto p-4">
        {messages.length > 0 ? (
          messages.map((message) => {
            const isMine = message.sender_id === currentUserId;

            return (
              <div key={message.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[78%] rounded-lg px-3 py-2 text-sm leading-6 ${isMine ? "bg-ink text-white" : "bg-black/5 text-ink"}`}>
                  <p>{message.body}</p>
                  <p className={`mt-1 text-[11px] ${isMine ? "text-white/55" : "text-ink/45"}`}>
                    {formatMessageTime(message.created_at)}
                  </p>
                </div>
              </div>
            );
          })
        ) : (
          <div className="rounded-lg border border-dashed border-black/20 p-8 text-center text-sm text-ink/60">
            Start the conversation.
          </div>
        )}
        <div ref={scrollRef} />
      </div>

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="grid gap-2 border-t border-black/10 p-3 sm:grid-cols-[1fr_auto]"
      >
        <label className="sr-only" htmlFor="message-body">
          Message
        </label>
        <textarea
          id="message-body"
          name="body"
          maxLength={2000}
          required
          rows={2}
          className="resize-none rounded-md border border-black/15 px-3 py-2 text-sm"
          placeholder="Write a message..."
        />
        <button
          disabled={isSending}
          className="inline-flex h-11 items-center justify-center gap-2 self-end rounded-md bg-moss px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Send aria-hidden className="h-4 w-4" />
          {isSending ? "Sending" : "Send"}
        </button>
        {error ? <p className="text-sm text-coral sm:col-span-2">{error}</p> : null}
      </form>
    </section>
  );
}
