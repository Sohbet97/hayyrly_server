const SupportModel = require('../models/Support/supportModel');
const { requireUser } = require('./auth');

function err(socket, message) {
    socket.emit('support:error', { message });
}

// User sends a message to the admin support thread → persist + broadcast.
// The user is the logged-in one; userId in the payload, if sent, must match.
async function handleSupportSend(io, socket, data) {
    const me = requireUser(socket, 'support:error');
    if (!me) return;

    const { message, photoUrl } = data ?? {};
    if (data?.userId != null && Number(data.userId) !== me.id) {
        return err(socket, 'userId must be your own user id');
    }
    const userId = me.id;

    if (!message && !photoUrl) {
        return err(socket, 'message or photoUrl is required');
    }

    const row = await SupportModel.addMessage({
        userId, senderType: 'user', senderId: userId, message: message ?? null, photoUrl: photoUrl ?? null,
    });

    io.to(`support:user:${userId}`).emit('support:message', row);
    io.to('admin:support').emit('support:message', row);
}

// User joins their own support thread room to receive admin replies live.
function handleSupportWatch(socket, data) {
    const me = requireUser(socket, 'support:error');
    if (!me) return;
    if (data?.userId != null && Number(data.userId) !== me.id) {
        return err(socket, 'You can only watch your own support thread');
    }
    socket.join(`support:user:${me.id}`);
}

function initSupportSocket(io, socket) {
    const wrap = (name, fn) => socket.on(name, async (data) => {
        try { await fn(io, socket, data); }
        catch (e) {
            console.error(`${name} error:`, e);
            err(socket, 'Internal server error');
        }
    });

    wrap('support:send', handleSupportSend);
    socket.on('support:watch', (data) => handleSupportWatch(socket, data));
}

module.exports = { initSupportSocket };
