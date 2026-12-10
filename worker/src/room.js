import {
    applyEatAction,
    applyUseItemAction,
    createMatchState,
    otherSeat,
    projectEventsForSeat,
    projectStateForSeat,
} from './engine.js';

const TURN_LIMIT_MS = 40_000;
const DISCONNECT_GRACE_MS = 30_000;
const EMPTY_CLEANUP_MS = 60_000;
const WAITING_EXPIRE_MS = 10 * 60_000;
const STORAGE_KEY = 'room_state_v1';

function createEmptyRoom(roomCode = '') {
    return {
        roomCode,
        status: 'waiting', // 'waiting' | 'playing' | 'ended'
        seats: {
            p1: null, // { name, token, connected, disconnectedAt }
            p2: null,
        },
        game: null,
        turnDeadline: null,
        disconnectDeadline: null,
        disconnectedSeat: null,
        idleCleanupAt: null,
        rematchVotes: { p1: false, p2: false },
    };
}

function sanitizeName(raw, fallback) {
    const cleaned = String(raw || '')
        .replace(/[\r\n\t<>]/g, '')
        .trim()
        .slice(0, 12);
    return cleaned || fallback;
}

/**
 * Durable Object：單一數字房號的即時對戰房間（WebSocket Hibernation API）
 */
export class SpicyRoom {
    constructor(ctx, env) {
        this.ctx = ctx;
        this.env = env;
        this.stateData = null;
    }

    async _load() {
        if (!this.stateData) {
            const stored = await this.ctx.storage.get(STORAGE_KEY);
            this.stateData = stored || createEmptyRoom('');
        }
        return this.stateData;
    }

    async _save() {
        if (!this.stateData) return;
        await this.ctx.storage.put(STORAGE_KEY, this.stateData);
        await this._syncAlarm();
    }

    async _resetRoom(roomCode = '') {
        this.stateData = createEmptyRoom(roomCode);
        await this.ctx.storage.delete(STORAGE_KEY);
        await this.ctx.storage.deleteAlarm();
    }

    async _syncAlarm() {
        const s = this.stateData;
        if (!s) return;
        const candidates = [];
        if (s.disconnectDeadline) candidates.push(s.disconnectDeadline);
        else if (s.status === 'playing' && s.turnDeadline) candidates.push(s.turnDeadline);
        if (s.idleCleanupAt) candidates.push(s.idleCleanupAt);

        if (candidates.length === 0) {
            await this.ctx.storage.deleteAlarm();
            return;
        }
        const nextAlarm = Math.min(...candidates);
        await this.ctx.storage.setAlarm(nextAlarm);
    }

    _getActiveSocketsForSeat(seat, excludeWs = null) {
        return this.ctx
            .getWebSockets(seat)
            .filter((sock) => sock !== excludeWs && sock.readyState === WebSocket.OPEN);
    }

    _hasAnyActiveSocket(excludeWs = null) {
        return (
            this._getActiveSocketsForSeat('p1', excludeWs).length > 0 ||
            this._getActiveSocketsForSeat('p2', excludeWs).length > 0
        );
    }

    _sendToSeat(seat, payload) {
        const sockets = this._getActiveSocketsForSeat(seat);
        const text = JSON.stringify(payload);
        for (const ws of sockets) {
            try {
                ws.send(text);
            } catch {
                // ignore closed socket
            }
        }
    }

    _closeSeatSockets(seat, code = 1000, reason = 'Closed') {
        const sockets = this.ctx.getWebSockets(seat);
        for (const ws of sockets) {
            try {
                ws.close(code, reason);
            } catch {
                // ignore
            }
        }
    }

    _getSeatFromSocket(ws) {
        const tags = this.ctx.getTags(ws);
        if (tags.includes('p1')) return 'p1';
        if (tags.includes('p2')) return 'p2';
        return null;
    }

    async fetch(request) {
        const upgradeHeader = request.headers.get('Upgrade');
        if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
            return new Response('Expected WebSocket upgrade', { status: 426 });
        }

        const url = new URL(request.url);
        const match = url.pathname.match(/^\/ws\/room\/(\d{4,6})$/);
        const roomCode = match ? match[1] : '';
        const token = (url.searchParams.get('token') || '').trim().slice(0, 64);
        const rawName = url.searchParams.get('name') || '';

        if (!roomCode || !token) {
            return new Response('Missing roomCode or token', { status: 400 });
        }

        let s = await this._load();
        if (!s.roomCode) s.roomCode = roomCode;

