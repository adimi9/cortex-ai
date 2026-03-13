import { getRequest } from "@tanstack/react-start/server";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { db } from "@/db";
import { sendMessage } from "@/lib/discord";
import { sendResetPasswordEmail, sendVerifyEmail } from "./email";

const waitUntil = (promise: Promise<unknown>): void => {
  promise.catch((err) => console.error("[waitUntil error]", err));
};

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID as string,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
    },
  },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path.startsWith("/callback/:id")) {
        const newSession = ctx.context.newSession;
        if (
          newSession &&
          Date.now() - newSession.user.createdAt.getTime() < 30 * 1000
        ) {
          waitUntil(
            sendMessage({
              type: "user-register",
              name: newSession.user.name,
              email: newSession.user.email,
              method: ctx.context.socialProviders[0].id,
            }),
          );
        }
      }
    }),
  },
  database: drizzleAdapter(db, {
    provider: "pg",
  }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    sendResetPassword: async ({ user, url }) => {
      waitUntil(
        sendResetPasswordEmail({
          email: user.email,
          redirectUrl: url,
        }),
      );
    },
  },
  emailVerification: {
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      waitUntil(
        sendVerifyEmail({
          email: user.email,
          redirectUrl: url,
        }),
      );
    },
    afterEmailVerification: async (user) => {
      waitUntil(
        sendMessage({
          type: "user-register",
          name: user.name,
          email: user.email,
          method: "email",
        }),
      );
    },
  },
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 60 * 60,
    },
  },
});

export const getSession = () =>
  auth.api.getSession({
    headers: getRequest().headers,
  });