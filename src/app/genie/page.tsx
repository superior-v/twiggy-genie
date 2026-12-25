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

import { GenieCharacter } from "@/components/genie/character";
import { LoadingGenie } from "@/components/genie/loading";
import { genieMood, moodLine, turnOutcome } from "@/components/genie/mood";
import { OrderSummaryCard, OrderTracker } from "@/components/genie/order-cards";
import { quickReplies } from "@/components/genie/quick-replies";
import { RichText } from "@/components/genie/rich-text";
import { SidePanel } from "@/components/genie/side-panel";
import { StartScreen } from "@/components/genie/start-screen";
import { ToolTrace } from "@/components/genie/tool-trace";
import { isStopPhrase, isVoiceLanguage, useVoice, VOICE_LANGUAGES, type VoiceLanguage } from "@/components/genie/voice";
import { refusal, type Cart, type Order, type Preferences, type Preview, type Suggestions, type ToolCall, type WeatherKind } from "@/components/genie/types";
import { awaitingAnswer, tidyForModel, type ChatMessage } from "@/genie/history";
import type { TurnUsage } from "@/genie/usage";
import { api, type Profile } from "@/lib/api-client";

const transport = new DefaultChatTransport({ api: "/api/genie" });

const savedChatKey = (userId: string) => `twiggy-genie-chat:${userId}`;
const READ_ALOUD_KEY = "twiggy-genie-read-aloud";
const HANDS_FREE_KEY = "twiggy-genie-hands-free";
const VOICE_LANGUAGE_KEY = "twiggy-genie-voice-language";

