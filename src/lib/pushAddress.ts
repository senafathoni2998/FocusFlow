/** Where the browsers have their push services. */
const HOSTS = [
  "fcm.googleapis.com", // Chrome, and what is built from it
  "jmt17.google.com", // the same for its test versions, and for some of the others
  "updates.push.services.mozilla.com", // Firefox
]
const DOMAINS = [
  ".push.apple.com", // Safari
  ".notify.windows.com", // Edge, by region
]

/**
 * The address to call for a browser, or null when it is not one of a push service. The browser
 * says which it is, so somebody with an account could name any, such as one inside the network
 * of the server. What comes back is the address as it was read here: web-push reads it in
 * another way, and the two must not disagree on whose it is.
 */
export function pushAddress(endpoint: string): string | null {
  if (!URL.canParse(endpoint)) return null
  const { protocol, hostname, port, href } = new URL(endpoint)
  const known = HOSTS.includes(hostname) || DOMAINS.some((domain) => hostname.endsWith(domain))
  return protocol === "https:" && port === "" && known ? href : null
}
