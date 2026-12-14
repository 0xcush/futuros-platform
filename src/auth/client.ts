// Better Auth browser client. Imported ONLY from lazy chunks (/login) or via
// dynamic import (sign-out, onboarding) so the auth SDK never sits in the entry
// bundle. baseURL is omitted: the auth server is same-origin (/api/auth).
import { createAuthClient } from "better-auth/react";
import { emailOTPClient, magicLinkClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [emailOTPClient(), magicLinkClient()],
});
