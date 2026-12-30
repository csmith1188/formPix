/**
 * Socket event handler for timer updates.
 * Formbar 3 sends timer state on classUpdate (`startTime`/`endTime` unix ms).
 * Legacy `vbTimer` payloads (`timeLeft` + duration seconds) are still accepted.
 */

const logger = require('../utils/logger');
const { fill } = require('../utils/pixelOps');

const TIMER_TICK_MS = 250;

let timerTickInterval = null;
let lastTimerSoundKey = null;

function stopTimerTick() {
	if (timerTickInterval) {
		clearInterval(timerTickInterval);
		timerTickInterval = null;
	}
}

function isLegacyTimer(timer) {
	if (!timer) return false;
	if (timer.endTime != null && Number(timer.endTime) > 1e11) return false;
	return timer.timeLeft != null && Number(timer.startTime) > 0 && Number(timer.startTime) < 1e11;
}

/**
 * Normalize Formbar 3 or legacy timer payloads into LED-friendly seconds.
 * @param {object|null|undefined} timer
 * @returns {{ active: boolean, paused: boolean, startTime: number, timeLeft: number, sound: boolean, endTime: number }}
 */
function normalizeTimer(timer) {
	if (!timer) {
		return { active: false, paused: false, startTime: 0, timeLeft: 0, sound: false, endTime: 0 };
	}

	if (isLegacyTimer(timer)) {
		return {
			active: !!timer.active,
			paused: false,
			startTime: Number(timer.startTime) || 0,
			timeLeft: Number(timer.timeLeft) || 0,
			sound: !!timer.sound,
			endTime: 0,
		};
	}

	const start = Number(timer.startTime) || 0;
	const end = Number(timer.endTime) || 0;
	const durationMs = Math.max(0, end - start);
	const paused = !timer.active && Number(timer.pausedAt) > 0 && durationMs > 0;
	const running = !!timer.active && durationMs > 0;
	const now = paused ? Number(timer.pausedAt) : Date.now();
	const remainingMs = running || paused ? Math.max(0, end - now) : 0;

	return {
		active: running || paused,
		paused,
		startTime: durationMs / 1000,
		timeLeft: remainingMs / 1000,
		sound: !!timer.sound,
		endTime: end,
	};
}

function renderTimer(normalized) {
	const state = require('../state');
	const { pixels, config, ws281x, socket } = state;

	if (!normalized || !normalized.active) {
		if (state.timerData.active) {
			logger.info('Timer ended');
			fill(pixels, 0x000000, 0, config.barPixels);
			ws281x.render();

			state.pollData = {};
			if (socket && typeof socket.emit === 'function') {
				socket.emit('classUpdate');
			}

			state.timerData = normalized || { active: false, startTime: 0, timeLeft: 0 };
		}
		stopTimerTick();
		return;
	}

	logger.debug(`Formbar timer: timeLeft=${normalized.timeLeft}s / ${normalized.startTime}s`);

	if (normalized.timeLeft > 0 && normalized.startTime > 0) {
		const timeLeftPixels = Math.round(config.barPixels * (normalized.timeLeft / normalized.startTime));
		fill(pixels, 0x0000ff, 0, timeLeftPixels);
		fill(pixels, 0xffffff, timeLeftPixels, config.barPixels - timeLeftPixels);
	} else {
		fill(pixels, 0xff0000, 0, config.barPixels);
		const soundKey = `${normalized.endTime}:${normalized.sound}`;
		if (normalized.sound && lastTimerSoundKey !== soundKey) {
			lastTimerSoundKey = soundKey;
			if (state.webIo && typeof state.webIo.fetchSockets === 'function') {
				state.webIo.fetchSockets().then((sockets) => {
					for (const webSocket of sockets) {
						webSocket.emit('play', './sfx/formbarSFX/sfx_alarmclock.mp3');
					}
				}).catch((err) => {
					logger.warn('Unable to play timer sound in simulator', { error: err.message });
				});
			}
		}
	}

	state.timerData = normalized;
	ws281x.render();
}

/**
 * Apply a Formbar timer snapshot and keep the LED bar ticking locally.
 * Formbar 3 no longer emits per-second `vbTimer` events.
 * @param {object|null|undefined} timer
 */
function applyClassTimer(timer) {
	const normalized = normalizeTimer(timer);
	renderTimer(normalized);

	stopTimerTick();
	if (normalized.active && !normalized.paused && normalized.timeLeft > 0) {
		timerTickInterval = setInterval(() => {
			applyClassTimer(timer);
		}, TIMER_TICK_MS);
	}
}

/**
 * Handle timer updates from legacy `vbTimer` events.
 * @returns {(newTimerData: object) => void} Timer event callback.
 */
function handleVBTimer() {
	return (newTimerData) => {
		if (!newTimerData) return;
		applyClassTimer(newTimerData);
	};
}

module.exports = {
	handleVBTimer,
	applyClassTimer,
	normalizeTimer,
};
