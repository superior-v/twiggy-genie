import { describe, expect, it } from "vitest";

import { isStopPhrase, pickVoice, speakableText, speechChunks, spokenLanguage } from "./voice";

describe("speakableText", () => {
  it("reads money as rupees", () => {
    expect(speakableText("Total: Rs 286.")).toBe("Total: 286 rupees.");
    expect(speakableText("That is ₹2,280, above ₹2,000.")).toBe("That is 2,280 rupees, above 2,000 rupees.");
  });

  it("drops markdown signs and list bullets", () => {
    expect(speakableText("**Grill Co 43**\n- 1 x Dal Makhani\n- 2 × Jeera Rice")).toBe("Grill Co 43\n1 Dal Makhani\n2 Jeera Rice");
    expect(speakableText("1. Kadai Paneer\n2. Chilli Paneer")).toBe("Kadai Paneer\nChilli Paneer");
  });

  it("does not read out order ids", () => {
    expect(speakableText("Your order has been placed!\nOrder ID: ord_76a980f1c37f95d3\nAbout 32 minutes.")).toBe(
      "Your order has been placed!\n\nAbout 32 minutes.".replace("\n\n", "\n"),
    );
  });

  it("leaves plain sentences alone", () => {
    expect(speakableText("Shall I place this order?")).toBe("Shall I place this order?");
  });
});

describe("speechChunks", () => {
  it("gives one piece per sentence or line", () => {
    expect(speechChunks("Here is your order.\n2 Dal Makhani\nTotal: 572 rupees. Shall I place it?")).toEqual([
      "Here is your order.",
      "2 Dal Makhani",
      "Total: 572 rupees.",
      "Shall I place it?",
    ]);
  });

  it("does not cut a price at its decimal point", () => {
    expect(speechChunks("That is 286.50 rupees in all.")).toEqual(["That is 286.50 rupees in all."]);
  });

  it("cuts a very long sentence at a comma or a space, and loses no words", () => {
    const long = `${"paneer tikka, ".repeat(30)}and rice`;
    const chunks = speechChunks(long, 80);
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((chunk) => chunk.length <= 80)).toBe(true);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(long);
  });

  it("gives nothing for an empty reply", () => {
    expect(speechChunks("  \n ")).toEqual([]);
  });
});

describe("spokenLanguage", () => {
  it("picks Hindi only for Hindi script", () => {
    expect(spokenLanguage("आपका ऑर्डर तैयार है")).toBe("hi-IN");
    expect(spokenLanguage("Aapka order ready hai")).toBe("en-IN");
    expect(spokenLanguage("2 Dal Makhani from Grill Co 43, ठीक है?")).toBe("en-IN");
  });
});

describe("isStopPhrase", () => {
  it("ends the conversation on a whole stop phrase", () => {
    for (const said of ["Stop.", "stop listening", "That's all", "bas karo", "बस"]) expect(isStopPhrase(said)).toBe(true);
  });

  it("leaves real requests alone", () => {
    for (const said of ["stop adding rice", "cancel my order", "no", "bas ek dosa", "yes"]) expect(isStopPhrase(said)).toBe(false);
  });
});

describe("pickVoice", () => {
  const voices = [
    { lang: "en-US", name: "Microsoft David" },
    { lang: "en-IN", name: "Microsoft Heera" },
    { lang: "en-IN", name: "Microsoft Neerja Online (Natural)" },
    { lang: "hi_IN", name: "Google हिन्दी" },
  ];

  it("prefers a natural voice of the exact language", () => {
    expect(pickVoice(voices, "en-IN")?.name).toBe("Microsoft Neerja Online (Natural)");
    expect(pickVoice(voices, "hi-IN")?.name).toBe("Google हिन्दी");
  });

  it("falls back to the same language from another country, then to nothing", () => {
    expect(pickVoice([voices[0]], "en-IN")?.name).toBe("Microsoft David");
    expect(pickVoice([voices[0]], "hi-IN")).toBeNull();
  });
});
