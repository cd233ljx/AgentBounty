// Upstream routes rely on external services. Require an explicit opt-in.
export function isLocalProfile() {
  return process.env.APP_PROFILE !== "souq-upstream";
}
