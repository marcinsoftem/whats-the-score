/**
 * Transactional e-mail templates (ported from the former Supabase Auth templates).
 * Polish is the default; English is used only when the user's language is "en".
 */

export type EmailKind = "signup" | "recovery";

const STYLES = `
    body { margin: 0; padding: 0; background-color: #09090b; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #ffffff; -webkit-font-smoothing: antialiased; }
    .wrapper { width: 100%; background-color: #09090b; padding: 60px 0; }
    .container { max-width: 440px; margin: 0 auto; background-color: #121212; border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 32px; padding: 40px 32px; text-align: center; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.7); }
    h1 { font-size: 24px; font-weight: 800; text-transform: uppercase; letter-spacing: -1px; margin-bottom: 12px; color: #ffffff; font-style: italic; }
    p { color: #a1a1aa; font-size: 14px; line-height: 1.6; margin-bottom: 24px; margin-top: 0; }
    .code-box { background-color: rgba(0, 0, 0, 0.4); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 16px; padding: 24px; margin-bottom: 24px; }
    .code-label { font-size: 11px; font-weight: 700; color: #a1a1aa; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 12px; display: block; }
    .code { font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #C6FF00; margin: 0; padding-left: 8px; }
    .footer { margin-top: 40px; font-size: 11px; color: #71717a; text-transform: uppercase; letter-spacing: -0.5px; font-weight: 800; font-style: italic; }
`;

const COPY = {
  signup: {
    pl: {
      subject: "Potwierdź swój e-mail - What's The Score?",
      title: "Konto utworzone!",
      intro: "Dziękujemy za rejestrację. Skopiuj poniższy kod i wklej go przy pierwszym logowaniu do aplikacji, aby aktywować swoje konto.",
      label: "Kod weryfikacyjny",
      outro: "Ten kod wygaśnie po 24 godzinach. Jeśli to nie Ty zakładałeś konto, możesz zignorować tę wiadomość.",
    },
    en: {
      subject: "Confirm your email - What's The Score?",
      title: "Account created!",
      intro: "Thank you for signing up. Copy the code below and paste it on your first login to the app to activate your account.",
      label: "Verification Code",
      outro: "This code will expire in 24 hours. If you did not create an account, you can safely ignore this message.",
    },
  },
  recovery: {
    pl: {
      subject: "Resetowanie hasła - What's The Score?",
      title: "Odzyskaj hasło",
      intro: "Otrzymaliśmy prośbę o zresetowanie hasła z Twojego konta. Skopiuj poniższy kod i wklej go w aplikacji, aby ustalić nowe hasło.",
      label: "Kod weryfikacyjny",
      outro: "Ten kod wygaśnie po 1 godzinie. Jeśli to nie Ty prosiłeś o reset hasła, możesz bezpiecznie zignorować tę wiadomość.",
    },
    en: {
      subject: "Password Reset - What's The Score?",
      title: "Recover password",
      intro: "We received a request to reset the password for your account. Copy the code below and paste it in the app to set a new password.",
      label: "Verification Code",
      outro: "This code will expire in 1 hour. If you did not request a password reset, you can safely ignore this message.",
    },
  },
} as const;

export function renderEmail(kind: EmailKind, language: string, code: string) {
  const c = COPY[kind][language === "en" ? "en" : "pl"];
  const year = new Date().getFullYear();

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${c.subject}</title>
  <style>${STYLES}</style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <h1>${c.title}</h1>
      <p>${c.intro}</p>
      <div class="code-box">
        <span class="code-label">${c.label}</span>
        <p class="code">${code}</p>
      </div>
      <p style="font-size: 12px; opacity: 0.6; margin-bottom: 0;">${c.outro}</p>
      <div class="footer">&copy; ${year} What's The Score?</div>
    </div>
  </div>
</body>
</html>`;

  const text = `${c.title}\n\n${c.intro}\n\n${c.label}: ${code}\n\n${c.outro}`;

  return { subject: c.subject, html, text };
}
