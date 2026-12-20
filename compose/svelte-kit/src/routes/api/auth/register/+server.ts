import { lucia, secureCookie, ARGON2_OPTIONS } from "#lib/server/auth.ts";
import { generateId } from "lucia";
import { hash } from "@node-rs/argon2";
import { db } from "#lib/server/db.ts";
import type { RequestHandler } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';

const USERNAME_MIN = 3;
const USERNAME_MAX = 31;
const PASSWORD_MIN = 6;
const PASSWORD_MAX = 255;
const USER_ID_LENGTH = 15;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const POST: RequestHandler = async (event): Promise<Response> => {
    const body = await event.request.json().catch(() => ({}));
    const username = body.username;
    const password = body.password;
    const email = body.email;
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
    if (typeof email !== "string" || !EMAIL_RE.test(email)) {
        return new Response(JSON.stringify({ message: m.api_invalid_email() }), {
            status: 400,
            headers: {
                "content-type": "application/json"
            }
        });
    }

    // Registration provisions the single operator account on first run;
    // once any account exists, new signups are refused.
    const existing = await db.execute("SELECT id FROM user LIMIT 1");
    if (existing.rows.length > 0) {
        return new Response(JSON.stringify({ message: m.api_registration_closed() }), {
            status: 403,
            headers: {
                "content-type": "application/json"
            }
        });
    }

    const passwordHash = await hash(password, ARGON2_OPTIONS);
    const userId = generateId(USER_ID_LENGTH);

    try {
        const inserted = await db.execute({
            sql: "INSERT INTO user (id, username, password_hash, email) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM user)",
            args: [userId, username, passwordHash, email]
        });
        if (inserted.rowsAffected === 0) {
            return new Response(JSON.stringify({ message: m.api_registration_closed() }), {
                status: 403,
                headers: {
                    "content-type": "application/json"
                }
            });
        }
        const session = await lucia.createSession(userId, {});
        const sessionCookie = lucia.createSessionCookie(session.id);
        event.cookies.set(sessionCookie.name, sessionCookie.value, {
            path: "/",
            ...sessionCookie.attributes,
            secure: secureCookie(event)
        });
    } catch (e) {
        console.error("Registration failed:", e);
        return new Response(JSON.stringify({ message: m.api_server_error() }), {
            status: 500,
            headers: {
                "content-type": "application/json"
            }
        });
    }

    return new Response(JSON.stringify({ message: m.api_success() }), {
        status: 200,
        headers: {
            "content-type": "application/json"
        }
    });
}
