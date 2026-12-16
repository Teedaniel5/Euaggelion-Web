import { env } from "./env";

export function emailConfigured() {
  return Boolean(env.resendApiKey);
}

export type EmailResult = {
  sent: boolean;
  provider?: string;
  error?: string;
};

/**
 * Sends a transactional email via Resend (HTTP API - no SMTP dependency).
 * Configure RESEND_API_KEY (and optionally EMAIL_FROM) to enable delivery.
 * When not configured this returns { sent: false } - the caller must handle
 * that honestly and never pretend an email went out.
 */
export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<EmailResult> {
  if (!emailConfigured()) {
    return { sent: false, error: "email_not_configured" };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.emailFrom,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      return { sent: false, error: `resend_http_${res.status}: ${body.slice(0, 200)}` };
    }
    return { sent: true, provider: "resend" };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : "email_send_failed" };
  }
}

export function resetPasswordEmailHtml(link: string) {
  return `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#05070d;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;">
  <div style="max-width:480px;margin:0 auto;background:#0a0e18;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:32px;">
    <div style="width:56px;height:56px;border-radius:50%;border:3px solid #d9a441;color:#f5d78e;font-weight:700;font-size:26px;display:flex;align-items:center;justify-content:center;margin-bottom:16px;">E</div>
    <h1 style="color:#ffffff;font-size:20px;margin:0 0 8px;">Reset your Euaggelion password</h1>
    <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0 0 24px;">
      Someone (hopefully you) requested a password reset for your Euaggelion AI Trading account.
      This link is valid for <strong style="color:#d9a441;">60 minutes</strong> and can be used once.
    </p>
    <a href="${link}" style="display:inline-block;background:#d9a441;color:#05070d;font-weight:600;font-size:15px;padding:14px 28px;border-radius:12px;text-decoration:none;">Choose a new password</a>
    <p style="color:#64748b;font-size:12px;line-height:1.6;margin:24px 0 0;">
      If you didn't request this, you can safely ignore this email - your current password keeps working.
      Never share this link with anyone; Euaggelion staff will never ask for it.
    </p>
    <p style="color:#475569;font-size:11px;margin:16px 0 0;word-break:break-all;">${link}</p>
  </div>
</body></html>`;
}

export function resetPasswordEmailText(link: string) {
  return `Euaggelion AI Trading - password reset\n\nOpen this link within 60 minutes to choose a new password (single use):\n${link}\n\nIf you didn't request this, ignore this email - your current password keeps working.`;
}