        // 清理已失效的幽靈房間狀態（確保多輪輸入同房號必定能乾淨重配）
        const p1Alive = this._getActiveSocketsForSeat('p1').length > 0;
        const p2Alive = this._getActiveSocketsForSeat('p2').length > 0;

        // 若房間已結束且沒有任何人在線，或等待中但原本的房主已斷線，直接重置房間
        if (s.status === 'ended' && (!p1Alive && !p2Alive)) {
            await this._resetRoom(roomCode);
            s = await this._load();
            s.roomCode = roomCode;
        } else if (s.status === 'waiting') {
            if (s.seats.p1 && !p1Alive) {
                s.seats.p1 = null;
            }
            if (s.seats.p2 && !p2Alive) {
                s.seats.p2 = null;
            }
        } else if (s.status === 'playing' && !p1Alive && !p2Alive) {
            // 若雙方都已斷線，只有同 token 可在 30 秒內重連；若已超時或新玩家進來則重置
            const isKnownToken =
                (s.seats.p1 && s.seats.p1.token === token) ||
                (s.seats.p2 && s.seats.p2.token === token);
            const expired = s.idleCleanupAt && Date.now() >= s.idleCleanupAt;
            if (!isKnownToken || expired) {
                await this._resetRoom(roomCode);
                s = await this._load();
                s.roomCode = roomCode;
            }
        }

        // 若上一局已結束，但舊玩家用同一房號重新大廳配對（帶著新 token）且只剩單方離線
        if (s.status === 'ended') {
            const p1Same = s.seats.p1 && s.seats.p1.token === token;
            const p2Same = s.seats.p2 && s.seats.p2.token === token;
            if (!p1Same && !p2Same && (!p1Alive || !p2Alive)) {
                this._closeSeatSockets('p1', 1000, 'ROOM_RESET');
                this._closeSeatSockets('p2', 1000, 'ROOM_RESET');
                await this._resetRoom(roomCode);
                s = await this._load();
                s.roomCode = roomCode;
            }
        }

        // 檢查是否為舊玩家斷線重連
        let assignedSeat = null;
        let isReconnect = false;

