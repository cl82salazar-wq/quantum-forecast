import { createServerFn } from "@tanstack/react-start";

/**
 * Optional Grok commentary for paper-agent decisions.
 * Throttled / user-gated — never call on page load.
 */
export const explainTradeDecision = createServerFn({ method: "POST" })
  .validator(
    (data: {
      symbol: string;
      action: string;
      reason: string;
      pathSignal: string;
      qmlSignal: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) {
      return {
        ok: false as const,
        error: "Grok API unavailable in this environment",
        text: localFallback(data),
      };
    }

    try {
      const res = await fetch("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "grok-4.5",
          max_tokens: 220,
          messages: [
            {
              role: "system",
              content:
                "You are a cautious desk risk coach for PAPER trading only. Never encourage real capital. Be blunt about what retail brokers hide (PFOF, dark pools, mid slippage). 3-5 short sentences.",
            },
            {
              role: "user",
              content: `Paper decision: ${data.action} ${data.symbol}. Path signal ${data.pathSignal}, QML ${data.qmlSignal}. Reason: ${data.reason}. Critique the trade and name one hidden market-structure cost.`,
            },
          ],
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        return {
          ok: false as const,
          error: `xAI API ${res.status}`,
          text: localFallback(data),
        };
      }
      const body = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = body.choices?.[0]?.message?.content?.trim() ?? "";
      return {
        ok: true as const,
        text: text || localFallback(data),
      };
    } catch (e) {
      return {
        ok: false as const,
        error: e instanceof Error ? e.message : "Grok failed",
        text: localFallback(data),
      };
    }
  });

function localFallback(data: {
  symbol: string;
  action: string;
  reason: string;
}): string {
  return `Paper ${data.action.toUpperCase()} ${data.symbol}: ${data.reason} Remember: commission-free does not mean cost-free — PFOF, mid slippage, and unlit liquidity sit behind the simple fill price. This is simulation only.`;
}
