// Invitation e-mails link to mockview://join?code=MV-XXXX-XXXX-XXXX-XXXX, which opens the app on its join page.
// The link comes from outside the app, so only a well-formed code is passed on; anything else opens the plain join page.
const PROTOCOL = "mockview";
const CODE = /^MV(-[A-Z0-9]{4}){4}$/;

/** The in-app path for the first mockview:// link in argv, or null when there is none. */
function pathFromLink(argv) {
  const link = (argv || []).find((a) => typeof a === "string" && a.toLowerCase().startsWith(`${PROTOCOL}://`));
  if (!link) return null;
  try {
    const code = (new URL(link).searchParams.get("code") || "").trim().toUpperCase();
    return CODE.test(code) ? `/join?code=${encodeURIComponent(code)}` : "/join";
  } catch {
    return "/join";
  }
}

module.exports = { PROTOCOL, pathFromLink };
