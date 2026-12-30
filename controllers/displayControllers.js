/**
 * Controllers for display and text routes
 */

const logger = require('../utils/logger');
const { textToHexColor } = require('../utils/colorUtils');
const { displayBoard } = require('../utils/displayUtils');
const { getFormbarUserByApiKey } = require('../utils/formbar-http');
const { getFormbarDisplayHost, getFormbarApiUrl } = require('../utils/formbar-urls');

// List of thing people say to stop bad things ig
const MAX_RECENT_MESSAGES = 5;

class FixedSizeArray extends Array {
	push(...items) {
		const result = super.push(...items);
		if (this.length > MAX_RECENT_MESSAGES) {
			this.splice(0, this.length - MAX_RECENT_MESSAGES);
		}
		return result;
	}
}

const stuffSaid = new FixedSizeArray();
/**
 * POST /api/say - Display text on the LED board
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @returns {Promise<void>} Resolves when the response is sent.
 */
async function sayController(req, res) {
	try {
		logger.info('API Call: /api/say', { query: req.query });

		const state = require('../state');
		const { pixels, config, boardIntervals, ws281x } = state;

		let { text, textColor, backgroundColor, scroll } = req.query;

		const API_KEY = req.headers.api;

		let speaker = { id: 'unknown', email: 'unknown' };
		if (getFormbarApiUrl() && API_KEY) {
			try {
				speaker = await getFormbarUserByApiKey(API_KEY);
				if (speaker.id !== 'unknown' || speaker.email !== 'unknown') {
					stuffSaid.push({
						speaker: speaker,
						timestamp: new Date().toISOString(),
						message: text
					})
				} else {
					logger.warn('Unable to resolve speaker identity');
				}
			} catch (err) {
				logger.warn('Unable to resolve speaker identity', { error: err.message });
			}
		}

		if (!text) {
			res.status(400).json({ source: 'Formpix', error: 'You did not provide any text' })
			return
		}
		if (!textColor) {
			textColor = '#FFFFFF' // default to white
		}
		if (!backgroundColor) {
			backgroundColor = '#000000' // default to black
		}

		textColor = textToHexColor(textColor)
		backgroundColor = textToHexColor(backgroundColor)

		if (typeof textColor == 'string') {
			res.status(400).json({ source: 'Formpix', error: textColor })
			return
		}
		if (textColor instanceof Error) throw textColor
		if (typeof backgroundColor == 'string') {
			res.status(400).json({ source: 'Formpix', error: backgroundColor })
			return
		}
		if (backgroundColor instanceof Error) throw backgroundColor

		let display = displayBoard(pixels, text, textColor, backgroundColor, config, boardIntervals, ws281x, 0, null, scroll ? parseInt(scroll) : 100)

		if (!display) {
			res.status(500).json({ source: 'Formpix', error: 'There was a server error try again' })
			return
		}
		boardIntervals.push(display)

		// Store the current display message
		state.currentDisplayMessage = text; state.lastDisplayUpdate = new Date().toISOString();
		res.status(200).json({ message: 'ok' })
	} catch (err) {
		console.error('Error in sayController:', err);
		res.status(500).json({ source: 'Formpix', error: 'There was a server error try again' })
	}
}

/**
 * GET /api/getDisplay - Get the current message displayed on the LED board
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @returns {Promise<void>} Resolves when the response is sent.
 */
async function getDisplayController(req, res) {
	try {
		logger.info('API Call: /api/getDisplay');

		const state = require('../state');

		// Get default message (Formbar host without protocol)
		const defaultMessage = state.config.formbarDisplayHost || getFormbarDisplayHost();

		const displayInfo = {
			message: state.currentDisplayMessage || defaultMessage,
			textColor: state.config.textColor || '#FFFFFF',
			backgroundColor: state.config.backgroundColor || '#000000',
			scroll: state.config.scroll || 100,
			textLength: state.currentDisplayMessage ? state.currentDisplayMessage.length : 0,
			isActive: !!state.currentDisplayMessage,
			timestamp: state.lastDisplayUpdate || null,
			brightness: state.config.brightness || 100,
			isScrolling: state.config.scroll && state.currentDisplayMessage && state.currentDisplayMessage.length > (state.config.width / 6), // approximate char width
			recentMessages: stuffSaid.slice(-5)
		};

		res.status(200).json({
			source: 'Formpix',
			display: displayInfo
		});

	} catch (err) {
		console.error('Error in getDisplayController:', err);
		res.status(500).json({ source: 'Formpix', error: 'There was a server error try again' });
	}
}

module.exports = {
	sayController,
	getDisplayController
};