/** Everything Genie said in one reply, as one piece of text for reading aloud. */
function replyText(message: UIMessage | undefined): string {
  if (!message || message.role !== "assistant") return "";
  return message.parts.map((part) => (part.type === "text" ? part.text : "")).join("\n");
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

/** What Genie did in one reply, in the small shape the character's mood is worked out from. */
function outcomeOf(message: UIMessage | undefined) {
  if (!message || message.role !== "assistant") return null;
  const calls = message.parts.map(toolCallOf).filter((call) => call !== null);
  return turnOutcome(
    calls.map((call) => {
      const refused = refusal(call);
      return { toolName: call.toolName, succeeded: call.state === "output-available" && !refused, refusedCode: refused?.code ?? null };
    }),
  );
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
  // Read Genie's replies out loud? The choice is remembered in this browser.
  const [readAloud, setReadAloud] = useState(() => typeof window !== "undefined" && localStorage.getItem(READ_ALOUD_KEY) === "on");
  // Hands-free: after Genie has read its reply, the microphone opens again, so
  // a whole order can be made by talking. Also remembered in this browser.
  const [handsFree, setHandsFree] = useState(() => typeof window !== "undefined" && localStorage.getItem(HANDS_FREE_KEY) === "on");
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(VOICE_LANGUAGE_KEY) : null;
    return isVoiceLanguage(saved) ? saved : "en-IN";
  });
  // Is a hands-free conversation going on right now? The ref is for callbacks
  // that run later (after a reply, after a sentence is heard); the state is for the screen.
  const [voiceChat, setVoiceChat] = useState(false);
  const voiceChatOn = useRef(false);
  const afterReply = useRef<(text: string) => void>(() => {});
  const afterError = useRef<() => void>(() => {});
  // Replies finished since this page was opened. The character reacts to how a
  // turn ended only for turns it "saw", not for a conversation brought back from before.
  const [turnsSeen, setTurnsSeen] = useState(0);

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
      setTurnsSeen((count) => count + 1);
      afterReply.current(replyText(conversation.at(-1)));
    },
    onError: () => afterError.current(),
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

  // "See the picks for rain": the same suggestions, worked out as if the weather were different.
  const tryWeather = useCallback((kind: WeatherKind | null) => {
    void api<Suggestions>(`/api/suggestions${kind ? `?weather=${kind}` : ""}`).then((reply) => reply.ok && setIdeas(reply.data));
  }, []);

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

  // Voice: what is heard appears in the message box as it is said, and the
  // finished sentence is sent like a typed one. A spoken "yes" is therefore
  // checked by the server exactly like a typed "yes".
  const voice = useVoice({
    language: voiceLanguage,
    whileListening: setInput,
    onHeard: (text) => {
      // "Stop" ends a hands-free conversation here, in the browser. It is not sent to Genie.
      if (voiceChatOn.current && isStopPhrase(text)) {
        setInput("");
        endVoiceChat();
      } else {
        send(text);
      }
    },
    // Nothing was said: do not keep the microphone opening again and again.
    onSilence: () => setVoiceChatOn(false),
  });
  const { speak, startListening, cancelListening, stopSpeaking } = voice;

  function setVoiceChatOn(on: boolean) {
    voiceChatOn.current = on;
    setVoiceChat(on);
  }

  function endVoiceChat() {
    setVoiceChatOn(false);
    cancelListening();
    stopSpeaking();
  }

  // What happens when Genie has finished a reply:
  // - in a hands-free conversation it is read aloud, and then the microphone opens for the answer;
  // - otherwise it is read aloud only if the customer has switched that on.
  useEffect(() => {
    afterReply.current = (text) => {
      if (voiceChatOn.current) {
        speak(text, () => {
          if (voiceChatOn.current) startListening();
        });
      } else if (readAloud) {
        speak(text);
      }
    };
    // A failed reply ends the hands-free conversation, so the page is not left listening.
    afterError.current = () => {
      voiceChatOn.current = false;
      setVoiceChat(false);
      cancelListening();
      stopSpeaking();
    };
  }, [readAloud, speak, startListening, cancelListening, stopSpeaking]);

  function pressSpeak() {
    if (voice.listening) {
      voice.stopListening();
      return;
    }
    if (handsFree) setVoiceChatOn(true);
    startListening(); // this also stops Genie's voice, so pressing Speak interrupts a reply
  }

  function toggleReadAloud(on: boolean) {
    setReadAloud(on);
    localStorage.setItem(READ_ALOUD_KEY, on ? "on" : "off");
    if (!on && !voiceChatOn.current) stopSpeaking();
  }

  function toggleHandsFree(on: boolean) {
    setHandsFree(on);
    localStorage.setItem(HANDS_FREE_KEY, on ? "on" : "off");
    if (!on) endVoiceChat();
  }

  function chooseVoiceLanguage(value: string) {
    if (!isVoiceLanguage(value)) return;
    setVoiceLanguage(value);
    localStorage.setItem(VOICE_LANGUAGE_KEY, value);
  }

  function newChat() {
    endVoiceChat();
    setMessages([]);
    setTurnsSeen(0);
    clearError();
    if (chatKey.current) localStorage.removeItem(chatKey.current);
  }

  async function emptyCart() {
    const result = await api<Cart>("/api/cart", { method: "DELETE" });
    if (result.ok) setCart(result.data);
  }

  if (!user) return <LoadingGenie what="Opening the chat…" />;

  // Which order summary is still waiting for an answer? Worked out from the tool results, like the server does.
  const waiting = busy ? null : awaitingAnswer(messages as ChatMessage[]);

  // Genie's face follows what is really happening: the microphone, the model, the last result.
  const lastReply = messages.at(-1)?.role === "assistant" ? messages.at(-1) : undefined;
  const lastTurn = busy || turnsSeen === 0 ? null : outcomeOf(lastReply);
  const mood = genieMood({
    listening: voice.listening,
    speaking: voice.speaking,
    waiting: status === "submitted",
    replying: status === "streaming",
    hasWords: replyText(lastReply).trim().length > 0,
    failed: Boolean(error),
    lastTurn,
  });
  const cartCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const replies =
    busy || messages.length === 0 || error
      ? []
      : quickReplies({ waitingForYes: waiting !== null, cartCount, lastTurn: outcomeOf(lastReply), hasUsual: Boolean(memory?.usual?.can_order_now) });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      {/* The chat fills the screen under the top bar: 7rem (8rem on wider screens) is the bar plus the page padding. */}
      <section className="card flex h-[calc(100dvh-7rem)] min-h-[32rem] flex-col overflow-hidden p-0 sm:h-[calc(100dvh-8rem)]">
        <header className="flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <GenieCharacter mood={mood} size={40} part="head" className="shrink-0" label="" />
            <div className="min-w-0">
              <h1 className="text-base leading-tight font-bold">Genie</h1>
              <p className="truncate text-xs text-stone-500">{moodLine(mood)}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {/* On a phone the cart sits below the chat, so the top of the chat links to it. */}
            <a href="#your-cart" className="btn btn-quiet btn-sm lg:hidden">
              Cart{cartCount > 0 ? ` (${cartCount})` : ""}
            </a>
            {messages.length > 0 && (
              <button type="button" className="btn btn-quiet btn-sm" onClick={newChat} disabled={busy}>
                New chat
              </button>
            )}
          </div>
        </header>
        {(voice.canListen || voice.canSpeak) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-stone-200 px-4 py-2 text-xs text-stone-600">
            <span className="hidden font-semibold text-stone-900 sm:inline">Voice</span>
            {voice.canSpeak && (
              <label className="flex cursor-pointer items-center gap-1.5 select-none">
                <input type="checkbox" className="h-3.5 w-3.5 accent-stone-900" checked={readAloud} onChange={(event) => toggleReadAloud(event.target.checked)} />
                <span>
                  Read <span className="hidden sm:inline">replies </span>aloud
                </span>
              </label>
            )}
            {voice.canListen && (
              <label className="flex cursor-pointer items-center gap-1.5 select-none" title="After each reply the microphone opens again. Say stop to end.">
                <input type="checkbox" className="h-3.5 w-3.5 accent-stone-900" checked={handsFree} onChange={(event) => toggleHandsFree(event.target.checked)} />
                Hands-free
              </label>
            )}
            {voice.canListen && (
              <label className="flex items-center gap-1.5">
                <span className="hidden sm:inline">I speak</span>
                <select
                  aria-label="The language I speak"
                  className="rounded-md border border-stone-300 bg-white px-1.5 py-0.5 text-xs text-stone-900"
                  value={voiceLanguage}
                  onChange={(event) => chooseVoiceLanguage(event.target.value)}
                  disabled={voice.listening}
                >
                  {VOICE_LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
          {messages.length === 0 ? (
            <StartScreen user={user} memory={memory} ideas={ideas} mood={mood} onSend={send} onWeather={tryWeather} />
          ) : (
            <div className="flex flex-col gap-4">
              {messages.map((message) =>
                message.role === "user" ? (
                  <div
                    key={message.id}
                    className="max-w-[85%] animate-rise self-end rounded-2xl rounded-br-sm bg-stone-900 px-3.5 py-2 text-sm text-white"
                  >
                    {message.parts.map((part, index) => (part.type === "text" ? <span key={index}>{part.text}</span> : null))}
                  </div>
                ) : (
                  <div key={message.id} className="flex w-full animate-rise flex-col items-start gap-2 text-sm sm:max-w-[90%]">
                    {message.parts.map((part, index) => {
                      if (part.type === "text") {
                        return part.text.trim() ? (
                          <div key={index} className="rounded-2xl rounded-bl-sm bg-stone-100 px-3.5 py-2.5">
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
                        <div key={call.toolCallId} className="flex w-full max-w-md flex-col gap-2">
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
                <div className="flex gap-1 self-start rounded-2xl rounded-bl-sm bg-stone-100 px-3.5 py-3" role="status" aria-label="Genie is working on it">
                  {[0, 1, 2].map((dot) => (
                    <span key={dot} className="h-1.5 w-1.5 animate-dot rounded-full bg-stone-500" style={{ animationDelay: `${dot * 0.15}s` }} />
                  ))}
                </div>
              )}
              {error && (
                <div className="notice-error flex items-center justify-between gap-3">
                  <span>Genie could not answer just now. The free AI model may be busy.</span>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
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

        {(voiceChat || voice.speaking) && (
          <div className="flex items-center justify-between gap-3 border-t border-stone-200 px-4 py-2 text-xs text-stone-600">
            <span role="status">
              {voice.listening
                ? "Listening. Say “stop” to end."
                : busy
                  ? "Working on it…"
                  : voice.speaking
                    ? "Genie is speaking. Press Speak to answer now."
                    : "Voice conversation is on. Press Speak to go on."}
            </span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={endVoiceChat}>
              {voiceChat ? "End voice" : "Stop reading"}
            </button>
          </div>
        )}
        {voice.problem && (
          <p role="alert" className="border-t border-stone-200 px-4 py-2 text-xs text-red-800">
            {voice.problem}
          </p>
        )}
        {replies.length > 0 && (
          <div className="flex gap-2 overflow-x-auto border-t border-stone-200 px-3 py-2">
            {replies.map((reply) => (
              <button key={reply} type="button" className="chip shrink-0" onClick={() => send(reply)}>
                {reply}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex gap-2 border-t border-stone-200 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            send(input);
          }}
        >
          <input
            className="h-11 min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 text-base outline-none placeholder:text-stone-400 focus:border-stone-900 focus:ring-1 focus:ring-stone-900"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={voice.listening ? "Listening…" : "Ask for food…"}
            aria-label="Message to Genie"
            maxLength={500}
            autoFocus
          />
          {voice.canListen && !busy && (
            <button
              type="button"
              className={`btn h-11 px-3 sm:px-4 ${voice.listening ? "bg-red-700 text-white hover:bg-red-800" : "btn-quiet"}`}
              onClick={pressSpeak}
              aria-pressed={voice.listening}
            >
              {voice.listening ? "Stop" : "Speak"}
            </button>
          )}
          {busy ? (
            <button type="button" className="btn btn-quiet h-11" onClick={() => void stop()}>
              Stop
            </button>
          ) : (
            <button type="submit" className="btn btn-primary h-11 px-4 sm:px-5" disabled={!input.trim()}>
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
    <p className="px-1 font-mono text-[10px] text-stone-400">
      {usage.modelCalls} model {usage.modelCalls === 1 ? "call" : "calls"} · {tokens} tokens · {usage.models.join(", ")}
    </p>
  );
}
