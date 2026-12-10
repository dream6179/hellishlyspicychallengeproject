export { SpicyRoom } from './room.js';

const ALLOWED_ORIGINS = new Set([
    'https://hellishlyspicychallengeproject.x778888778.com',
]);

function isAllowedOrigin(origin) {
    if (!origin) return false;
    if (ALLOWED_ORIGINS.has(origin)) return true;
    try {
        const u = new URL(origin);
        return (
            u.hostname === 'localhost' ||
            u.hostname === '127.0.0.1' ||
            u.hostname.endsWith('.pages.dev')
        );
    } catch {
        return false;
    }
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/health') {
            return new Response(JSON.stringify({ ok: true, service: 'spicy-challenge-worker' }), {
                headers: { 'content-type': 'application/json; charset=utf-8' },
            });
        }

        const roomMatch = url.pathname.match(/^\/ws\/room\/(\d{4,6})$/);
        if (!roomMatch) {
            return new Response('Not Found', { status: 404 });
        }

        const origin = request.headers.get('Origin');
        if (!isAllowedOrigin(origin)) {
            return new Response('Forbidden Origin', { status: 403 });
        }

        const upgrade = request.headers.get('Upgrade');
        if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
            return new Response('Expected WebSocket', { status: 426 });
        }

        const roomCode = roomMatch[1];
        const id = env.SPICY_ROOM.idFromName(roomCode);
        const stub = env.SPICY_ROOM.get(id);
        return stub.fetch(request);
    },
};
