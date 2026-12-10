/**
 * 雙人即時連線客戶端模組 (Cloudflare Workers + Durable Objects WebSocket)
 * 部署 Worker 後，請將下方 WS_BASE_URL 替換為你的正式 Worker 網址
 * 例如：'wss://spicy-challenge-worker.<你的子網域>.workers.dev'
 */
export const WS_BASE_URL =
    typeof window !== 'undefined' && window.SPICY_WS_BASE_URL
        ? window.SPICY_WS_BASE_URL
        : typeof window !== 'undefined' &&
            (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
            ? 'ws://127.0.0.1:8787'
            : 'wss://spicy-challenge-worker.zhtttttt.workers.dev';

const SESSION_TOKEN_KEY = 'spicy_mp_session_token_v1';
const NICKNAME_KEY = 'spicy_mp_nickname_v1';
const HEARTBEAT_MS = 25_000;
const MAX_RECONNECT_ATTEMPTS = 5;

const RANDOM_NICKNAMES = [
    '嗜辣主頻道',
    '火焰章魚燒',
    '地獄大胃王',
    '辣油不手軟',
    '鮮奶贊助商',
    '爆紅企劃王',
];

export function createFreshSessionToken() {
    const token =
        typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `tok_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    try {
        sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    } catch {
        // ignore
    }
    return token;
}

export function getOrCreateSessionToken() {
    try {
        let token = sessionStorage.getItem(SESSION_TOKEN_KEY);
        if (!token) {
            token = createFreshSessionToken();
        }
        return token;
    } catch {
        return createFreshSessionToken();
    }
}

export function getSavedNickname() {
    try {
        return localStorage.getItem(NICKNAME_KEY) || '';
    } catch {
        return '';
    }
}

export function saveNickname(name) {
    try {
        localStorage.setItem(NICKNAME_KEY, String(name || '').trim().slice(0, 12));
    } catch {
        // ignore
    }
}

export function getRandomNickname() {
    return RANDOM_NICKNAMES[Math.floor(Math.random() * RANDOM_NICKNAMES.length)];
}

export function generateRoomCode() {
    return String(Math.floor(1000 + Math.random() * 9000));
}

export function isValidRoomCode(code) {
    return /^\d{4,6}$/.test(String(code || '').trim());
}

export function isWorkerConfigured() {
    return !WS_BASE_URL.includes('REPLACE_WITH_YOUR_SUBDOMAIN');
}

export class MultiplayerClient {
    constructor(handlers = {}) {
        this.handlers = handlers;
        this.ws = null;
        this.roomCode = '';
        this.playerName = '';
        this.token = getOrCreateSessionToken();
        this.heartbeatTimer = null;
        this.reconnectTimer = null;
        this.reconnectAttempts = 0;
        this.shouldReconnect = false;
        this.manualLeave = false;
    }

    isConnected() {
        return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
    }

    connect(roomCode, playerName) {
        const cleanCode = String(roomCode || '').trim();
        if (!isValidRoomCode(cleanCode)) {
            this.handlers.onError?.({
                code: 'INVALID_ROOM_CODE',
                message: '房號必須為 4～6 位純數字！',
            });
            return;
        }

        if (!isWorkerConfigured()) {
            this.handlers.onError?.({
                code: 'WORKER_NOT_CONFIGURED',
                message: '尚未設定多人伺服器網址（請先部署 worker 並更新 js/multiplayer.js 的 WS_BASE_URL）',
            });
            return;
        }

        this.cleanupSocketOnly();
        // 每次主動從大廳開新配對時核發全新 token，避免多輪配對或同瀏覽器複製分頁互撞座位
        this.token = createFreshSessionToken();
        this.roomCode = cleanCode;
        this.playerName = String(playerName || '').trim().slice(0, 12) || getRandomNickname();
        saveNickname(this.playerName);
        this.manualLeave = false;
        this.shouldReconnect = true;
        this.reconnectAttempts = 0;

        this._openSocket(false);
    }

    _openSocket(isRetry) {
        const base = WS_BASE_URL.replace(/\/+$/, '');
        const url = `${base}/ws/room/${encodeURIComponent(this.roomCode)}?name=${encodeURIComponent(
            this.playerName
        )}&token=${encodeURIComponent(this.token)}`;

        this.handlers.onConnectionChange?.(isRetry ? 'reconnecting' : 'connecting');

        let ws;
        try {
            ws = new WebSocket(url);
        } catch {
            this.handlers.onError?.({
                code: 'WS_CREATE_FAILED',
                message: '無法建立連線，請確認網路狀態或伺服器網址',
            });
            this.handlers.onConnectionChange?.('disconnected');
            return;
        }

        this.ws = ws;

        ws.addEventListener('open', () => {
            this.reconnectAttempts = 0;
            this.handlers.onConnectionChange?.('connected');
            this._startHeartbeat();
        });

        ws.addEventListener('message', (event) => {
            let msg;
            try {
                msg = JSON.parse(event.data);
            } catch {
                return;
            }
            this._dispatchMessage(msg);
        });

        ws.addEventListener('close', (event) => {
            this._stopHeartbeat();
            if (this.ws !== ws) return;
            this.ws = null;

            // 房間已滿、過期、被同帳號取代或主動離開 -> 不重連
            if (this.manualLeave || event.code === 4001 || event.code === 4000 || event.code === 1000) {
                this.shouldReconnect = false;
                this.handlers.onConnectionChange?.('disconnected');
                return;
            }

            if (this.shouldReconnect && this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
                this.reconnectAttempts += 1;
                const delay = Math.min(5000, 1000 * this.reconnectAttempts);
                this.handlers.onConnectionChange?.('reconnecting');
                this.reconnectTimer = setTimeout(() => {
                    if (this.shouldReconnect && !this.manualLeave) {
                        this._openSocket(true);
                    }
                }, delay);
            } else {
                this.shouldReconnect = false;
                this.handlers.onConnectionChange?.('disconnected');
                this.handlers.onError?.({
                    code: 'CONNECTION_LOST',
                    message: '與對戰伺服器連線中斷，請重新加入房間',
                });
            }
        });

        ws.addEventListener('error', () => {
            // close 事件會接著處理重連或回報
        });
    }

    _dispatchMessage(msg) {
        switch (msg.type) {
            case 'PONG':
                break;
            case 'ROOM_WAITING':
                this.handlers.onWaiting?.(msg);
                break;
            case 'MATCH_START':
                this.handlers.onMatchStart?.(msg);
                break;
            case 'ACTION_RESULT':
                this.handlers.onActionResult?.(msg);
                break;
            case 'OPPONENT_DISCONNECTED':
                this.handlers.onOpponentDisconnected?.(msg);
                break;
            case 'OPPONENT_RECONNECTED':
                this.handlers.onOpponentReconnected?.(msg);
                break;
            case 'OPPONENT_LEFT':
                this.handlers.onOpponentLeft?.(msg);
                break;
            case 'REMATCH_STATUS':
                this.handlers.onRematchStatus?.(msg);
                break;
            case 'ERROR':
                if (msg.code === 'ROOM_FULL' || msg.code === 'ROOM_EXPIRED') {
                    this.shouldReconnect = false;
                }
                this.handlers.onError?.(msg);
                break;
            default:
                break;
        }
    }

    _startHeartbeat() {
        this._stopHeartbeat();
        this.heartbeatTimer = setInterval(() => {
            this._send({ type: 'PING' });
        }, HEARTBEAT_MS);
    }

    _stopHeartbeat() {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
    }

    _send(payload) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
        try {
            this.ws.send(JSON.stringify(payload));
            return true;
        } catch {
            return false;
        }
    }

    sendEat(mode) {
        return this._send({ type: 'EAT', mode });
    }

    sendUseItem(itemIndex, stealIndex = null) {
        const payload = { type: 'USE_ITEM', itemIndex };
        if (stealIndex !== null && stealIndex !== undefined) {
            payload.stealIndex = stealIndex;
        }
        return this._send(payload);
    }

    sendRematch() {
        return this._send({ type: 'REMATCH' });
    }

    leave() {
        this.manualLeave = true;
        this.shouldReconnect = false;
        const sent = this._send({ type: 'LEAVE' });
        if (sent && this.ws) {
            // 留極短緩衝確保 LEAVE 封包送達 Server 後再關閉連線
            const closingWs = this.ws;
            this.ws = null;
            this._stopHeartbeat();
            if (this.reconnectTimer) {
                clearTimeout(this.reconnectTimer);
                this.reconnectTimer = null;
            }
            setTimeout(() => {
                try {
                    closingWs.close(1000, 'CLIENT_LEAVE');
                } catch {
                    // ignore
                }
            }, 60);
        } else {
            this.cleanupSocketOnly();
        }
        this.handlers.onConnectionChange?.('disconnected');
    }

    cleanupSocketOnly() {
        this._stopHeartbeat();
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.ws) {
            const old = this.ws;
            this.ws = null;
            try {
                old.close(1000, 'CLIENT_CLOSE');
            } catch {
                // ignore
            }
        }
    }
}
