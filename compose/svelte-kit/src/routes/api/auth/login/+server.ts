import { lucia, secureCookie, ARGON2_OPTIONS, dummyHash } from "#lib/server/auth.ts";
import { verify } from "@node-rs/argon2";
import { db } from "#lib/server/db.ts";
import type { RequestHandler } from '@sveltejs/kit';
import { lockedMs, noteFailure, clearFailures } from "#lib/server/rate-limit.ts";

import type { DatabaseUser } from "#lib/server/db.ts";
import { m } from '#lib/paraglide/messages.js';

function json(message: string, status: number, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify({ message }), {
        status,
        headers: { "content-type": "application/json", ...headers }
    });
}

const USERNAME_MIN = 3;
const USERNAME_MAX = 31;
const PASSWORD_MIN = 6;
const PASSWORD_MAX = 255;

export const POST: RequestHandler = async (event): Promise<Response> => {
    try {
        // Credentials travel in the JSON body: header values reject non-Latin-1
        // characters and are far more likely to land in proxy logs.
        const body = await event.request.json().catch(() => ({}));
        const username = body.username;
        const password = body.password;

        // Throttle brute force per client, falling back to the username when the
        // adapter cannot resolve an address.
        let rateKey: string;
        try {
            rateKey = event.getClientAddress();
        } catch {
            rateKey = `user:${typeof username === "string" ? username : ""}`;
        }
        const lockMs = lockedMs(`login:${rateKey}`);
        if (lockMs > 0) {
            return json(m.api_too_many_attempts(), 429, {
                "Retry-After": String(Math.ceil(lockMs / 1000))
            });
        }

        if (
            typeof username !== "string" ||
            username.length < USERNAME_MIN ||
            username.length > USERNAME_MAX
        ) {
            return new Response(JSON.stringify({ message: m.api_invalid_username() }), {
                status: 400,
                headers: {
                    "content-type": "application/json"
                }
            });
        }
        if (typeof password !== "string" || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
            return new Response(JSON.stringify({ message: m.api_invalid_password() }), {
                status: 400,
                headers: {
                    "content-type": "application/json"
                }
            });
        }

        const result = await db.execute({ sql: "SELECT * FROM user WHERE username = ?", args: [username] });
        const existingUser = result.rows[0] as unknown as DatabaseUser | undefined;
        if (!existingUser) {
            await verify(await dummyHash, password, ARGON2_OPTIONS);
            noteFailure(`login:${rateKey}`);
            return json(m.api_incorrect_credentials(), 400);
        }

        const validPassword = await verify(existingUser.password_hash, password, ARGON2_OPTIONS);
        if (!validPassword) {
            noteFailure(`login:${rateKey}`);
            return json(m.api_incorrect_credentials(), 400);
        }

        clearFailures(`login:${rateKey}`);
        const session = await lucia.createSession(existingUser.id, {});
        const sessionCookie = lucia.createSessionCookie(session.id);
        event.cookies.set(sessionCookie.name, sessionCookie.value, {
            path: "/",
            ...sessionCookie.attributes,
            secure: secureCookie(event)
        });
    } catch (e) {
        console.error("Login failed:", e);
        return json(m.api_server_error(), 500);
    }

    return new Response(JSON.stringify({ message: m.api_success() }), {
        status: 200,
        headers: {
            "content-type": "application/json"
        }
    });
}
