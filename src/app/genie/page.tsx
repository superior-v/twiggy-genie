"use client";

// The Genie chat page.
//
// Left: the conversation. Each assistant reply shows what Genie did (the tool
// trace), what it said, and cards for an order summary or a placed order.
// Right: the profile that is enforced and the real cart, read from the API.

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { OrderSummaryCard, OrderTracker } from "@/components/genie/order-cards";
import { RichText } from "@/components/genie/rich-text";
import { SidePanel } from "@/components/genie/side-panel";
import { ToolTrace } from "@/components/genie/tool-trace";
import { basketText, refusal, rupees, type Cart, type Order, type Preferences, type Preview, type Suggestions, type ToolCall } from "@/components/genie/types";
import { awaitingAnswer, tidyForModel, type ChatMessage } from "@/genie/history";
import type { TurnUsage } from "@/genie/usage";
import { api, type Profile } from "@/lib/api-client";

const transport = new DefaultChatTransport({ api: "/api/genie" });

const savedChatKey = (userId: string) => `twiggy-genie-chat:${userId}`;

function suggestionsFor(user: Profile): string[] {
  return [
    "Something spicy under ₹300 that arrives in 30 minutes",
    user.diet === "nonveg" ? "Chicken biryani for two" : "A light lunch for one",
    "Kuch meetha khana hai",
    "What's in my cart?",
  ];
}

/** The tool calls in one message part, in the small shape the cards and trace use. */
function toolCallOf(part: UIMessage["parts"][number]): ToolCall | null {
  if (part.type !== "dynamic-tool") return null;
  return {
    toolCallId: part.toolCallId,
    toolName: part.toolName,
    state: part.state,
    input: part.input,
    output: "output" in part ? part.output : undefined,
    errorText: "errorText" in part ? part.errorText : undefined,
  };
}

