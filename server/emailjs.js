// EmailJS template: To={{to_email}}; use {{name}} / {{magic_link}} (not {{#name}}).
export async function sendMagicLinkEmail({ email, url, name } = {}) {
  const serviceId = String(process.env.EMAILJS_SERVICE_ID || "").trim();
  const templateId = String(process.env.EMAILJS_TEMPLATE_ID || "").trim();
  const publicKey = String(process.env.EMAILJS_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.EMAILJS_PRIVATE_KEY || "").trim();

  if (!serviceId || !templateId || !publicKey || !privateKey) {
    console.warn(
      `[auth] EmailJS not configured — magic link for ${email}:\n${url}`
    );
    return;
  }

  const displayName =
    String(name || "").trim() ||
    String(email || "").split("@")[0] ||
    "there";

  const response = await fetch(
    "https://api.emailjs.com/api/v1.0/email/send",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        accessToken: privateKey,
        template_params: {
          to_email: email,
          email,
          name: displayName,
          magic_link: url,
          link: url,
        },
      }),
    }
  );

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`EmailJS failed (${response.status}): ${text || response.statusText}`);
  }
}
