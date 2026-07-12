/**
 * Capability catalog the orchestrator reasons over. Everything now runs through
 * the SINGLE OpenRouter key — text, image, video, and (optional) music. The
 * planner is told to CONSOLIDATE: e.g. let the video model produce dialogue,
 * voice, lip-sync and sound in one render rather than splitting across services.
 */
export function capabilityCatalog() {
  const orOn = !!process.env.OPENROUTER_API_KEY;
  return [
    {
      id: "openrouter:text",
      kind: "text",
      available: orOn,
      can: ["reasoning", "writing", "code", "html", "svg", "markdown", "planning", "qa", "translation", "analysis"],
      notes: "One gateway to many text models. Use one capable model end-to-end for text deliverables.",
    },
    {
      id: "openrouter:image",
      kind: "image",
      available: orOn,
      can: ["image"],
      notes: "Text-to-image via OpenRouter image models. Same key.",
    },
    {
      id: "openrouter:video",
      kind: "video",
      available: orOn,
      can: ["video", "dialogue", "voice", "lipsync", "sfx", "ambient_music"],
      consolidates: ["video", "dialogue", "voice", "lipsync", "sfx"],
      notes:
        "Async video via OpenRouter (e.g. Veo 3.1). Produces 1080p video WITH native synchronized audio — dialogue, voice and ambient sound — in ONE render. PREFER this over generating speech separately and compositing. Only split out audio for music or voiceover with no video.",
    },
    {
      id: "openrouter:music",
      kind: "audio",
      available: orOn && !!process.env.OPENROUTER_MUSIC_MODEL,
      can: ["music", "narration", "voice"],
      notes: "Standalone music/voice via an OpenRouter audio model. Optional — only when audio must exist without video. Set OPENROUTER_MUSIC_MODEL to enable.",
    },
  ];
}

export function catalogForPrompt() {
  return capabilityCatalog().map(c => {
    const status = c.available ? "available" : "NOT configured";
    const cons = c.consolidates ? ` | consolidates: ${c.consolidates.join("+")} in one call` : "";
    return `- ${c.id} (${c.kind}, ${status}): handles ${c.can.join(", ")}${cons}. ${c.notes}`;
  }).join("\n");
}
