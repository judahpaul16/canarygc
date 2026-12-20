import { redirect } from "@sveltejs/kit";
import { lucia, secureCookie } from "#lib/server/auth.ts";
import { sequence, type Handle } from "@sveltejs/kit/hooks";
import { paraglideMiddleware } from "#lib/paraglide/server.js";
import { m } from "#lib/paraglide/messages.js";
// Booting the MAVLink module starts its link supervisor with the server, so
// the station holds the autopilot connection without a browser session open.
// The operator-failsafe module starts its lost-operator watchdog the same way.
import "#lib/server/mavlink.ts";
import "#lib/server/operator-failsafe.ts";
import { initCameraSource } from "#lib/server/mediamtx.ts";

const PUBLIC_PAGES = new Set(["/", "/login", "/register", "/version", "/forgot-password", "/reset-password"]);
const PUBLIC_API_PREFIX = "/api/auth/";

function isPublic(pathname: string): boolean {
	if (PUBLIC_PAGES.has(pathname)) return true;
	return pathname.startsWith(PUBLIC_API_PREFIX);
}

const handleAuth: Handle = async ({ event, resolve }) => {
	// Re-apply the saved camera source to MediaMTX once the DB is ready; guarded
	// to run a single time per process.
	void initCameraSource();

	const sessionId = event.cookies.get(lucia.sessionCookieName);
	if (!sessionId) {
		event.locals.user = null;
		event.locals.session = null;
	} else {
		const { session, user } = await lucia.validateSession(sessionId);
		if (session && session.fresh) {
			const sessionCookie = lucia.createSessionCookie(session.id);
			event.cookies.set(sessionCookie.name, sessionCookie.value, {
				path: ".",
				...sessionCookie.attributes,
				secure: secureCookie(event)
			});
		}
		if (!session) {
			const sessionCookie = lucia.createBlankSessionCookie();
			event.cookies.set(sessionCookie.name, sessionCookie.value, {
				path: ".",
				...sessionCookie.attributes,
				secure: secureCookie(event)
			});
		}
		event.locals.user = user;
		event.locals.session = session;
	}

	// Every non-public route requires a valid session: the MAVLink and
	// mission APIs command the vehicle, so they are never open to
	// unauthenticated callers on the network.
	const { pathname } = event.url;
	if (!event.locals.session && !isPublic(pathname)) {
		if (pathname.startsWith("/api/")) {
			return new Response(JSON.stringify({ message: m.api_unauthorized() }), {
				status: 401,
				headers: { "content-type": "application/json" }
			});
		}
		redirect(302, "/login");
	}

	return resolve(event);
};

const handleParaglide: Handle = ({ event, resolve }) =>
	// event.request is read-only in SvelteKit 3. Paraglide only rewrites the
	// request URL for the "url" strategy, which this app does not use, so the
	// original request is the one to resolve.
	paraglideMiddleware(event.request, ({ locale }) => {
	return resolve(event, {
		transformPageChunk: ({ html }) => html.replace("%lang%", locale)
	});
});

const SECURITY_HEADERS = {
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "SAMEORIGIN",
	"Referrer-Policy": "strict-origin-when-cross-origin",
	"Permissions-Policy": "camera=(), microphone=(), geolocation=()"
};

const handleHeaders: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	for (const [header, value] of Object.entries(SECURITY_HEADERS)) {
		response.headers.set(header, value);
	}
	return response;
};

// Paraglide first so the locale is set before the auth handle emits its 401 JSON.
export const handle = sequence(handleParaglide, handleHeaders, handleAuth);
