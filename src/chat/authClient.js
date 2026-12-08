import { createAuthClient } from "better-auth/client";
import { magicLinkClient } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";
import { apiAuthHeaders } from "./accessToken";

export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : "",
  basePath: "/api/auth",
  fetchOptions: {
    credentials: "include",
    onRequest(context) {
      const headers = apiAuthHeaders();
      for (const [key, value] of Object.entries(headers)) {
        context.headers.set(key, value);
      }
      return context;
    },
  },
  plugins: [magicLinkClient(), passkeyClient()],
});
