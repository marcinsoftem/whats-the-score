import "server-only";
import { renderEmail, type EmailKind } from "./templates";

/**
 * Sends a one-time code e-mail through the Resend HTTP API.
 * Without RESEND_API_KEY (local development) the code is printed to the server log instead.
 */
export async function sendCodeEmail(to: string, kind: EmailKind, language: string, code: string) {
  const { subject, html, text } = renderEmail(kind, language, code);
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    console.warn(`[email] RESEND_API_KEY not set – ${kind} code for ${to}: ${code}`);
    return;
  }

  const from = process.env.EMAIL_FROM || "What's The Score? <no-reply@whatsthescore.art>";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, html, text }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend API error ${res.status}: ${body}`);
  }
}