        if (s.seats.p1 && s.seats.p1.token === token) {
            assignedSeat = 'p1';
            isReconnect = true;
        } else if (s.seats.p2 && s.seats.p2.token === token) {
            assignedSeat = 'p2';
            isReconnect = true;
        } else if (!s.seats.p1 && s.status === 'waiting') {
            assignedSeat = 'p1';
        } else if (!s.seats.p2 && s.status === 'waiting') {
            assignedSeat = 'p2';
        }

        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);

        // 房間已滿（不可踢掉原玩家）
        if (!assignedSeat) {
            server.accept();
            server.send(
                JSON.stringify({
                    type: 'ERROR',
                    code: 'ROOM_FULL',
                    message: '此房號已有兩位玩家正在對戰中，請換一組房號！',
                })
            );
            server.close(4001, 'ROOM_FULL');
            return new Response(null, { status: 101, webSocket: client });
        }

        // 若是同 token 重連，關閉舊連線避免重複 socket
        if (isReconnect) {
            this._closeSeatSockets(assignedSeat, 4000, 'REPLACED_BY_RECONNECT');
        }

        this.ctx.acceptWebSocket(server, [assignedSeat]);

        const defaultName = assignedSeat === 'p1' ? '辣王一號' : '辣王二號';
        const playerName = sanitizeName(rawName, s.seats[assignedSeat]?.name || defaultName);

        s.seats[assignedSeat] = {
            name: playerName,
            token,
            connected: true,
            disconnectedAt: null,
        };
        if (s.game && s.game[assignedSeat]) {
            s.game[assignedSeat].name = playerName;
        }

        s.idleCleanupAt = null;

        // 處理斷線重連恢復
        if (isReconnect && s.status !== 'waiting') {
            if (s.disconnectedSeat === assignedSeat) {
                s.disconnectedSeat = null;
                s.disconnectDeadline = null;
                if (s.status === 'playing') {
                    s.turnDeadline = Date.now() + TURN_LIMIT_MS;
                }
            }
            await this._save();

            // 通知重連者同步最新局面
            if (s.game) {
                this._sendToSeat(assignedSeat, {
                    type: 'MATCH_START',
                    roomCode: s.roomCode,
                    isReconnect: true,
                    events: [],
                    state: projectStateForSeat(s.game, assignedSeat),
                    turnDeadline: s.turnDeadline,
                });
                const opp = otherSeat(assignedSeat);
                this._sendToSeat(opp, {
                    type: 'OPPONENT_RECONNECTED',
                    turnDeadline: s.turnDeadline,
                    state: projectStateForSeat(s.game, opp),
                });
                if (s.status === 'ended') {
                    this._broadcastRematchStatus();
                }
            }
            return new Response(null, { status: 101, webSocket: client });
        }

        // 房間只有 1 人 -> 進入等待狀態（10 分鐘自動清理）
        if (!s.seats.p1 || !s.seats.p2) {
            s.status = 'waiting';
            s.idleCleanupAt = Date.now() + WAITING_EXPIRE_MS;
            await this._save();
            this._sendToSeat(assignedSeat, {
                type: 'ROOM_WAITING',
                roomCode: s.roomCode,
                seat: assignedSeat,
                playerName,
            });
            return new Response(null, { status: 101, webSocket: client });
        }

        // 兩人到齊 -> 立刻開拍 Round 1！
        const { state, initialEvents } = createMatchState(s.seats.p1.name, s.seats.p2.name);
        s.status = 'playing';
        s.game = state;
        s.rematchVotes = { p1: false, p2: false };
        s.disconnectedSeat = null;
        s.disconnectDeadline = null;
        s.turnDeadline = Date.now() + TURN_LIMIT_MS + 2700; // 預留明牌洗牌 2.7 秒展示時間
        await this._save();

        for (const seat of ['p1', 'p2']) {
            this._sendToSeat(seat, {
                type: 'MATCH_START',
                roomCode: s.roomCode,
                isReconnect: false,
                events: projectEventsForSeat(initialEvents, seat),
                state: projectStateForSeat(s.game, seat),
                turnDeadline: s.turnDeadline,
            });
        }

        return new Response(null, { status: 101, webSocket: client });
    }

    async webSocketMessage(ws, message) {
        const seat = this._getSeatFromSocket(ws);
        if (!seat) return;

        let msg;
        try {
            msg = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
        } catch {
            return;
        }

        if (msg.type === 'PING') {
            try {
                ws.send(JSON.stringify({ type: 'PONG', now: Date.now() }));
            } catch {
                // ignore
            }
            return;
        }

        const s = await this._load();

        if (msg.type === 'LEAVE') {
            await this._handlePlayerLeave(seat);
            return;
        }

        if (msg.type === 'REMATCH') {
            await this._handleRematch(seat);
            return;
        }

        if (s.status !== 'playing' || !s.game) {
            this._sendToSeat(seat, { type: 'ERROR', code: 'NOT_PLAYING', message: '目前不在對戰進行中' });
            return;
        }

        if (s.disconnectedSeat) {
            this._sendToSeat(seat, { type: 'ERROR', code: 'OPPONENT_DISCONNECTED', message: '對手暫時斷線，等待重連中' });
            return;
        }

        let result;
        if (msg.type === 'EAT') {
            result = applyEatAction(s.game, seat, msg.mode, false);
        } else if (msg.type === 'USE_ITEM') {
            result = applyUseItemAction(
                s.game,
                seat,
                msg.itemIndex,
                msg.stealIndex !== undefined ? msg.stealIndex : null
            );
        } else {
            return;
        }

        if (result.error) {
            this._sendToSeat(seat, {
                type: 'ERROR',
                code: result.error,
                message: '操作無效或已過時，請等待畫面同步',
            });
            return;
        }

        await this._finalizeActionAndBroadcast(result.events);
    }

    async webSocketClose(ws, code) {
        if (code === 4000 || code === 4001) return;
        const seat = this._getSeatFromSocket(ws);
        if (!seat) return;
        await this._handleSocketDisconnect(seat, ws);
    }

    async webSocketError(ws) {
        const seat = this._getSeatFromSocket(ws);
        if (!seat) return;
        await this._handleSocketDisconnect(seat, ws);
    }

    async _handleSocketDisconnect(seat, closingWs = null) {
        const s = await this._load();
        if (!s.seats[seat]) return;
        // 排除正在關閉中的 closingWs，若同座位還有其他開啟中的連線才忽略
        if (this._getActiveSocketsForSeat(seat, closingWs).length > 0) return;

        s.seats[seat].connected = false;
        s.seats[seat].disconnectedAt = Date.now();

        const oppSeat = otherSeat(seat);
        const oppAlive = this._getActiveSocketsForSeat(oppSeat, closingWs).length > 0;
        if (!oppAlive && s.seats[oppSeat]) {
            s.seats[oppSeat].connected = false;
        }

        // 若房間內已經完全無人連線
        if (!oppAlive) {
            // 等待中或已結束且雙方全離線 -> 立即清空房間，讓同房號可馬上重配
            if (s.status === 'waiting' || s.status === 'ended') {
                await this._resetRoom(s.roomCode);
                return;
            }
            s.idleCleanupAt = Date.now() + EMPTY_CLEANUP_MS;
            await this._save();
            return;
        }

        // 對戰中有一方斷線：暫停回合倒數並開啟 30 秒重連寬限
        if (s.status === 'playing') {
            s.disconnectedSeat = seat;
            s.disconnectDeadline = Date.now() + DISCONNECT_GRACE_MS;
            s.turnDeadline = null;
            await this._save();

            this._sendToSeat(oppSeat, {
                type: 'OPPONENT_DISCONNECTED',
                deadline: s.disconnectDeadline,
                graceSeconds: Math.round(DISCONNECT_GRACE_MS / 1000),
            });
            return;
        }

        // 結算中有一方離開：通知另一方
        if (s.status === 'ended') {
            s.rematchVotes[seat] = false;
            await this._save();
            this._sendToSeat(oppSeat, {
                type: 'OPPONENT_LEFT',
                message: '對手已離開房間',
            });
        }
    }

    async _handlePlayerLeave(seat) {
        const s = await this._load();
        const oppSeat = otherSeat(seat);
        const oppAlive = this._getActiveSocketsForSeat(oppSeat).length > 0;

        if (s.status === 'waiting') {
            this._closeSeatSockets(seat, 1000, 'LEFT');
            await this._resetRoom(s.roomCode);
            return;
        }

        if (s.status === 'playing' && s.game) {
            if (!oppAlive) {
                this._closeSeatSockets(seat, 1000, 'LEFT');
                await this._resetRoom(s.roomCode);
                return;
            }
            s.game.phase = 'ended';
            s.game.winner = oppSeat;
            s.game.winReason = `${s.seats[seat]?.name || '對手'}主動離開房間，由你直接獲勝！`;
            s.status = 'ended';
            s.turnDeadline = null;
            s.disconnectDeadline = null;
            s.disconnectedSeat = null;
            if (s.seats[seat]) s.seats[seat].connected = false;
            s.idleCleanupAt = Date.now() + EMPTY_CLEANUP_MS;
            await this._save();

            const events = [{ kind: 'GAME_OVER', winner: oppSeat, winReason: s.game.winReason }];
            this._sendToSeat(oppSeat, {
                type: 'ACTION_RESULT',
                events: projectEventsForSeat(events, oppSeat),
                state: projectStateForSeat(s.game, oppSeat),
                turnDeadline: null,
            });
            this._sendToSeat(oppSeat, {
                type: 'OPPONENT_LEFT',
                message: '對手已離開房間，無法再戰',
            });
            this._closeSeatSockets(seat, 1000, 'LEFT');
            return;
        }

        // ended 狀態主動離開
        this._closeSeatSockets(seat, 1000, 'LEFT');
        if (!oppAlive) {
            await this._resetRoom(s.roomCode);
            return;
        }
        if (s.seats[seat]) s.seats[seat].connected = false;
        s.rematchVotes[seat] = false;
        s.idleCleanupAt = Date.now() + EMPTY_CLEANUP_MS;
        await this._save();
        this._sendToSeat(oppSeat, {
            type: 'OPPONENT_LEFT',
            message: '對手已離開房間',
        });
    }

    async _handleRematch(seat) {
        const s = await this._load();
        if (s.status !== 'ended') return;
        const oppSeat = otherSeat(seat);
        if (!s.seats[oppSeat]?.connected) {
            this._sendToSeat(seat, {
                type: 'ERROR',
                code: 'OPPONENT_GONE',
                message: '對手已離開房間，請返回大廳重新配對',
            });
            return;
        }

        s.rematchVotes[seat] = true;

        if (s.rematchVotes.p1 && s.rematchVotes.p2) {
            const { state, initialEvents } = createMatchState(s.seats.p1.name, s.seats.p2.name);
            s.status = 'playing';
            s.game = state;
            s.rematchVotes = { p1: false, p2: false };
            s.disconnectedSeat = null;
            s.disconnectDeadline = null;
            s.idleCleanupAt = null;
            s.turnDeadline = Date.now() + TURN_LIMIT_MS + 2700;
            await this._save();

            for (const target of ['p1', 'p2']) {
                this._sendToSeat(target, {
                    type: 'MATCH_START',
                    roomCode: s.roomCode,
                    isReconnect: false,
                    events: projectEventsForSeat(initialEvents, target),
                    state: projectStateForSeat(s.game, target),
                    turnDeadline: s.turnDeadline,
                });
            }
            return;
        }

        await this._save();
        this._broadcastRematchStatus();
    }

    _broadcastRematchStatus() {
        const s = this.stateData;
        if (!s) return;
        for (const seat of ['p1', 'p2']) {
            const opp = otherSeat(seat);
            this._sendToSeat(seat, {
                type: 'REMATCH_STATUS',
                selfReady: Boolean(s.rematchVotes[seat]),
                opponentReady: Boolean(s.rematchVotes[opp]),
                opponentConnected: Boolean(s.seats[opp]?.connected),
            });
        }
    }

    async _finalizeActionAndBroadcast(events) {
        const s = this.stateData;
        const hasNewPlate = events.some((e) => e.kind === 'NEW_PLATE');
        const hasRoundChange = events.some((e) => e.kind === 'ROUND_CHANGE');

        if (s.game.phase === 'ended') {
            s.status = 'ended';
            s.turnDeadline = null;
            s.rematchVotes = { p1: false, p2: false };
            s.idleCleanupAt = Date.now() + WAITING_EXPIRE_MS;
        } else {
            // 依事件動畫長度補足操作時間，避免扣除玩家思考秒數
            const extraAnimMs = (hasRoundChange ? 1500 : 0) + (hasNewPlate ? 2700 : 900);
            s.turnDeadline = Date.now() + TURN_LIMIT_MS + extraAnimMs;
        }

        await this._save();

        for (const seat of ['p1', 'p2']) {
            this._sendToSeat(seat, {
                type: 'ACTION_RESULT',
                events: projectEventsForSeat(events, seat),
                state: projectStateForSeat(s.game, seat),
                turnDeadline: s.turnDeadline,
            });
        }
    }

    async alarm() {
        const s = await this._load();
        const now = Date.now();

        // 1. 檢查僵屍房自動清理
        if (s.idleCleanupAt && now >= s.idleCleanupAt) {
            if (!this._hasAnyActiveSocket()) {
                await this._resetRoom(s.roomCode);
                return;
            }
            if (s.status === 'waiting') {
                this._sendToSeat('p1', {
                    type: 'ERROR',
                    code: 'ROOM_EXPIRED',
                    message: '等待對手超時（10 分鐘），房間已自動關閉',
                });
                this._closeSeatSockets('p1', 1000, 'ROOM_EXPIRED');
                await this._resetRoom(s.roomCode);
                return;
            }
            s.idleCleanupAt = null;
        }

        // 2. 檢查斷線 30 秒超時裁決
        if (s.status === 'playing' && s.disconnectDeadline && now >= s.disconnectDeadline && s.disconnectedSeat) {
            const lostSeat = s.disconnectedSeat;
            const winSeat = otherSeat(lostSeat);
            s.game.phase = 'ended';
            s.game.winner = winSeat;
            s.game.winReason = `${s.seats[lostSeat]?.name || '對手'}斷線超過 30 秒未重連，由你直接獲勝！`;
            s.status = 'ended';
            s.turnDeadline = null;
            s.disconnectDeadline = null;
            s.disconnectedSeat = null;
            s.idleCleanupAt = Date.now() + EMPTY_CLEANUP_MS;
            await this._save();

            const events = [{ kind: 'GAME_OVER', winner: winSeat, winReason: s.game.winReason }];
            this._sendToSeat(winSeat, {
                type: 'ACTION_RESULT',
                events: projectEventsForSeat(events, winSeat),
                state: projectStateForSeat(s.game, winSeat),
                turnDeadline: null,
            });
            return;
        }

        // 3. 檢查回合 40 秒超時自動吃一顆 (eatSelf)
        if (s.status === 'playing' && s.turnDeadline && now >= s.turnDeadline && !s.disconnectedSeat && s.game) {
            const actorSeat = s.game.turn;
            const result = applyEatAction(s.game, actorSeat, 'eatSelf', true);
            if (!result.error) {
                await this._finalizeActionAndBroadcast(result.events);
                return;
            }
        }

        await this._save();
    }
}
