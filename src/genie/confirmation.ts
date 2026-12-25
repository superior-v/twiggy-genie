// The "wait for yes" rule, in code.
//
// The model proposes placing an order; this file decides whether it may.
// Pure functions: no model, no database, so the rule can be unit-tested.

// Words that mean "do not go ahead". Checked first, so "no, wait" is never a yes.
const NEGATIVE =
  /\b(no|nope|nah|not|don'?t|dont|do not|cancel|stop|wait|hold on|later|nahi|nahin|mat|ruko|ruk)\b/i;

// Words that mean "go ahead", in English and Hinglish.
const AFFIRMATIVE =
  /\b(yes|yeah|yep|yup|ya|sure|ok|okay|confirm|confirmed|go ahead|proceed|place (it|the order|my order|order)|order it|do it|book it|haan|han|haa|ji|theek hai|thik hai|kar do|kardo|kar dijiye|chalega|done)\b|👍|✅/i;

// The same in Hindi script, which is what the microphone gives when the
// customer speaks Hindi. "\b" only knows English letters, so these patterns
// mark the edges of a word themselves. A "no" word anywhere is enough to refuse.
const HINDI_NEGATIVE = /नहीं|नही|नहि|मत|रुक|कैंसल|कैन्सल|बाद में|ना(?=$|[\s,.!?।])/;
const HINDI_AFFIRMATIVE =
  /(?:^|[\s,.!?।])(हाँ|हां|हा|जी|यस|ओके|ठीक है|ठीक|कर दो|करदो|कर दीजिए|मंगा दो|मँगा दो|मंगवा दो|चलेगा)(?=$|[\s,.!?।])/;

/** True only when the customer's message clearly agrees. When unsure it is false, and Genie asks again. */
export function isExplicitYes(text: string): boolean {
  const message = text.trim();
  if (message.length === 0 || message.length > 200) return false;
  if (NEGATIVE.test(message) || HINDI_NEGATIVE.test(message)) return false;
  return AFFIRMATIVE.test(message) || HINDI_AFFIRMATIVE.test(message);
}

/** What the conversation so far says about ordering. Built by readConversation in history.ts. */
export type ConversationFacts = {
  /** The customer's latest message. */
  lastUserText: string;
  /** The order summary that was on screen when the customer wrote that message, if the cart had not changed since. */
  shownPreview: { confirmationId: string; total: number } | null;
  /** True when the server had already asked for a second confirmation of that summary (above the budget or Rs 2,000). */
  reconfirmationAsked: boolean;
  /** True when a summary was made after the customer's latest message, so they have not answered it yet. */
  previewedThisTurn: boolean;
};

export type PlaceOrderDecision =
  | { allow: true; confirmedTotal?: number }
  | { allow: false; code: "CONFIRMATION_NOT_GIVEN"; message: string };

/**
 * May Genie call place_order right now?
 *
 * 1. Not in the same turn as preview_order: the customer has not seen that summary yet.
 * 2. Only for the summary the customer was actually shown.
 * 3. Only when their latest message is a clear yes.
 *
 * `confirmedTotal` is added only when the server had asked for a second
 * confirmation and the customer has now said yes again. The model never
 * supplies that number itself.
 */
export function decidePlaceOrder(input: ConversationFacts & { confirmationId: string }): PlaceOrderDecision {
  const refuse = (message: string): PlaceOrderDecision => ({ allow: false, code: "CONFIRMATION_NOT_GIVEN", message });

  if (input.previewedThisTurn) {
    return refuse(
      "The customer has not seen this order summary yet. Show them the summary now, ask whether to place the order, and stop. Do not call place_order again in this turn.",
    );
  }
  if (!input.shownPreview || input.shownPreview.confirmationId !== input.confirmationId) {
    return refuse(
      "This confirmation_id is not the latest order summary the customer saw. Call preview_order, show them the summary, ask whether to place the order, and stop.",
    );
  }
  if (!isExplicitYes(input.lastUserText)) {
    return refuse(
      "The customer's last message is not a clear yes. Ask them plainly whether to place the order, and stop.",
    );
  }
  return input.reconfirmationAsked ? { allow: true, confirmedTotal: input.shownPreview.total } : { allow: true };
}
