# formPix

FormPix is a plugin designed for Raspberry Pi to control Neopixel/ws2812 lights [formbar.js.](https://github.com/csmith1188/Formbar.js)

## Formbar 3

Formbar 3 splits the login UI and API onto separate hosts. FormPix talks to the **API** host for REST (`/api/v1/...`) and Socket.IO.

1. Copy `.env-template` to `.env` (or `formPixSim/.env-template` to `formPixSim/.env`).
2. Set `FORMBAR_API_URL` to the Formbar API host, for example `http://localhost:420` locally or `https://formbarapi.yorktechapps.com` in production.
3. Optionally set `FORMBAR_CLIENT_URL` so the idle LED message shows the Formbar login host.
4. Put the Formbar user API key in `api`.
5. Legacy `formbarUrl` still works as an alias for `FORMBAR_API_URL`.

Socket.IO authenticates with the `api` header. Permission checks use `GET /api/v1/apiPermissionCheck`, and speaker lookup uses `GET /api/v1/user/me`. FormPix also rechecks the live class so polls and timers still arrive if Formbar does not push `setClass` to the API socket. Upgrade notes: [Upgrading Your App to Formbar 3](https://github.com/csmith1188/Formbar.js/wiki/Upgrading-Your-App-to-Formbar-3).

## Installation

- Run `npm i` in the main folder to install dependencies for both formPix and formPixSim.
- If you're on a Raspberry Pi and want to use FormPix, navigate to the `formPix` folder and run `npm i`. You may need to use `sudo` due to library requirements.
- Similarly, if you want to use FormPixSim, navigate to the `formPixSim` folder and run `npm i`.

## Usage

### Raspberry Pi
- Ensure you are on a Raspberry Pi environment.
- Utilize `sudo` with the following commands for FormPix due to library requirements.
- Run `node formPix/app.js` to execute FormPix.

### General Usage
- FormPixSim is a simulation of FormPix on a website and can be used on any platform.
- Run `node formPixSim/app.js` to execute the FormPix Simulator.

### npm Scripts
- npm scripts are tailored for Windows platforms.
- Unfortunately, npm scripts cannot be used with formPix due to npm's inability to operate with sudo. This limitation arises because one of the libraries formPix relies on requires sudo privileges for execution.
- `npm run test` executes FormPixSim.
- `npm run dev` executes FormPixSim with nodemon.

### npm Package for API calls

If you are writing a third-party script for a formPix instance, you can use the npm API wrapper package, you can use the [npm package](https://www.npmjs.com/package/formpix?activeTab=readme)

### PyPI Package for API Calls

Alternatively, you can use the [Python API wrapper library](https://pypi.org/project/formpix/)
