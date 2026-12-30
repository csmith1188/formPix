/**
 * Formbar 3 Socket.IO client. Connects to the API host with the `api` header.
 */

const { io } = require('socket.io-client');
const { getFormbarApiUrl, getFormbarApiKey } = require('./formbar-urls');
const { getAnonymousClientId, findLiveFormbarClassId } = require('./formbar-http');

const CLASS_SYNC_MS = 4000;

function createFormbarSocket() {
	const apiUrl = getFormbarApiUrl();
	const apiKey = getFormbarApiKey();

	return io(apiUrl, {
		extraHeaders: {
			api: apiKey,
			'X-Anonymous-Client-Id': getAnonymousClientId(),
		},
	});
}

function classIdsMatch(left, right) {
	if (left == null && right == null) return true;
	if (left == null || right == null) return false;
	return String(left) === String(right);
}

/**
 * Formbar 3 hashed API keys so live class joins often skip `setClass` on API sockets.
 * Poll the live class and reconnect so Formbar emits the current class on auth.
 * @param {import('socket.io-client').Socket} socket
 */
function startFormbarClassSync(socket) {
	if (!socket || socket.__formbarClassSyncStarted) return;
	socket.__formbarClassSyncStarted = true;

	let syncInFlight = false;
	setInterval(async () => {
		if (!socket.connected || syncInFlight) return;
		syncInFlight = true;
		try {
			const liveClassId = await findLiveFormbarClassId(getFormbarApiKey());
			const state = require('../state');
			if (!classIdsMatch(liveClassId, state.classId)) {
				socket.disconnect();
				socket.connect();
			}
		} catch {
			// Keep the current socket if Formbar is briefly unreachable.
		} finally {
			syncInFlight = false;
		}
	}, CLASS_SYNC_MS);
}

module.exports = {
	createFormbarSocket,
	startFormbarClassSync,
};
