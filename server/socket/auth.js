// Socket auth for the mobile apps.
//
// The app connects with its verifyOtp token: io(url, { auth: { token } })
// (an `Authorization: Bearer` header or ?token= also work). The connection itself is
// never refused: SMS relays (`register`), the SMS gateway (`sms:register`) and the admin
// panel (`admin:register`, own token) share this socket server and have no user token.
// Instead every mobile event checks socket.data.user — see requireUser below.

const { verifyUserToken, bearer } = require('../middleware/userAuth');

function handshakeToken(socket) {
    const hs = socket.handshake ?? {};
    return hs.auth?.token || bearer(hs.headers?.authorization) || hs.query?.token || null;
}

// io.use(...) — sets socket.data.user ({ id, isBlocked } or null).
async function socketUserMiddleware(socket, next) {
    const token = handshakeToken(socket);
    socket.data.user = null;
    socket.data.authError = false;
    if (token) {
        try {
            socket.data.user = await verifyUserToken(token);
        } catch (e) {
            console.error('socket auth:', e);
        }
        socket.data.authError = !socket.data.user;
    }
    next();
}

// On connection: a logged-in socket joins its personal room (`user:{id}`), which the
// server uses for events not tied to an order room (driver trip responses). A token that
// was sent but didn't verify gets auth:error so the app can log in again.
function onSocketConnected(socket) {
    if (socket.data.user) socket.join(`user:${socket.data.user.id}`);
    else if (socket.data.authError) socket.emit('auth:error', { message: 'Invalid or expired token — log in again' });
}

// → the socket's user, or null after emitting `${errorEvent}` with a login message.
function requireUser(socket, errorEvent) {
    const user = socket.data.user;
    if (!user) {
        socket.emit(errorEvent, { message: 'Login required: connect with auth: { token }' });
        return null;
    }
    return user;
}

module.exports = { socketUserMiddleware, onSocketConnected, requireUser };