export default function GeniePage() {
  const router = useRouter();
  const [user, setUser] = useState<Profile | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [memory, setMemory] = useState<Preferences | null>(null); // from past orders
  const [ideas, setIdeas] = useState<Suggestions | null>(null); // dishes that suit the time of day
  const [input, setInput] = useState("");
  const chatKey = useRef<string | null>(null); // where this user's conversation is saved in the browser
  const bottom = useRef<HTMLDivElement>(null);

  // The cart and the memory both change when an order is placed, so they are read together.
  const refreshCart = useCallback(async () => {
    const [cartResult, memoryResult] = await Promise.all([api<Cart>("/api/cart"), api<Preferences>("/api/preferences")]);
    if (cartResult.ok) setCart(cartResult.data);
    if (memoryResult.ok) setMemory(memoryResult.data);
  }, []);

  const { messages, sendMessage, setMessages, status, error, stop, clearError } = useChat({
    transport,
    // After every finished turn: save the conversation and re-read the real cart.
    onFinish: ({ messages: conversation }) => {
      if (chatKey.current) localStorage.setItem(chatKey.current, JSON.stringify(conversation));
      void refreshCart();
    },
  });
  const busy = status === "submitted" || status === "streaming";

  // Who is signed in? Not signed in: go to the login page.
  // Signed in: bring back their last conversation and load their cart.
  useEffect(() => {
    api<{ user: Profile }>("/api/me").then((result) => {
      if (!result.ok) {
        router.replace("/login");
        return;
      }
      const signedIn = result.data.user;
      chatKey.current = savedChatKey(signedIn.id);
      try {
        const saved = JSON.parse(localStorage.getItem(chatKey.current) ?? "[]") as UIMessage[];
        if (Array.isArray(saved) && saved.length > 0) setMessages(saved);
      } catch {
        // A damaged saved chat is not worth an error: start fresh.
      }
      setUser(signedIn);
      void refreshCart();
      void api<Suggestions>("/api/suggestions").then((reply) => reply.ok && setIdeas(reply.data));
    });
  }, [router, setMessages, refreshCart]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    clearError();
    setInput("");
    void sendMessage({ text: message });
  }

  function newChat() {
    setMessages([]);
    clearError();
    if (chatKey.current) localStorage.removeItem(chatKey.current);
  }

  async function emptyCart() {
    const result = await api<Cart>("/api/cart", { method: "DELETE" });
    if (result.ok) setCart(result.data);
  }

  if (!user) return <p className="text-sm text-stone-500">Loading…</p>;

  // Which order summary is still waiting for an answer? Worked out from the tool results, like the server does.
  const waiting = busy ? null : awaitingAnswer(messages as ChatMessage[]);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <section className="card flex h-[calc(100dvh-8.5rem)] min-h-[30rem] flex-col p-0">
        <header className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
          <div>
            <h1 className="font-semibold">Genie</h1>
            <p className="text-xs text-stone-500">Orders food for you. Nothing is placed without your yes.</p>
          </div>
          <button type="button" className="btn btn-quiet" onClick={newChat} disabled={busy || messages.length === 0}>
            New chat
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4" aria-live="polite">
          {messages.length === 0 ? (
            <div className="flex min-h-full flex-col items-start justify-center gap-4">
              <div>
                <p className="text-lg font-semibold">Hi {user.name.split(" ")[0]}, what do you feel like eating?</p>
                <p className="mt-1 text-sm text-stone-600">
                  Tell me in your own words, in English or Hinglish. I search, fill your cart and show you the order
                  before anything is placed.
                </p>
              </div>
              {memory?.usual && (
                <button
                  type="button"
                  className="w-full max-w-md cursor-pointer rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-left hover:border-orange-400"
                  onClick={() => send("My usual, please")}
                >
                  <span className="text-xs font-semibold tracking-wide text-orange-800 uppercase">Your usual</span>
                  <span className="mt-0.5 block text-sm font-medium">
                    {basketText(memory.usual)} from {memory.usual.restaurant_name}
                  </span>
                  <span className="block text-xs text-stone-600">
                    {rupees(memory.usual.total)} · ordered {memory.usual.times_ordered} times
                    {memory.usual.can_order_now ? "" : " · not available right now"}
                  </span>
                </button>
              )}
              {ideas && ideas.suggestions.length > 0 && (
                <div className="w-full">
                  <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">
                    {ideas.suggestions.some((dish) => dish.suits_the_time) ? `${ideas.meal.label} ideas` : "Ideas for you"} · {ideas.local_time}
                  </p>
                  <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
                    {ideas.suggestions.map((dish) => (
                      <button
                        key={dish.dish_id}
                        type="button"
                        className="cursor-pointer rounded-xl border border-stone-200 bg-white px-3 py-2 text-left hover:border-orange-400"
                        onClick={() => send(`I'd like ${dish.name} from ${dish.restaurant_name}`)}
                      >
                        <span className="block text-sm font-medium">{dish.name}</span>
                        <span className="block text-xs text-stone-600">{dish.restaurant_name}</span>
                        <span className="block text-xs text-stone-500">
                          {rupees(dish.price)} · about {dish.eta_minutes} min
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {memory?.last_order && !memory.usual && (
                  <button type="button" className="chip" onClick={() => send("Same as last time")}>
                    Same as last time
                  </button>
                )}
                {suggestionsFor(user).map((suggestion) => (
                  <button key={suggestion} type="button" className="chip" onClick={() => send(suggestion)}>
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {messages.map((message) =>
                message.role === "user" ? (
                  <div key={message.id} className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-orange-600 px-3.5 py-2 text-sm text-white">
                    {message.parts.map((part, index) => (part.type === "text" ? <span key={index}>{part.text}</span> : null))}
                  </div>
                ) : (
                  <div key={message.id} className="flex max-w-[92%] flex-col gap-2 self-start text-sm">
                    {message.parts.map((part, index) => {
                      if (part.type === "text") {
                        return part.text.trim() ? (
                          <div key={index} className="rounded-2xl rounded-bl-md border border-stone-200 bg-white px-3.5 py-2.5">
                            <RichText text={part.text} />
                          </div>
                        ) : null;
                      }
                      const call = toolCallOf(part);
                      if (!call) return null;
                      const succeeded = call.state === "output-available" && !refusal(call);
                      const preview = succeeded && call.toolName === "preview_order" ? (call.output as Preview) : null;
                      const order = succeeded && call.toolName === "place_order" ? (call.output as Order) : null;
                      const current = preview && preview.confirmation_id === waiting?.confirmationId;
                      return (
                        <div key={call.toolCallId} className="flex flex-col gap-2">
                          <ToolTrace call={call} />
                          {preview && (
                            <OrderSummaryCard
                              preview={preview}
                              secondAsk={current ? (waiting?.secondAsk ? "again" : "open") : "closed"}
                              onAnswer={send}
                            />
                          )}
                          {order && <OrderTracker initial={order} />}
                        </div>
                      );
                    })}
                    <UsageLine usage={message.metadata as TurnUsage | undefined} />
                  </div>
                ),
              )}
              {status === "submitted" && (
                <p className="self-start rounded-2xl rounded-bl-md border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-500">
                  Genie is thinking…
                </p>
              )}
              {error && (
                <div className="notice-error flex items-center justify-between gap-3">
                  <span>Genie could not answer just now. The free AI model may be busy.</span>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    onClick={() => {
                      clearError();
                      // Send the conversation again. What Genie already did in the failed turn goes
                      // with it, so it carries on instead of starting over; its half-written
                      // sentence is dropped first.
                      setMessages((current) => tidyForModel(current as ChatMessage[]) as UIMessage[]);
                      void sendMessage();
                    }}
                  >
                    Try again
                  </button>
                </div>
              )}
            </div>
          )}
          <div ref={bottom} />
        </div>

        <form
          className="flex gap-2 border-t border-stone-200 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            send(input);
          }}
        >
          <input
            className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-base outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/20"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Ask for food, change the cart, or say yes to an order"
            aria-label="Message to Genie"
            maxLength={500}
            autoFocus
          />
          {busy ? (
            <button type="button" className="btn btn-quiet" onClick={() => void stop()}>
              Stop
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={!input.trim()}>
              Send
            </button>
          )}
        </form>
      </section>

      <SidePanel user={user} cart={cart} memory={memory} onEmptyCart={emptyCart} />
    </div>
  );
}

/** A quiet line under a reply: how much model work the turn took. */
function UsageLine({ usage }: { usage: TurnUsage | undefined }) {
  if (!usage) return null;
  const tokens = (usage.inputTokens + usage.outputTokens).toLocaleString("en-IN");
  return (
    <p className="px-1 text-[11px] text-stone-400">
      {usage.modelCalls} model {usage.modelCalls === 1 ? "call" : "calls"} · {tokens} tokens · {usage.models.join(", ")}
    </p>
  );
}
